"""潮痕桥接服务：跑在能使用 AI CLI 的机器上，把推理能力借给远端的潮痕实例。

NAS 上的后端（TIDELINE_AI_PROVIDER=bridge）把上下文 POST 过来，
本服务用本机 CLI 生成回应流回去。消息真正从这台机器发往模型厂商。

支持两个引擎（按请求 payload 的 engine 字段选择，缺省走 TIDELINE_BRIDGE_CLI）：
- claude：Claude Code CLI（Claude 订阅）——主通道
- codex：OpenAI Codex CLI（ChatGPT 订阅）——备用/对照通道

协议定义见 services/bridge.py（载荷编解码、header 名、版本号），本文件只是服务端入口。

启动（本机）：
    set TIDELINE_BRIDGE_TOKEN=<共享密钥>
    uv run uvicorn app.bridge_server:app --host 127.0.0.1 --port 18080
对外暴露建议走 cloudflared tunnel，不要直接开公网端口。
"""
from __future__ import annotations

import base64
import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import StreamingResponse

from .config import settings
from .services.ai import AIProvider, ClaudeCodeProvider, CodexCliProvider
from .services.bridge import PROTOCOL_VERSION, payload_to_context

app = FastAPI(title="Tideline Bridge")

ENGINES = ("claude", "codex")
_providers: dict[str, AIProvider] = {}


def _get_provider(engine: str) -> AIProvider:
    """按引擎名取 provider，懒构造：某个 CLI 缺失只影响选它的请求。"""
    if engine not in ENGINES:
        raise HTTPException(400, f"unknown engine: {engine}")
    if engine not in _providers:
        try:
            _providers[engine] = (
                ClaudeCodeProvider() if engine == "claude" else CodexCliProvider()
            )
        except RuntimeError as exc:
            raise HTTPException(503, f"engine {engine} unavailable: {exc}") from exc
    return _providers[engine]


def _auth(token: str) -> None:
    if not settings.bridge_token:
        raise HTTPException(500, "bridge token not configured on server")
    if token != settings.bridge_token:
        raise HTTPException(401, "bad bridge token")


def _cli_line(name: str, *args: str) -> str | None:
    """跑一条 CLI 命令拿首行输出（探测版本/登录态用）；失败返回 None。"""
    exe = shutil.which(name)
    if exe is None:
        return None
    cmd = ["cmd", "/c", exe] if exe.lower().endswith((".cmd", ".bat")) else [exe]
    try:
        proc = subprocess.run(
            cmd + list(args), capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=30,
        )
    except (subprocess.TimeoutExpired, OSError):
        return None
    if proc.returncode != 0:
        return None
    # codex login status 之类的命令把状态文本写到 stderr（退出码才是判据），两边都收
    text = (proc.stdout or "").strip() or (proc.stderr or "").strip()
    return text.splitlines()[0] if text else ""


# 引擎探测结果缓存：version/登录态探测各要起一次 CLI 进程（秒级），不能每次 /health 都跑
_ENGINE_PROBE_TTL = 300.0
_engine_cache: dict = {"at": 0.0, "data": None}


def _probe_engines() -> dict:
    now = time.monotonic()
    if _engine_cache["data"] is not None and now - _engine_cache["at"] < _ENGINE_PROBE_TTL:
        return _engine_cache["data"]

    claude_ver = _cli_line("claude", "--version")
    claude = {
        "available": claude_ver is not None,
        "detail": claude_ver or "未找到 claude CLI",
        "models": f"回应 {settings.cli_response_model} / 纪要 {settings.cli_digest_model}",
    }

    codex_ver = _cli_line("codex", "--version")
    if codex_ver is None:
        codex = {"available": False, "detail": "未找到 codex CLI", "models": ""}
    else:
        login = _cli_line("codex", "login", "status")  # 未登录时退出码非 0 → None
        codex = {
            "available": login is not None,
            "detail": codex_ver + ("，" + (login or "已登录") if login is not None else "，未登录"),
            "models": f"回应 {settings.codex_response_model} / 纪要 {settings.codex_digest_model}",
        }

    data = {"claude": claude, "codex": codex}
    _engine_cache.update(at=now, data=data)
    return data


@app.get("/health")
def health(x_bridge_token: str = Header("")):
    """基础健康探测无需鉴权（与旧版兼容）；带有效 token 时附带引擎详情。"""
    out = {"ok": True, "protocol": PROTOCOL_VERSION}
    if settings.bridge_token and x_bridge_token == settings.bridge_token:
        out["default_engine"] = settings.bridge_cli
        out["engines"] = _probe_engines()
    return out


@app.post("/respond")
def respond(body: dict, x_bridge_token: str = Header("")):
    _auth(x_bridge_token)
    provider = _get_provider(body.get("engine") or settings.bridge_cli)

    photo_path: Path | None = None
    if body.get("photo_b64"):
        fd, name = tempfile.mkstemp(suffix=".jpg", prefix="bridge-photo-")
        os.close(fd)
        photo_path = Path(name)
        photo_path.write_bytes(base64.standard_b64decode(body["photo_b64"]))

    ctx = payload_to_context(body, photo_path)

    def stream():
        try:
            for delta in provider.stream_response(ctx):
                yield f"data: {json.dumps({'delta': delta}, ensure_ascii=False)}\n\n"
            yield f"data: {json.dumps({'done': True})}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'error': str(exc)}, ensure_ascii=False)}\n\n"
        finally:
            if photo_path is not None:
                photo_path.unlink(missing_ok=True)

    return StreamingResponse(stream(), media_type="text/event-stream")


@app.post("/digest")
def digest(body: dict, x_bridge_token: str = Header("")):
    _auth(x_bridge_token)
    provider = _get_provider(body.get("engine") or settings.bridge_cli)
    delta = provider.extract_digest(
        body.get("project_name", ""),
        body.get("new_events", []),
        body.get("existing_entries", []),
    )
    return {"new_entries": delta.new_entries, "retract_ids": delta.retract_ids}
