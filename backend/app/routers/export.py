"""导出：MVP 第 10/11 项——带照片的 Markdown 文档 + 项目数据导出。"""
from __future__ import annotations

import io
import json
import zipfile

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import DigestEntry, Event, EventType, Project
from ..services.context import sorted_materials

router = APIRouter(prefix="/api", tags=["export"])


def _project_markdown(db: Session, project: Project, image_prefix: str = "media/") -> str:
    lines: list[str] = [f"# {project.name}", ""]
    if project.time_range or project.location:
        lines.append(f"> {project.time_range} {project.location}".strip())
        lines.append("")
    if project.background:
        lines += [project.background, ""]

    for m in sorted_materials(db, project.id):
        if m.skipped:
            continue
        when = m.taken_at.strftime("%Y-%m-%d %H:%M") if m.taken_at else ""
        title = when + ("" if m.time_reliable else " (时间不确定)")
        lines.append(f"## {title or m.filename or f'材料 {m.id}'}")
        lines.append("")
        if m.file_path:
            lines += [f"![{m.filename}]({image_prefix}{m.file_path})", ""]
        if m.note:
            lines += [f"*{m.note}*", ""]
        if m.text_content:
            lines += [m.text_content, ""]
        narrations = list(
            db.scalars(
                select(Event)
                .where(
                    Event.material_id == m.id,
                    Event.type.in_([EventType.NARRATION, EventType.NOTE_ONLY]),
                )
                .order_by(Event.id)
            )
        )
        for n in narrations:
            lines += [n.content, ""]

    # 附录：纪要（区分状态，可追溯——决策 10）
    entries = list(
        db.scalars(
            select(DigestEntry)
            .where(DigestEntry.project_id == project.id, DigestEntry.status == "active")
            .order_by(DigestEntry.category, DigestEntry.id)
        )
    )
    if entries:
        lines += ["---", "", "## 附：项目纪要", ""]
        for d in entries:
            lines.append(f"- **[{d.category}]** {d.content}")
        lines.append("")
    return "\n".join(lines)


@router.get("/projects/{project_id}/export/markdown")
def export_markdown(project_id: int, db: Session = Depends(get_db)):
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(404)
    md = _project_markdown(db, project)
    return Response(
        md,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="project-{project_id}.md"'},
    )


@router.get("/projects/{project_id}/export/archive")
def export_archive(project_id: int, db: Session = Depends(get_db)):
    """原始档案版雏形：markdown + 全部原图 + 事件流 JSON，打成 zip。"""
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(404)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("README.md", _project_markdown(db, project))
        for m in sorted_materials(db, project_id):
            if m.file_path:
                src = settings.media_dir / m.file_path
                if src.exists():
                    zf.write(src, f"media/{m.file_path}")
        events = [
            {
                "id": e.id,
                "material_id": e.material_id,
                "type": e.type,
                "content": e.content,
                "payload": e.payload,
                "created_at": e.created_at.isoformat(),
            }
            for e in db.scalars(
                select(Event).where(Event.project_id == project_id).order_by(Event.id)
            )
        ]
        zf.writestr("events.json", json.dumps(events, ensure_ascii=False, indent=1))
    buf.seek(0)
    return Response(
        buf.read(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="project-{project_id}.zip"'},
    )
