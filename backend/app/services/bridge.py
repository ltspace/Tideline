"""桥接协议 v1 的唯一定义处：载荷编解码 + 客户端 Provider。

服务端见 app/bridge_server.py；两端共用本模块以保证协议同步（避免散落两处各自维护）。
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Iterator

from .ai import DigestDelta, ResponseContext
from ..config import settings

PROTOCOL_VERSION = 1
TOKEN_HEADER = "X-Bridge-Token"


def context_to_payload(ctx: ResponseContext, vision_max_px: int) -> dict:
    """ResponseContext → 可 JSON 化的桥接载荷（照片降采样后 base64）。"""
    from .images import encode_for_vision

    payload = {
        "project_name": ctx.project_name,
        "project_background": ctx.project_background,
        "digest_lines": ctx.digest_lines,
        "current_material_desc": ctx.current_material_desc,
        "neighbor_texts": ctx.neighbor_texts,
        "recent_dialogue": [list(t) for t in ctx.recent_dialogue],
        "latest_input": ctx.latest_input,
    }
    if ctx.current_photo is not None and ctx.current_photo.exists():
        media_type, b64 = encode_for_vision(ctx.current_photo, vision_max_px)
        payload["photo_media_type"] = media_type
        payload["photo_b64"] = b64
    return payload


def payload_to_context(body: dict, photo_path: Path | None) -> ResponseContext:
    """桥接载荷 → ResponseContext（bridge_server 收到请求后的反向转换）。"""
    return ResponseContext(
        project_name=body.get("project_name", ""),
        project_background=body.get("project_background", ""),
        digest_lines=body.get("digest_lines", []),
        current_photo=photo_path,
        current_material_desc=body.get("current_material_desc", ""),
        neighbor_texts=body.get("neighbor_texts", []),
        recent_dialogue=[tuple(t) for t in body.get("recent_dialogue", [])],
        latest_input=body.get("latest_input", ""),
    )


class BridgeProvider:
    """把推理请求转发给远端桥接服务（bridge_server.py），由对端的 Claude Code CLI 执行。

    适用场景：部署机（如国内家宽上的 NAS）无法直连 Anthropic，而另一台机器可以。
    """

    def __init__(self) -> None:
        if not settings.bridge_url:
            raise RuntimeError("TIDELINE_BRIDGE_URL not configured")
        self._base = settings.bridge_url.rstrip("/")
        self._headers = {TOKEN_HEADER: settings.bridge_token}

    def stream_response(self, ctx: ResponseContext) -> Iterator[str]:
        import httpx

        payload = context_to_payload(ctx, settings.vision_max_px)
        with httpx.Client(timeout=httpx.Timeout(300, connect=30)) as client:
            with client.stream(
                "POST", f"{self._base}/respond", json=payload, headers=self._headers
            ) as r:
                r.raise_for_status()
                for line in r.iter_lines():
                    if not line.startswith("data: "):
                        continue
                    obj = json.loads(line[6:])
                    if obj.get("error"):
                        raise RuntimeError(obj["error"])
                    if "delta" in obj:
                        yield obj["delta"]

    def extract_digest(
        self, project_name: str, new_events: list[dict], existing_entries: list[dict]
    ) -> DigestDelta:
        import httpx

        r = httpx.post(
            f"{self._base}/digest",
            json={
                "project_name": project_name,
                "new_events": new_events,
                "existing_entries": existing_entries,
            },
            headers=self._headers,
            timeout=300,
        )
        r.raise_for_status()
        data = r.json()
        return DigestDelta(
            new_entries=data.get("new_entries", []),
            retract_ids=data.get("retract_ids", []),
        )
