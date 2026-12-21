"""服务状态控制台的后端：推理链路状态聚合 + 全量 AGY 模型热切换。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Event, Material, Project
from ..schemas import ModelsIn
from ..services.ai import BUILTIN_AGY_MODELS, probe_agy
from ..services.appsettings import get_selected_models, set_selected_models

router = APIRouter(prefix="/api/system", tags=["system"])


def _offline_agy(detail: str) -> dict:
    return {
        "available": False,
        "version": "",
        "account": "",
        "detail": detail,
        "default_response_model": settings.agy_response_model,
        "default_digest_model": settings.agy_digest_model,
        "models": list(BUILTIN_AGY_MODELS),
    }


@router.get("/status")
def system_status(refresh: bool = False, db: Session = Depends(get_db)):
    app_card = {
        "provider": settings.ai_provider,
        "project_count": db.scalar(select(func.count(Project.id))),
        "material_count": db.scalar(select(func.count(Material.id))),
        "event_count": db.scalar(select(func.count(Event.id))),
        "db_size_bytes": settings.db_path.stat().st_size if settings.db_path.exists() else 0,
    }

    if settings.ai_provider == "bridge":
        from ..services.bridge import fetch_bridge_status

        bridge = fetch_bridge_status(refresh=refresh)
        raw_agy = bridge.get("agy")
        if isinstance(raw_agy, dict):
            agy = raw_agy
        elif bridge.get("reachable"):
            agy = _offline_agy("桥接主机尚未返回 AGY 运行时详情（可能仍在运行旧版桥接服务）")
        else:
            agy = _offline_agy("桥接主机不可达，暂显示内置 AGY 模型目录")
        # agy 详情提升到顶层字段，避免在 bridge 对象内重复传大数组
        bridge_out = {k: v for k, v in bridge.items() if k != "agy"}
    else:
        bridge_out = {"configured": False, "reachable": False}
        agy = probe_agy(force=refresh)

    resp_model, dig_model = get_selected_models()
    return {
        "app": app_card,
        "bridge": bridge_out,
        "agy": agy,
        "models": {
            "response_model": resp_model,
            "digest_model": dig_model,
        },
    }


@router.put("/models")
def set_models(body: ModelsIn):
    if settings.ai_provider == "echo":
        raise HTTPException(409, "当前为开发占位模式，无模型可切换")

    allowed_ids = {m["id"] for m in BUILTIN_AGY_MODELS}
    if settings.ai_provider == "bridge":
        from ..services.bridge import fetch_bridge_status

        bridge = fetch_bridge_status()
        live_agy = bridge.get("agy")
    else:
        live_agy = probe_agy()

    if isinstance(live_agy, dict):
        for item in live_agy.get("models") or []:
            if isinstance(item, dict) and item.get("id"):
                allowed_ids.add(str(item["id"]))

    resp_model = body.response_model.strip()
    dig_model = body.digest_model.strip()
    if resp_model and resp_model not in allowed_ids:
        raise HTTPException(422, f"未知回应模型：{resp_model}")
    if dig_model and dig_model not in allowed_ids:
        raise HTTPException(422, f"未知纪要模型：{dig_model}")

    set_selected_models(resp_model, dig_model)
    return {
        "ok": True,
        "models": {
            "response_model": resp_model,
            "digest_model": dig_model,
        },
    }
