"""AI provider 抽象与 Claude 实现（决策 4/11）。

- 调用 A（stream_response）：主模型流式回应。输入 = 纪要 + 当前照片（降采样）+ 邻近材料文本 + 最近对话。
- 调用 B（extract_digest）：小模型从新事件提取纪要增量，结构化输出 + 事件 ID provenance。
provider 接口保持窄，日后可替换实现。
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterator, Protocol

from anthropic import Anthropic

from ..config import settings
from .images import encode_for_vision
from .prompts import DIGEST_SYSTEM_PROMPT, RESPONSE_SYSTEM_PROMPT


@dataclass
class ResponseContext:
    project_name: str
    project_background: str
    digest_lines: list[str]                 # 纪要条目（已格式化）
    current_photo: Path | None              # 当前照片文件路径（无照片材料则 None）
    current_material_desc: str              # 当前材料说明（文件名/备注/文字内容）
    neighbor_texts: list[str]               # 邻近材料的讲述摘录（只文字，决策 11）
    recent_dialogue: list[tuple[str, str]]  # (role, content)，role in {user, assistant}
    latest_input: str                       # 本轮用户讲述


@dataclass
class DigestDelta:
    new_entries: list[dict] = field(default_factory=list)  # {category, content, source_event_ids}
    retract_ids: list[int] = field(default_factory=list)


class AIProvider(Protocol):
    def stream_response(self, ctx: ResponseContext) -> Iterator[str]: ...

    def extract_digest(
        self, project_name: str, new_events: list[dict], existing_entries: list[dict]
    ) -> DigestDelta: ...


def _build_context_text(ctx: ResponseContext) -> str:
    parts: list[str] = [f"# 项目：{ctx.project_name}"]
    if ctx.project_background:
        parts.append(f"背景：{ctx.project_background}")
    if ctx.digest_lines:
        parts.append("## 项目纪要（此前整理）\n" + "\n".join(f"- {l}" for l in ctx.digest_lines))
    if ctx.neighbor_texts:
        parts.append("## 邻近材料的讲述摘录\n" + "\n".join(f"- {t}" for t in ctx.neighbor_texts))
    if ctx.current_material_desc:
        parts.append(f"## 当前材料\n{ctx.current_material_desc}")
    return "\n\n".join(parts)


def _build_digest_user_text(
    project_name: str, new_events: list[dict], existing_entries: list[dict]
) -> str:
    return (
        f"项目：{project_name}\n\n"
        f"## 既有纪要条目\n{json.dumps(existing_entries, ensure_ascii=False, indent=1)}\n\n"
        f"## 新增事件\n{json.dumps(new_events, ensure_ascii=False, indent=1)}"
    )


def _parse_digest_delta(raw: str) -> DigestDelta:
    raw = raw.strip()
    # 容错：剥掉可能的代码块包裹
    if raw.startswith("```"):
        raw = raw.strip("`")
        raw = raw[raw.find("{"):]
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return DigestDelta()
    return DigestDelta(
        new_entries=data.get("new_entries", []),
        retract_ids=data.get("retract_ids", []),
    )


class ClaudeProvider:
    def __init__(self) -> None:
        self._client = Anthropic(api_key=settings.anthropic_api_key)

    def stream_response(self, ctx: ResponseContext) -> Iterator[str]:
        content: list[dict] = []
        if ctx.current_photo is not None and ctx.current_photo.exists():
            media_type, b64 = encode_for_vision(ctx.current_photo, settings.vision_max_px)
            content.append(
                {
                    "type": "image",
                    "source": {"type": "base64", "media_type": media_type, "data": b64},
                }
            )
        content.append({"type": "text", "text": _build_context_text(ctx)})

        messages: list[dict] = [{"role": "user", "content": content}]
        # 最近对话按原角色回放，最后一条是本轮讲述
        for role, text in ctx.recent_dialogue:
            messages.append({"role": role, "content": text})
        messages.append({"role": "user", "content": ctx.latest_input})

        with self._client.messages.stream(
            model=settings.response_model,
            max_tokens=2000,
            system=RESPONSE_SYSTEM_PROMPT,
            messages=messages,
        ) as stream:
            yield from stream.text_stream

    def extract_digest(
        self, project_name: str, new_events: list[dict], existing_entries: list[dict]
    ) -> DigestDelta:
        user_text = _build_digest_user_text(project_name, new_events, existing_entries)
        resp = self._client.messages.create(
            model=settings.digest_model,
            max_tokens=2000,
            system=DIGEST_SYSTEM_PROMPT,
            messages=[{"role": "user", "content": user_text}],
        )
        raw = "".join(b.text for b in resp.content if b.type == "text")
        return _parse_digest_delta(raw)


class ClaudeCodeProvider:
    """通过本机 Claude Code CLI 无头模式推理（走订阅额度，无需 API key）。

    用于初步验证：延迟高于 API（每次调用冷启动一个 CLI 会话），但零边际配置。
    照片写入临时降采样文件，允许模型用 Read 工具查看。
    """

    def __init__(self) -> None:
        import shutil

        exe = shutil.which("claude")
        if exe is None:
            raise RuntimeError("claude CLI not found in PATH")
        self._cmd = ["cmd", "/c", exe] if exe.lower().endswith((".cmd", ".bat")) else [exe]

    def _run(
        self, system_prompt: str, prompt: str, model: str,
        stream: bool, allow_read: bool,
    ) -> Iterator[str]:
        import subprocess
        import tempfile

        with tempfile.NamedTemporaryFile(
            "w", suffix=".txt", prefix="tideline-sys-", encoding="utf-8", delete=False
        ) as f:
            f.write(system_prompt)
            sys_file = Path(f.name)
        args = self._cmd + [
            "-p",
            "--system-prompt-file", str(sys_file),
            "--model", model,
            "--output-format", "stream-json" if stream else "text",
        ]
        if stream:
            # --print 下 stream-json 必须带 --verbose；多出的系统事件会被解析器跳过
            args += ["--include-partial-messages", "--verbose"]
        if allow_read:
            args += ["--allowedTools", "Read"]
        try:
            proc = subprocess.Popen(
                args,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            assert proc.stdin and proc.stdout
            proc.stdin.write(prompt)
            proc.stdin.close()

            if not stream:
                yield proc.stdout.read()
                return

            got_delta = False
            fallback = ""
            for line in proc.stdout:
                line = line.strip()
                if not line:
                    continue
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if obj.get("type") == "stream_event":
                    ev = obj.get("event", {})
                    if ev.get("type") == "content_block_delta":
                        delta = ev.get("delta", {})
                        if delta.get("type") == "text_delta":
                            got_delta = True
                            yield delta.get("text", "")
                elif obj.get("type") == "result":
                    fallback = obj.get("result", "") or ""
            if not got_delta and fallback:
                yield fallback
        finally:
            sys_file.unlink(missing_ok=True)

    def stream_response(self, ctx: ResponseContext) -> Iterator[str]:
        from .images import downsample_to_temp

        temp_img: Path | None = None
        parts = [_build_context_text(ctx)]
        if ctx.current_photo is not None and ctx.current_photo.exists():
            temp_img = downsample_to_temp(ctx.current_photo, settings.vision_max_px)
            parts.insert(0, f"当前照片文件在 {temp_img}，请先用 Read 工具查看它，再回应。")
        if ctx.recent_dialogue:
            lines = [
                ("用户" if role == "user" else "你此前的回应") + f"：{text}"
                for role, text in ctx.recent_dialogue
            ]
            parts.append("## 此前对话\n" + "\n\n".join(lines))
        parts.append(f"## 用户本轮讲述\n{ctx.latest_input}")
        try:
            yield from self._run(
                RESPONSE_SYSTEM_PROMPT,
                "\n\n".join(parts),
                settings.cli_response_model,
                stream=True,
                allow_read=temp_img is not None,
            )
        finally:
            if temp_img is not None:
                temp_img.unlink(missing_ok=True)

    def extract_digest(
        self, project_name: str, new_events: list[dict], existing_entries: list[dict]
    ) -> DigestDelta:
        user_text = _build_digest_user_text(project_name, new_events, existing_entries)
        raw = "".join(
            self._run(DIGEST_SYSTEM_PROMPT, user_text, settings.cli_digest_model,
                      stream=False, allow_read=False)
        )
        return _parse_digest_delta(raw)


class EchoProvider:
    """无 API key 时的本地开发替身：不调外部服务，回显固定文案。"""

    def stream_response(self, ctx: ResponseContext) -> Iterator[str]:
        yield (
            "（开发模式：未配置 TIDELINE_ANTHROPIC_API_KEY，这是占位回应。）\n"
            f"收到讲述 {len(ctx.latest_input)} 字；"
            f"纪要 {len(ctx.digest_lines)} 条；邻近材料 {len(ctx.neighbor_texts)} 条。"
        )

    def extract_digest(self, project_name, new_events, existing_entries) -> DigestDelta:
        return DigestDelta()


def _cli_available() -> bool:
    import shutil

    return shutil.which("claude") is not None


def get_provider() -> AIProvider:
    mode = settings.ai_provider
    if mode == "api":
        return ClaudeProvider()
    if mode == "claude_cli":
        return ClaudeCodeProvider()
    if mode == "bridge":
        from .bridge import BridgeProvider  # 延迟导入：bridge.py 顶层 import 本模块，避免循环

        return BridgeProvider()
    if mode == "echo":
        return EchoProvider()
    # auto
    if settings.anthropic_api_key:
        return ClaudeProvider()
    if _cli_available():
        return ClaudeCodeProvider()
    return EchoProvider()
