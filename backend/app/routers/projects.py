from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import DigestEntry, Event, EventType, Material, MaterialKind, Project
from ..schemas import DigestEntryOut, ProjectCreate, ProjectOut, ProjectUpdate

router = APIRouter(prefix="/api/projects", tags=["projects"])


def _with_counts(db: Session, p: Project) -> ProjectOut:
    material_count = db.scalar(
        select(func.count(Material.id)).where(Material.project_id == p.id)
    )
    narrated_count = db.scalar(
        select(func.count(func.distinct(Event.material_id))).where(
            Event.project_id == p.id, Event.type == EventType.NARRATION
        )
    )
    out = ProjectOut.model_validate(p)
    out.material_count = material_count or 0
    out.narrated_count = narrated_count or 0
    # 封面口味：先用加星的照片（用户手动标的"我在乎"），没有再退回时间线第一张
    out.cover_material_id = db.scalar(
        select(Material.id)
        .where(Material.project_id == p.id, Material.kind == MaterialKind.PHOTO)
        .order_by(
            Material.important.desc(),
            Material.taken_at.asc().nulls_last(),
            Material.id.asc(),
        )
        .limit(1)
    )
    out.last_narrated_at = db.scalar(
        select(func.max(Event.created_at)).where(
            Event.project_id == p.id, Event.type == EventType.NARRATION
        )
    )
    return out


@router.get("", response_model=list[ProjectOut])
def list_projects(db: Session = Depends(get_db)):
    projects = db.scalars(select(Project).order_by(Project.updated_at.desc()))
    return [_with_counts(db, p) for p in projects]


@router.post("", response_model=ProjectOut)
def create_project(body: ProjectCreate, db: Session = Depends(get_db)):
    p = Project(**body.model_dump())
    db.add(p)
    db.commit()
    return _with_counts(db, p)


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(project_id: int, db: Session = Depends(get_db)):
    p = db.get(Project, project_id)
    if p is None:
        raise HTTPException(404)
    return _with_counts(db, p)


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(project_id: int, body: ProjectUpdate, db: Session = Depends(get_db)):
    p = db.get(Project, project_id)
    if p is None:
        raise HTTPException(404)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(p, k, v)
    db.commit()
    return _with_counts(db, p)


@router.delete("/{project_id}")
def delete_project(project_id: int, db: Session = Depends(get_db)):
    p = db.get(Project, project_id)
    if p is None:
        raise HTTPException(404)
    # 数据库行走级联（materials ORM 级联；events/digest 靠 FK ON DELETE，
    # PRAGMA foreign_keys 已开）；磁盘媒体文件不在级联范围，这里清
    for m in db.scalars(select(Material).where(Material.project_id == project_id)):
        for base, rel in ((settings.media_dir, m.file_path), (settings.thumb_dir, m.thumb_path)):
            if rel:
                try:
                    (base / rel).unlink(missing_ok=True)
                except OSError:
                    pass
    for base in (settings.media_dir, settings.thumb_dir):
        try:
            (base / str(project_id)).rmdir()  # 空目录才删得掉，非空就留着
        except OSError:
            pass
    db.delete(p)
    db.commit()
    return {"ok": True}


@router.get("/{project_id}/digest", response_model=list[DigestEntryOut])
def get_digest(project_id: int, db: Session = Depends(get_db)):
    entries = db.scalars(
        select(DigestEntry)
        .where(DigestEntry.project_id == project_id, DigestEntry.status == "active")
        .order_by(DigestEntry.id)
    )
    return [
        DigestEntryOut(
            id=d.id,
            project_id=d.project_id,
            category=d.category,
            content=d.content,
            status=d.status,
            source_event_ids=d.source_event_ids,
            updated_at=d.updated_at,
        )
        for d in entries
    ]
