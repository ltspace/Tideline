"""AppSetting 读写助手：给 services 层用的短会话封装（调用方无需持有 db session）。"""
from __future__ import annotations

from ..db import SessionLocal
from ..models import AppSetting

# 当前选用的 AGY 模型（空串 = 跟随服务端默认配置）
KEY_RESPONSE_MODEL = "agy_response_model"
KEY_DIGEST_MODEL = "agy_digest_model"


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


def get_selected_models() -> tuple[str, str]:
    """返回 (response_model, digest_model)，空串表示跟随服务端默认配置。"""
    return (
        get_app_setting(KEY_RESPONSE_MODEL, ""),
        get_app_setting(KEY_DIGEST_MODEL, ""),
    )


def set_selected_models(response_model: str, digest_model: str) -> None:
    db = SessionLocal()
    try:
        for key, value in (
            (KEY_RESPONSE_MODEL, response_model),
            (KEY_DIGEST_MODEL, digest_model),
        ):
            row = db.get(AppSetting, key)
            if row is None:
                db.add(AppSetting(key=key, value=value))
            else:
                row.value = value
        db.commit()
    finally:
        db.close()
