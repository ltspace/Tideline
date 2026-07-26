"""服务状态控制台的后端：整条推理链路各跳的状态聚合 + 引擎热切换。

链路（bridge 模式下）：本服务（NAS 容器）→ Cloudflare 隧道 → 桥接主机 → CLI 引擎。
桥接主机的引擎详情（CLI 版本/登录态）由 bridge /health 带 token 返回，这里透传。
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Event, Material, Project
from ..schemas import EngineIn
from ..services.appsettings import KEY_BRIDGE_ENGINE, get_app_setting, set_app_setting

router = APIRouter(prefix="/api/system", tags=["system"])

_ENGINE_CHOICES = ("", "claude", "codex")  # 空 = 跟随桥接主机默认


@router.get("/status")
def system_status(db: Session = Depends(get_db)):
    app_card = {
        "provider": settings.ai_provider,
        "project_count": db.scalar(select(func.count(Project.id))),
        "material_count": db.scalar(select(func.count(Material.id))),
        "event_count": db.scalar(select(func.count(Event.id))),
        "db_size_bytes": settings.db_path.stat().st_size if settings.db_path.exists() else 0,
    }

    bridge = {"configured": False, "reachable": False}
    if settings.ai_provider == "bridge":
        from ..services.bridge import fetch_bridge_status

        bridge = fetch_bridge_status()

    return {
        "app": app_card,
        "bridge": bridge,
        # 当前引擎选择（应用内热切换值；空 = 跟随桥接主机默认引擎）
        "engine": get_app_setting(KEY_BRIDGE_ENGINE, ""),
    }


@router.put("/engine")
def set_engine(body: EngineIn):
    if settings.ai_provider != "bridge":
        raise HTTPException(409, "当前不是桥接模式，无引擎可切换")
    if body.engine not in _ENGINE_CHOICES:
        raise HTTPException(422, f"未知引擎：{body.engine}")
    set_app_setting(KEY_BRIDGE_ENGINE, body.engine)
    return {"ok": True, "engine": body.engine}
