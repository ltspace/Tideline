"""潮痕桥接服务：跑在能使用 Claude Code CLI 的机器上，把推理能力借给远端的潮痕实例。

NAS 上的后端（TIDELINE_AI_PROVIDER=bridge）把上下文 POST 过来，
本服务用本机 claude CLI 生成回应流回去。消息真正从这台机器发往 Anthropic。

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
import tempfile
from pathlib import Path

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import StreamingResponse

from .config import settings
from .services.ai import ClaudeCodeProvider
from .services.bridge import PROTOCOL_VERSION, payload_to_context

app = FastAPI(title="Tideline Bridge")
_provider = ClaudeCodeProvider()


def _auth(token: str) -> None:
    if not settings.bridge_token:
        raise HTTPException(500, "bridge token not configured on server")
    if token != settings.bridge_token:
        raise HTTPException(401, "bad bridge token")


@app.get("/health")
def health():
    return {"ok": True, "protocol": PROTOCOL_VERSION}


@app.post("/respond")
def respond(body: dict, x_bridge_token: str = Header("")):
    _auth(x_bridge_token)

    photo_path: Path | None = None
    if body.get("photo_b64"):
        fd, name = tempfile.mkstemp(suffix=".jpg", prefix="bridge-photo-")
        os.close(fd)
        photo_path = Path(name)
        photo_path.write_bytes(base64.standard_b64decode(body["photo_b64"]))

    ctx = payload_to_context(body, photo_path)

    def stream():
        try:
            for delta in _provider.stream_response(ctx):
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
    delta = _provider.extract_digest(
        body.get("project_name", ""),
        body.get("new_events", []),
        body.get("existing_entries", []),
    )
    return {"new_entries": delta.new_entries, "retract_ids": delta.retract_ids}
