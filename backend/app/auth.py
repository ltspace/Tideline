"""单用户会话鉴权（决策 3/13）：签名 cookie，密码未配置时视为开发模式放行。"""
from __future__ import annotations

import secrets

from fastapi import APIRouter, HTTPException, Request, Response
from itsdangerous import BadSignature, URLSafeTimedSerializer

from .config import settings
from .schemas import LoginIn

COOKIE_NAME = "tideline_session"

_serializer = URLSafeTimedSerializer(settings.secret_key, salt="tideline-auth")

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _is_valid_session(request: Request) -> bool:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return False
    try:
        _serializer.loads(token, max_age=settings.session_max_age)
        return True
    except BadSignature:
        return False


async def require_auth(request: Request) -> None:
    """FastAPI dependency：除登录接口外的所有 /api 路由都挂它。"""
    if not settings.auth_enabled:
        return
    if not _is_valid_session(request):
        raise HTTPException(status_code=401, detail="unauthorized")


@router.post("/login")
def login(body: LoginIn, response: Response):
    if not settings.auth_enabled:
        return {"ok": True, "dev_mode": True}
    if not secrets.compare_digest(body.password, settings.password):
        raise HTTPException(status_code=401, detail="wrong password")
    token = _serializer.dumps({"u": "owner"})
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=settings.session_max_age,
        httponly=True,
        samesite="lax",
        # NAS/Tailscale 部署走 https 时应置 True；本地 http 开发置 False
        secure=False,
    )
    return {"ok": True}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE_NAME)
    return {"ok": True}


@router.get("/me")
def me(request: Request):
    if not settings.auth_enabled:
        return {"authed": True, "dev_mode": True}
    return {"authed": _is_valid_session(request)}
