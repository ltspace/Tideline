from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from . import auth
from .config import settings
from .db import Base, engine
from .routers import export, materials, memory, projects, system


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.media_dir.mkdir(parents=True, exist_ok=True)
    settings.thumb_dir.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(engine)
    yield


app = FastAPI(title="Tideline 潮痕", lifespan=lifespan)

# 本地开发时 Vite 在 5173，生产环境前端由本服务托管、同源无需 CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
protected = [Depends(auth.require_auth)]
app.include_router(projects.router, dependencies=protected)
app.include_router(materials.router, dependencies=protected)
app.include_router(memory.router, dependencies=protected)
app.include_router(export.router, dependencies=protected)
app.include_router(system.router, dependencies=protected)


@app.get("/api/health")
def health():
    return {"ok": True, "auth_enabled": settings.auth_enabled}


# 生产：前端构建产物由后端托管（Docker 镜像里拷到 ./static）
_static = settings.data_dir.parent / "static"
if _static.is_dir():
    app.mount("/", StaticFiles(directory=_static, html=True), name="frontend")
