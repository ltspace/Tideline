"""AI provider 抽象与 Antigravity CLI（agy）实现（决策 4/11/17）。

- 调用 A（stream_response）：主模型流式回应。输入 = 纪要 + 当前照片（降采样）+ 邻近材料文本 + 最近对话。
- 调用 B（extract_digest）：后台模型从新事件提取纪要增量，结构化 JSON 输出 + 事件 ID provenance。
- 模型目录：内置全量 23 个 AGY 模型，并在运行期通过 `agy models` 动态合并新增模型。
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterator, Protocol

from ..config import settings
from .images import downsample_to_path
from .prompts import DIGEST_SYSTEM_PROMPT, RESPONSE_SYSTEM_PROMPT

# 内置全量 AGY 模型目录（按家族与思考等级排序；`agy models` 返回的新增模型会自动追加）
BUILTIN_AGY_MODELS: list[dict[str, str]] = [
    # Gemini Neon
    {"id": "gemini-4-neon-xhigh", "label": "Gemini Neon (XHigh)", "group": "Gemini Neon"},
    {"id": "gemini-4-neon-high", "label": "Gemini Neon (High)", "group": "Gemini Neon"},
    {"id": "gemini-4-neon-medium", "label": "Gemini Neon (Medium)", "group": "Gemini Neon"},
    {"id": "gemini-4-neon-low", "label": "Gemini Neon (Low)", "group": "Gemini Neon"},
    # Gemini Carbon
    {"id": "gemini-4-carbon-high", "label": "Gemini Carbon (High)", "group": "Gemini Carbon"},
    {"id": "gemini-4-carbon-medium", "label": "Gemini Carbon (Medium)", "group": "Gemini Carbon"},
    {"id": "gemini-4-carbon-low", "label": "Gemini Carbon (Low)", "group": "Gemini Carbon"},
    # Gemini Helium
    {"id": "gemini-helium-xhigh", "label": "Gemini Helium (XHigh)", "group": "Gemini Helium"},
    {"id": "gemini-helium-high", "label": "Gemini Helium (High)", "group": "Gemini Helium"},
    {"id": "gemini-helium-medium", "label": "Gemini Helium (Medium)", "group": "Gemini Helium"},
    {"id": "gemini-helium-low", "label": "Gemini Helium (Low)", "group": "Gemini Helium"},
    # Gemini Hydrogen
    {"id": "gemini-4-hydrogen-xhigh", "label": "Gemini Hydrogen (XHigh)", "group": "Gemini Hydrogen"},
    {"id": "gemini-4-hydrogen-high", "label": "Gemini Hydrogen (High)", "group": "Gemini Hydrogen"},
    {"id": "gemini-4-hydrogen-medium", "label": "Gemini Hydrogen (Medium)", "group": "Gemini Hydrogen"},
    {"id": "gemini-4-hydrogen-low", "label": "Gemini Hydrogen (Low)", "group": "Gemini Hydrogen"},
    # Orchestrator
    {"id": "gemini-pro-orchestrator-neon", "label": "Orchestrator (Neon)", "group": "Orchestrator"},
    {"id": "gemini-pro-orchestrator", "label": "Orchestrator (Carbon)", "group": "Orchestrator"},
    # Claude (AGY)
    {"id": "claude-opus-5-5-high", "label": "Claude Opus 5.5 (High)", "group": "Claude (AGY)"},
    {"id": "claude-opus-5-5-medium", "label": "Claude Opus 5.5 (Medium)", "group": "Claude (AGY)"},
    {"id": "claude-opus-5-5-low", "label": "Claude Opus 5.5 (Low)", "group": "Claude (AGY)"},
    {"id": "claude-sonnet-5-5-high", "label": "Claude Sonnet 5.5 (High)", "group": "Claude (AGY)"},
    {"id": "claude-sonnet-5-5-medium", "label": "Claude Sonnet 5.5 (Medium)", "group": "Claude (AGY)"},
    {"id": "claude-sonnet-5-5-low", "label": "Claude Sonnet 5.5 (Low)", "group": "Claude (AGY)"},
]

_BUILTIN_BY_ID: dict[str, dict[str, str]] = {m["id"]: m for m in BUILTIN_AGY_MODELS}
_BUILTIN_ORDER: dict[str, int] = {m["id"]: i for i, m in enumerate(BUILTIN_AGY_MODELS)}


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


def infer_agy_model_group(model_id: str, label: str = "") -> str:
    """根据 model slug 或展示标签推断模型分组。"""
    if model_id in _BUILTIN_BY_ID:
        return _BUILTIN_BY_ID[model_id]["group"]
    low = f"{model_id} {label}".lower()
    if "orchestrator" in low:
        return "Orchestrator"
    if "neon" in low:
        return "Gemini Neon"
    if "carbon" in low:
        return "Gemini Carbon"
    if "helium" in low:
        return "Gemini Helium"
    if "hydrogen" in low:
        return "Gemini Hydrogen"
    if "claude" in low:
        return "Claude (AGY)"
    if "gemini" in low:
        return "Gemini 其他"
    return "其他模型"


def parse_agy_models_output(raw: str) -> list[dict[str, str]]:
    """解析 `agy models` stdout（每行 `<slug>\\t<label>`）。

    已知模型按 BUILTIN_AGY_MODELS 规范顺序输出（并保留 CLI 返回的最新 label），
    CLI 返回的未知新模型会按原顺序追加在后，避免硬编码漏掉新模型。
    """
    seen: dict[str, dict[str, str]] = {}
    extra_order: list[str] = []
    for line in (raw or "").splitlines():
        line = line.strip()
        if not line or line.lower().startswith("fetching "):
            continue
        if "\t" in line:
            slug, label = line.split("\t", 1)
        else:
            parts = line.split(None, 1)
            if len(parts) < 2:
                continue
            slug, label = parts
        slug = slug.strip()
        label = label.strip()
        if not slug or " " in slug or slug.endswith(":"):
            continue
        entry = {
            "id": slug,
            "label": label or slug,
            "group": infer_agy_model_group(slug, label),
        }
        if slug not in seen:
            if slug not in _BUILTIN_ORDER:
                extra_order.append(slug)
            seen[slug] = entry

    if not seen:
        return []

    ordered: list[dict[str, str]] = [
        seen[m["id"]] for m in BUILTIN_AGY_MODELS if m["id"] in seen
    ]
    ordered.extend(seen[slug] for slug in extra_order)
    return ordered


def _agy_cmd_prefix(exe: str) -> list[str]:
    return ["cmd", "/c", exe] if exe.lower().endswith((".cmd", ".bat")) else [exe]


def resolve_agy_executable(configured_path: str = "") -> str | None:
    """定位本机 Antigravity CLI（agy）可执行文件。"""
    configured = (configured_path or "").strip()
    if configured:
        p = Path(configured)
        if p.is_file():
            return str(p.resolve())
        found = shutil.which(configured)
        if found:
            return found

    found = shutil.which("agy")
    if found:
        return found

    home = Path.home()
    candidates: list[Path] = [
        home / "agy-quota-monitor" / "bin" / "agy.exe",
        home / ".local" / "bin" / "agy.exe",
        home / ".local" / "bin" / "agy",
        home / ".antigravity" / "bin" / "agy.exe",
        home / ".antigravity" / "bin" / "agy",
        home / ".gemini" / "antigravity-cli" / "agy.exe",
        home / ".gemini" / "antigravity-cli" / "agy",
        home / ".gemini" / "bin" / "agy.exe",
        home / ".gemini" / "bin" / "agy",
    ]
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    if local_app_data:
        lad = Path(local_app_data)
        candidates.extend(
            [
                lad / "Programs" / "Antigravity CLI" / "agy.exe",
                lad / "Antigravity" / "agy.exe",
            ]
        )

    for cand in candidates:
        if cand.is_file():
            return str(cand)
    return None


def _get_windows_system_proxy() -> str:
    if sys.platform != "win32":
        return ""
    try:
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Internet Settings",
        ) as key:
            enabled, _ = winreg.QueryValueEx(key, "ProxyEnable")
            if int(enabled) != 1:
                return ""
            raw_proxy, _ = winreg.QueryValueEx(key, "ProxyServer")
    except OSError:
        return ""

    raw_proxy = str(raw_proxy or "").strip()
    if not raw_proxy:
        return ""
    picked = ""
    if "=" in raw_proxy:
        m = re.search(r"https=([^;]+)", raw_proxy, re.IGNORECASE)
        if not m:
            m = re.search(r"http=([^;]+)", raw_proxy, re.IGNORECASE)
        if m:
            picked = m.group(1).strip()
    else:
        picked = raw_proxy
    if not picked:
        return ""
    if not re.match(r"^[a-zA-Z]+://", picked):
        picked = f"http://{picked}"
    return picked


def _build_agy_env() -> dict[str, str]:
    """清理父会话 ANTIGRAVITY_* / AGY_* 变量，并按需注入 Windows 系统代理。"""
    env = {
        k: v
        for k, v in os.environ.items()
        if not k.startswith(("ANTIGRAVITY_", "AGY_"))
    }
    env["AGY_CLI_DISABLE_AUTO_UPDATE"] = "true"
    env["AGY_CLI_GRAPHICS"] = "off"
    env["AGY_CLI_OSC94"] = "off"

    proxy_keys = ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy")
    if not any(env.get(k) for k in proxy_keys):
        sys_proxy = _get_windows_system_proxy()
        if sys_proxy:
            env["HTTPS_PROXY"] = sys_proxy
            env["HTTP_PROXY"] = sys_proxy
            env["https_proxy"] = sys_proxy
            env["http_proxy"] = sys_proxy
            if not env.get("NO_PROXY") and not env.get("no_proxy"):
                env["NO_PROXY"] = "localhost,127.0.0.1,::1"
                env["no_proxy"] = "localhost,127.0.0.1,::1"
    return env


def _run_agy_probe_cmd(exe: str, *args: str, timeout: int = 20) -> tuple[int, str, str]:
    try:
        proc = subprocess.run(
            _agy_cmd_prefix(exe) + list(args),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=_build_agy_env(),
            timeout=timeout,
        )
        return proc.returncode, proc.stdout or "", proc.stderr or ""
    except (subprocess.TimeoutExpired, OSError) as exc:
        return -1, "", str(exc)


_AGY_PROBE_TTL = 300.0
_agy_probe_cache: dict = {"at": 0.0, "data": None}
_agy_probe_lock = threading.Lock()


def probe_agy(force: bool = False) -> dict:
    """探测本机 Antigravity CLI 可用性、版本、登录账号与完整模型列表。"""
    now = time.monotonic()
    with _agy_probe_lock:
        if (
            not force
            and _agy_probe_cache["data"] is not None
            and now - _agy_probe_cache["at"] < _AGY_PROBE_TTL
        ):
            return _agy_probe_cache["data"]

    exe = resolve_agy_executable(settings.agy_bin)
    if exe is None:
        data = {
            "available": False,
            "version": "",
            "account": "",
            "detail": "未找到 agy CLI（请安装 Antigravity CLI 或配置 TIDELINE_AGY_BIN）",
            "default_response_model": settings.agy_response_model,
            "default_digest_model": settings.agy_digest_model,
            "models": list(BUILTIN_AGY_MODELS),
        }
        with _agy_probe_lock:
            _agy_probe_cache.update(at=now, data=data)
        return data

    ver_rc, ver_out, ver_err = _run_agy_probe_cmd(exe, "--version", timeout=15)
    version = ""
    if ver_rc == 0:
        ver_text = (ver_out.strip() or ver_err.strip())
        version = ver_text.splitlines()[0].strip() if ver_text else ""

    login_rc, login_out, login_err = _run_agy_probe_cmd(exe, "login", "--status", timeout=15)
    login_combined = f"{login_out}\n{login_err}"
    account = ""
    m = re.search(r"Signed in as\s+([^\s()]+@[^\s()]+)", login_combined)
    if m:
        account = m.group(1).strip()
    signed_in = login_rc == 0

    models_rc, models_out, _ = _run_agy_probe_cmd(exe, "models", timeout=20)
    discovered = parse_agy_models_output(models_out) if models_rc == 0 else []
    models = discovered if discovered else list(BUILTIN_AGY_MODELS)

    parts: list[str] = []
    if version:
        parts.append(f"agy {version}")
    else:
        parts.append("agy CLI")
    if signed_in:
        parts.append(f"已登录 {account}" if account else "已登录")
    else:
        parts.append("未登录")

    data = {
        "available": signed_in,
        "version": version,
        "account": account,
        "detail": "，".join(parts),
        "default_response_model": settings.agy_response_model,
        "default_digest_model": settings.agy_digest_model,
        "models": models,
    }
    with _agy_probe_lock:
        _agy_probe_cache.update(at=now, data=data)
    return data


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
    text = (raw or "").strip()
    if not text:
        return DigestDelta()

    data = None
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if 0 <= start < end:
            try:
                data = json.loads(text[start : end + 1])
            except json.JSONDecodeError:
                return DigestDelta()
        else:
            return DigestDelta()

    if not isinstance(data, dict):
        return DigestDelta()
    return DigestDelta(
        new_entries=data.get("new_entries", []) if isinstance(data.get("new_entries", []), list) else [],
        retract_ids=data.get("retract_ids", []) if isinstance(data.get("retract_ids", []), list) else [],
    )


def _build_agent_markdown(agent_name: str, system_prompt: str, *, allow_read: bool) -> str:
    tools_block = "tools:\n  - read_file\n" if allow_read else "tools: []\n"
    return (
        "---\n"
        f"name: {agent_name}\n"
        "description: Tideline inference agent\n"
        "mainAgent: true\n"
        "subagent: false\n"
        "excludeDefaultComponents: true\n"
        f"{tools_block}"
        "---\n\n"
        "# System Prompt\n\n"
        f"{system_prompt}\n"
    )


class AgyCliProvider:
    """通过 Antigravity CLI（`agy` stream-json 无头模式）推理，走订阅额度。

    隔离策略：每次调用创建独立临时工作区（含空 `.git/` 阻断上层规则发现）
    与 `excludeDefaultComponents: true` 自定义 agent，避免吸入本机项目上下文或多余工具。
    """

    def __init__(self, *, use_app_settings: bool = True) -> None:
        exe = resolve_agy_executable(settings.agy_bin)
        if exe is None:
            raise RuntimeError("未找到 agy CLI，请安装 Antigravity CLI 或配置 TIDELINE_AGY_BIN")
        self._exe = exe
        self._cmd = _agy_cmd_prefix(exe)
        self._use_app_settings = use_app_settings

    def _resolve_model(self, *, kind: str, override: str) -> str:
        if override and override.strip():
            return override.strip()
        if self._use_app_settings:
            from .appsettings import KEY_DIGEST_MODEL, KEY_RESPONSE_MODEL, get_app_setting

            key = KEY_RESPONSE_MODEL if kind == "response" else KEY_DIGEST_MODEL
            saved = get_app_setting(key, "").strip()
            if saved:
                return saved
        return settings.agy_response_model if kind == "response" else settings.agy_digest_model

    def _run_stream(
        self,
        *,
        agent_name: str,
        system_prompt: str,
        prompt: str,
        model: str,
        effort: str = "",
        photo_src: Path | None = None,
    ) -> Iterator[str]:
        work_dir = Path(tempfile.mkdtemp(prefix="tideline-agy-")).resolve()
        proc: subprocess.Popen | None = None
        stderr_chunks: list[str] = []
        stderr_thread: threading.Thread | None = None

        try:
            (work_dir / ".git").mkdir()
            allow_read = False
            final_prompt = prompt
            if photo_src is not None and photo_src.exists():
                photo_file = work_dir / "current_photo.jpg"
                downsample_to_path(photo_src, photo_file, settings.vision_max_px)
                allow_read = True
                prefix = (
                    f"当前材料的照片位于绝对路径 {photo_file} 。"
                    "请先静默调用 read_file 工具查看这张照片"
                    "（调用工具前不要输出任何过渡文字，回应正文中也不要提及文件路径或工具调用），"
                    "再按系统指令直接回应用户。"
                )
                final_prompt = f"{prefix}\n\n{prompt}"

            agent_dir = work_dir / ".agents" / "agents" / agent_name
            agent_dir.mkdir(parents=True)
            (agent_dir / "agent.md").write_text(
                _build_agent_markdown(agent_name, system_prompt, allow_read=allow_read),
                encoding="utf-8",
            )

            args = self._cmd + [
                "--agent", agent_name,
                "--model", model,
                "--add-dir", str(work_dir),
                "--input-format", "stream-json",
                "--output-format", "stream-json",
                "--disable-slash-commands",
                "--print-timeout", f"{settings.ai_stall_timeout_seconds}s",
            ]
            if effort and effort.strip():
                args += ["--effort", effort.strip()]

            proc = subprocess.Popen(
                args,
                cwd=str(work_dir),
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                env=_build_agy_env(),
            )

            def _drain_stderr(pipe) -> None:
                try:
                    total = 0
                    for line in pipe:
                        if total < 8192:
                            stderr_chunks.append(line)
                            total += len(line)
                except OSError:
                    pass

            assert proc.stdin is not None and proc.stdout is not None and proc.stderr is not None
            stderr_thread = threading.Thread(
                target=_drain_stderr, args=(proc.stderr,), daemon=True
            )
            stderr_thread.start()

            payload = json.dumps(
                {"event": "user", "message": {"content": final_prompt}},
                ensure_ascii=False,
            ) + "\n"
            proc.stdin.write(payload)
            proc.stdin.flush()
            proc.stdin.close()

            got_delta = False
            fallback = ""
            saw_result = False
            for line in proc.stdout:
                line = line.strip()
                if not line:
                    continue
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue
                ev_type = obj.get("event")
                if ev_type == "step_update":
                    step = obj.get("step_update") or {}
                    if step.get("step_type") == "agent_response":
                        delta = step.get("text_delta")
                        if delta:
                            got_delta = True
                            yield delta
                elif ev_type == "result":
                    saw_result = True
                    res = obj.get("result") or {}
                    if res.get("status") != "SUCCESS":
                        detail = res.get("error") or res.get("status") or "unknown error"
                        raise RuntimeError(f"agy 推理失败：{detail}")
                    fallback = res.get("response") or ""

            if not got_delta and fallback:
                yield fallback

            rc = proc.wait(timeout=10)
            if not saw_result and not got_delta and rc != 0:
                if stderr_thread is not None:
                    stderr_thread.join(timeout=1)
                tail = "".join(stderr_chunks).strip().splitlines()[-3:]
                suffix = ("：" + " / ".join(tail)) if tail else ""
                raise RuntimeError(f"agy 推理异常退出（exit {rc}）{suffix}")
        finally:
            if proc is not None:
                if proc.poll() is None:
                    proc.kill()
                    try:
                        proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        pass
                for pipe in (proc.stdin, proc.stdout, proc.stderr):
                    if pipe is not None:
                        try:
                            pipe.close()
                        except OSError:
                            pass
            if stderr_thread is not None:
                stderr_thread.join(timeout=1)
            shutil.rmtree(work_dir, ignore_errors=True)

    def stream_response(self, ctx: ResponseContext, *, model: str = "") -> Iterator[str]:
        parts = [_build_context_text(ctx)]
        if ctx.recent_dialogue:
            lines = [
                ("用户" if role == "user" else "你此前的回应") + f"：{text}"
                for role, text in ctx.recent_dialogue
            ]
            parts.append("## 此前对话\n" + "\n\n".join(lines))
        parts.append(f"## 用户本轮讲述\n{ctx.latest_input}")

        target_model = self._resolve_model(kind="response", override=model)
        yield from self._run_stream(
            agent_name="tideline-respond",
            system_prompt=RESPONSE_SYSTEM_PROMPT,
            prompt="\n\n".join(parts),
            model=target_model,
            effort=settings.agy_response_effort,
            photo_src=ctx.current_photo,
        )

    def extract_digest(
        self,
        project_name: str,
        new_events: list[dict],
        existing_entries: list[dict],
        *,
        model: str = "",
    ) -> DigestDelta:
        user_text = _build_digest_user_text(project_name, new_events, existing_entries)
        target_model = self._resolve_model(kind="digest", override=model)
        raw = "".join(
            self._run_stream(
                agent_name="tideline-digest",
                system_prompt=DIGEST_SYSTEM_PROMPT,
                prompt=user_text,
                model=target_model,
                effort=settings.agy_digest_effort,
                photo_src=None,
            )
        )
        return _parse_digest_delta(raw)


class EchoProvider:
    """无可用 AGY CLI 时的本地开发替身：不调外部服务，回显固定文案。"""

    def stream_response(self, ctx: ResponseContext) -> Iterator[str]:
        yield (
            "（开发模式：未检测到可用 Antigravity CLI，这是占位回应。）\n"
            f"收到讲述 {len(ctx.latest_input)} 字；"
            f"纪要 {len(ctx.digest_lines)} 条；邻近材料 {len(ctx.neighbor_texts)} 条。"
        )

    def extract_digest(self, project_name, new_events, existing_entries) -> DigestDelta:
        return DigestDelta()


def get_provider() -> AIProvider:
    mode = (settings.ai_provider or "auto").strip().lower()
    if mode in ("agy", "agy_cli"):
        return AgyCliProvider()
    if mode == "bridge":
        from .bridge import BridgeProvider  # 延迟导入：bridge.py 顶层 import 本模块，避免循环

        return BridgeProvider()
    if mode == "echo":
        return EchoProvider()
    if mode == "auto":
        if resolve_agy_executable(settings.agy_bin) is not None:
            return AgyCliProvider()
        return EchoProvider()
    raise RuntimeError(f"未知 TIDELINE_AI_PROVIDER: {mode}")
