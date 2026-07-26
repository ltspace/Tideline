"""纪要维护：调用 B 的编排（决策 10/11）。

纪要是派生缓存：这里只做增量更新与撤回标记，全量重建 = 清空后按事件流重放。
后台任务失败只影响缓存新鲜度，不损原始数据。
"""
from __future__ import annotations

import json
import logging

from sqlalchemy import select

from ..db import SessionLocal
from ..models import DigestEntry, Event, Project
from .ai import get_provider

logger = logging.getLogger(__name__)


def _event_to_dict(e: Event) -> dict:
    return {"id": e.id, "type": e.type, "material_id": e.material_id, "content": e.content}


def _entry_to_dict(d: DigestEntry) -> dict:
    return {"id": d.id, "category": d.category, "content": d.content}


def update_digest_for_events(project_id: int, event_ids: list[int]) -> None:
    """FastAPI BackgroundTask 入口：对指定新事件跑一次纪要增量提取。"""
    db = SessionLocal()
    try:
        project = db.get(Project, project_id)
        if project is None:
            return
        new_events = list(
            db.scalars(select(Event).where(Event.id.in_(event_ids)).order_by(Event.id))
        )
        if not new_events:
            return
        existing = list(
            db.scalars(
                select(DigestEntry)
                .where(DigestEntry.project_id == project_id, DigestEntry.status == "active")
                .order_by(DigestEntry.id)
            )
        )
        delta = get_provider().extract_digest(
            project.name,
            [_event_to_dict(e) for e in new_events],
            [_entry_to_dict(d) for d in existing],
        )
        valid_ids = {e.id for e in new_events}
        for item in delta.new_entries:
            source_ids = [i for i in item.get("source_event_ids", []) if i in valid_ids]
            db.add(
                DigestEntry(
                    project_id=project_id,
                    category=item.get("category", "fact"),
                    content=item.get("content", ""),
                    source_event_ids_json=json.dumps(source_ids),
                )
            )
        existing_by_id = {d.id: d for d in existing}
        for rid in delta.retract_ids:
            if rid in existing_by_id:
                existing_by_id[rid].status = "retracted"
        db.commit()
    except Exception:
        logger.exception("digest update failed for project %s", project_id)
        db.rollback()
    finally:
        db.close()


def rebuild_digest(project_id: int, batch_size: int = 30) -> None:
    """全量重建：清空纪要，按事件流分批重放。体现"纪要可随时重建"的承诺。"""
    db = SessionLocal()
    try:
        db.query(DigestEntry).filter(DigestEntry.project_id == project_id).delete()
        db.commit()
        event_ids = list(
            db.scalars(
                select(Event.id).where(Event.project_id == project_id).order_by(Event.id)
            )
        )
    finally:
        db.close()
    for i in range(0, len(event_ids), batch_size):
        update_digest_for_events(project_id, event_ids[i : i + batch_size])
