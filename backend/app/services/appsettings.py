"""AppSetting 读写助手：给 services 层用的短会话封装（调用方无需持有 db session）。"""
from __future__ import annotations

from ..db import SessionLocal
from ..models import AppSetting

# 当前桥接引擎选择（"claude" | "codex"；空 = 跟随桥接主机默认）
KEY_BRIDGE_ENGINE = "bridge_engine"


def get_app_setting(key: str, default: str = "") -> str:
    db = SessionLocal()
    try:
        row = db.get(AppSetting, key)
        return row.value if row is not None else default
    finally:
        db.close()


def set_app_setting(key: str, value: str) -> None:
    db = SessionLocal()
    try:
        row = db.get(AppSetting, key)
        if row is None:
            db.add(AppSetting(key=key, value=value))
        else:
            row.value = value
        db.commit()
    finally:
        db.close()
