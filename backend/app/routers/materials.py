import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Event, EventType, Material, MaterialKind, Project
from ..schemas import MaterialOut, MaterialUpdate
from ..services.context import sorted_materials
from ..services.exif import extract_taken_time
from ..services.images import make_cover, make_thumbnail

router = APIRouter(prefix="/api", tags=["materials"])

_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".heic", ".heif"}


def _material_out(db: Session, m: Material) -> MaterialOut:
    out = MaterialOut.model_validate(m)
    out.narration_count = (
        db.scalar(
            select(func.count(Event.id)).where(
                Event.material_id == m.id,
                Event.type.in_([EventType.NARRATION, EventType.NOTE_ONLY]),
            )
        )
        or 0
    )
    return out


@router.get("/projects/{project_id}/materials", response_model=list[MaterialOut])
def list_materials(project_id: int, db: Session = Depends(get_db)):
    return [_material_out(db, m) for m in sorted_materials(db, project_id)]


@router.post("/projects/{project_id}/materials", response_model=list[MaterialOut])
def upload_materials(
    project_id: int, files: list[UploadFile], db: Session = Depends(get_db)
):
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(404, "project not found")

    created: list[Material] = []
    for f in files:
        ext = Path(f.filename or "").suffix.lower()
        is_image = ext in _IMAGE_EXTS
        rel = f"{project_id}/{uuid.uuid4().hex}{ext}"
        dst = settings.media_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(f.file.read())

        m = Material(
            project_id=project_id,
            kind=MaterialKind.PHOTO if is_image else MaterialKind.OTHER,
            filename=f.filename or "",
            file_path=rel,
        )
        if is_image:
            taken, offset, reliable = extract_taken_time(dst)
            m.taken_at, m.tz_offset_minutes, m.time_reliable = taken, offset, reliable
            # 无 EXIF 时间的图（截图等）自动归入辅助材料候选（决策 12）
            m.auxiliary = not reliable
            thumb_rel = rel.rsplit(".", 1)[0] + ".jpg"
            try:
                make_thumbnail(dst, settings.thumb_dir / thumb_rel)
                m.thumb_path = thumb_rel
            except Exception:
                m.thumb_path = ""
        db.add(m)
        created.append(m)
    db.commit()
    return [_material_out(db, m) for m in created]


@router.post("/projects/{project_id}/texts", response_model=MaterialOut)
def add_text_material(project_id: int, body: dict, db: Session = Depends(get_db)):
    if db.get(Project, project_id) is None:
        raise HTTPException(404, "project not found")
    m = Material(
        project_id=project_id,
        kind=MaterialKind.TEXT,
        text_content=body.get("text", ""),
        note=body.get("note", ""),
        time_reliable=False,
    )
    db.add(m)
    db.commit()
    return _material_out(db, m)


@router.patch("/materials/{material_id}", response_model=MaterialOut)
def update_material(material_id: int, body: MaterialUpdate, db: Session = Depends(get_db)):
    m = db.get(Material, material_id)
    if m is None:
        raise HTTPException(404)
    data = body.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(m, k, v)
    # 手动改时间视为人工确认（决策 12：手动优先）
    if "taken_at" in data and data["taken_at"] is not None:
        m.time_reliable = True
    db.commit()
    return _material_out(db, m)


@router.delete("/materials/{material_id}")
def delete_material(material_id: int, db: Session = Depends(get_db)):
    m = db.get(Material, material_id)
    if m is None:
        raise HTTPException(404)
    for base, rel in (
        (settings.media_dir, m.file_path),
        (settings.thumb_dir, m.thumb_path),
        (settings.thumb_dir / "_cover", m.thumb_path),
    ):
        if rel:
            try:
                (base / rel).unlink(missing_ok=True)
            except OSError:
                pass
    db.delete(m)
    db.commit()
    return {"ok": True}


@router.get("/materials/{material_id}/file")
def get_file(material_id: int, size: str = "full", db: Session = Depends(get_db)):
    """鉴权出图（决策 13）：媒体不走静态目录，一律经此接口。"""
    m = db.get(Material, material_id)
    if m is None:
        raise HTTPException(404)
    if size == "thumb" and m.thumb_path:
        path = settings.thumb_dir / m.thumb_path
    elif size == "cover" and m.thumb_path and m.file_path:
        # 封面档（1024px）按需生成并缓存在 thumbs/_cover/ 下
        path = settings.thumb_dir / "_cover" / m.thumb_path
        src = settings.media_dir / m.file_path
        if not path.exists():
            if not src.exists():
                raise HTTPException(404, "file missing")
            make_cover(src, path)
    elif m.file_path:
        path = settings.media_dir / m.file_path
    else:
        raise HTTPException(404, "no file")
    if not path.exists():
        raise HTTPException(404, "file missing")
    return FileResponse(path)
