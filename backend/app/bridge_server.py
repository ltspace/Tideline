"""潮痕桥接服务：跑在装有 Antigravity CLI（agy）的机器上，把推理能力借给远端的潮痕实例。

NAS 上的后端（TIDELINE_AI_PROVIDER=bridge）把上下文 POST 过来，
本服务用本机 `agy` 生成回应并流式返回。

协议定义见 services/bridge.py（v3），本文件只是服务端入口。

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
from .services.ai import AgyCliProvider, probe_agy
from .services.bridge import PROTOCOL_VERSION, payload_to_context

app = FastAPI(title="Tideline Bridge")

_provider: AgyCliProvider | None = None


def _get_provider() -> AgyCliProvider:
    global _provider
    if _provider is None:
        try:
            _provider = AgyCliProvider(use_app_settings=False)
        except RuntimeError as exc:
            raise HTTPException(503, f"agy unavailable: {exc}") from exc
    return _provider


def _auth(token: str) -> None:
    if not settings.bridge_token:
        raise HTTPException(500, "bridge token not configured on server")
    if token != settings.bridge_token:
        raise HTTPException(401, "bad bridge token")


@app.get("/health")
def health(refresh: bool = False, x_bridge_token: str = Header("")):
    """基础健康探测无需鉴权；带有效 token 时附带 AGY 运行时详情与完整模型列表。"""
    out: dict = {"ok": True, "protocol": PROTOCOL_VERSION}
    if settings.bridge_token and x_bridge_token == settings.bridge_token:
        agy = probe_agy(force=refresh)
        out["agy"] = agy
        # 兼容尚未升级到 v3 的旧版 NAS 前端状态页
        out["default_engine"] = "agy"
        out["engines"] = {
            "agy": {
                "available": agy["available"],
                "detail": agy["detail"],
                "models": (
                    f"回应 {agy['default_response_model']} / 纪要 {agy['default_digest_model']}"
                ),
            }
        }
    return out


@app.post("/respond")
def respond(body: dict, x_bridge_token: str = Header("")):
    _auth(x_bridge_token)
    provider = _get_provider()
    # 忽略旧版 v2 NAS 端可能透传的 engine 字段，确保过渡期平滑兼容
    model = (body.get("response_model") or "").strip() or settings.agy_response_model

    photo_path: Path | None = None
    if body.get("photo_b64"):
        fd, name = tempfile.mkstemp(suffix=".jpg", prefix="bridge-photo-")
        os.close(fd)
        photo_path = Path(name)
        photo_path.write_bytes(base64.standard_b64decode(body["photo_b64"]))

    ctx = payload_to_context(body, photo_path)

    def stream():
        try:
            for delta in provider.stream_response(ctx, model=model):
                yield f"data: {json.dumps({'delta': delta}, ensure_ascii=False)}\n\n"
            yield f"data: {json.dumps({'done': True})}\n\n"
        except Exception as exc:  # noqa: BLE001 —— 透传错误给调用方展示
            yield f"data: {json.dumps({'error': str(exc)}, ensure_ascii=False)}\n\n"
        finally:
            if photo_path is not None:
                photo_path.unlink(missing_ok=True)

    return StreamingResponse(stream(), media_type="text/event-stream")


@app.post("/digest")
def digest(body: dict, x_bridge_token: str = Header("")):
    _auth(x_bridge_token)
    provider = _get_provider()
    # 忽略旧版 v2 NAS 端可能透传的 engine 字段
    model = (body.get("digest_model") or "").strip() or settings.agy_digest_model
    delta = provider.extract_digest(
        body.get("project_name", ""),
        body.get("new_events", []),
        body.get("existing_entries", []),
        model=model,
    )
    return {"new_entries": delta.new_entries, "retract_ids": delta.retract_ids}
