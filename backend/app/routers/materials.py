import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Event, EventType, Material, MaterialKind, Project
from ..schemas import (
    MaterialMove,
    MaterialOut,
    MaterialUpdate,
    NarrativeNodeCreate,
    NarrativePromptUpdate,
    TextMaterialCreate,
)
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
    first_narration = db.scalar(
        select(Event.content)
        .where(
            Event.material_id == m.id,
            Event.type.in_([EventType.NARRATION, EventType.NOTE_ONLY]),
        )
        .order_by(Event.id)
        .limit(1)
    )
    out.preview = m.text_content.strip() or (first_narration or "")
    return out


def _place_material(
    db: Session,
    project_id: int,
    material: Material,
    position: str,
    anchor_material_id: int | None,
) -> None:
    """把材料放进项目的显式叙事顺序，并把顺序归一化。

    项目第一次出现人工插入/移动时，先保留当下的时间排序，再为全部材料
    写入等距顺序键。之后新导入的照片追加到末尾，不会穿过用户已经安排好的
    叙事结构。
    """
    ordered = [m for m in sorted_materials(db, project_id) if m.id != material.id]
    if position in {"before", "after"}:
        if anchor_material_id is None:
            raise HTTPException(422, "anchor material is required")
        anchor_index = next(
            (i for i, item in enumerate(ordered) if item.id == anchor_material_id),
            None,
        )
        if anchor_index is None:
            raise HTTPException(404, "anchor material not found in project")
        insertion_index = anchor_index + (1 if position == "after" else 0)
    elif position == "start":
        insertion_index = 0
    else:
        insertion_index = len(ordered)

    ordered.insert(insertion_index, material)
    for index, item in enumerate(ordered):
        item.manual_order = float((index + 1) * 1024)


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
    last_manual_order = db.scalar(
        select(func.max(Material.manual_order)).where(Material.project_id == project_id)
    )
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
        if last_manual_order is not None:
            # 用户已经人工编排过故事时，新材料明确追加，避免按 EXIF 穿插进已有结构。
            last_manual_order += 1024
            m.manual_order = last_manual_order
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
def add_text_material(
    project_id: int, body: TextMaterialCreate, db: Session = Depends(get_db)
):
    if db.get(Project, project_id) is None:
        raise HTTPException(404, "project not found")

    text = body.text.strip()
    if not text:
        raise HTTPException(422, "empty text")

    m = Material(
        project_id=project_id,
        kind=MaterialKind.TEXT,
        filename="文字叙事段",
        text_content=text,
        time_reliable=False,
    )
    db.add(m)
    db.flush()
    _place_material(
        db, project_id, m, body.position, body.anchor_material_id
    )
    db.commit()
    return _material_out(db, m)


_NARRATIVE_LABELS = {
    "background": "开头背景",
    "process": "中间过程",
    "feeling": "回看感受",
    "transition": "转折与过渡",
    "free": "自由讲述",
}


@router.post("/projects/{project_id}/narratives", response_model=MaterialOut)
def add_narrative_node(
    project_id: int, body: NarrativeNodeCreate, db: Session = Depends(get_db)
):
    if db.get(Project, project_id) is None:
        raise HTTPException(404, "project not found")
    node = Material(
        project_id=project_id,
        kind=MaterialKind.NARRATIVE,
        filename=_NARRATIVE_LABELS[body.prompt_kind],
        time_reliable=False,
    )
    db.add(node)
    db.flush()
    _place_material(
        db, project_id, node, body.position, body.anchor_material_id
    )
    db.commit()
    return _material_out(db, node)


@router.patch("/materials/{material_id}/narrative-prompt", response_model=MaterialOut)
def update_narrative_prompt(
    material_id: int,
    body: NarrativePromptUpdate,
    db: Session = Depends(get_db),
):
    node = db.get(Material, material_id)
    if node is None:
        raise HTTPException(404, "material not found")
    if node.kind not in {MaterialKind.NARRATIVE, MaterialKind.TEXT}:
        raise HTTPException(409, "material is not a narrative node")
    node.filename = _NARRATIVE_LABELS[body.prompt_kind]
    db.commit()
    return _material_out(db, node)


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


@router.post("/materials/{material_id}/move", response_model=MaterialOut)
def move_material(material_id: int, body: MaterialMove, db: Session = Depends(get_db)):
    material = db.get(Material, material_id)
    if material is None:
        raise HTTPException(404, "material not found")
    if body.anchor_material_id == material.id:
        raise HTTPException(422, "material cannot be its own anchor")
    _place_material(
        db,
        material.project_id,
        material,
        body.position,
        body.anchor_material_id,
    )
    db.commit()
    return _material_out(db, material)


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
