"""回应上下文组装（决策 6/11）：纪要 + 当前材料 + 邻近材料文本 + 最近对话。"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import DigestEntry, Event, EventType, Material, MaterialKind, Project
from .ai import ResponseContext


def _material_sort_key(m: Material):
    if m.manual_order is not None:
        return (0, m.manual_order)
    if m.taken_at is not None:
        return (1, m.taken_at.timestamp())
    return (2, m.id)


def sorted_materials(db: Session, project_id: int) -> list[Material]:
    ms = list(db.scalars(select(Material).where(Material.project_id == project_id)))
    return sorted(ms, key=_material_sort_key)


def _narrations_for(db: Session, material_id: int, limit: int = 3) -> list[str]:
    rows = db.scalars(
        select(Event)
        .where(
            Event.material_id == material_id,
            Event.type.in_([EventType.NARRATION, EventType.NOTE_ONLY]),
        )
        .order_by(Event.id.desc())
        .limit(limit)
    )
    return [r.content for r in rows][::-1]


def build_response_context(
    db: Session,
    project: Project,
    material: Material,
    latest_input: str,
    *,
    before_event_id: int | None = None,
) -> ResponseContext:
    digest_lines = [
        f"[{d.category}] {d.content}"
        for d in db.scalars(
            select(DigestEntry)
            .where(DigestEntry.project_id == project.id, DigestEntry.status == "active")
            .order_by(DigestEntry.id)
        )
    ]

    # 邻近材料：时间线上前后各 N 条，只带文字（讲述摘录/备注），不带图（决策 11）
    ordered = sorted_materials(db, project.id)
    idx = next((i for i, m in enumerate(ordered) if m.id == material.id), None)
    neighbor_texts: list[str] = []
    if idx is not None:
        lo = max(0, idx - settings.neighbor_window)
        hi = min(len(ordered), idx + settings.neighbor_window + 1)
        for m in ordered[lo:hi]:
            if m.id == material.id:
                continue
            snippets = _narrations_for(db, m.id, limit=1)
            desc = m.note or m.text_content[:80] or ""
            if material.kind == MaterialKind.NARRATIVE and not desc:
                # 纯文字节点不读取邻图，但仍需要知道自己位于哪些材料之间。
                desc = m.filename or f"材料 {m.id}"
            if snippets or desc:
                when = m.taken_at.strftime("%m-%d %H:%M") if m.taken_at else "?"
                text = snippets[0] if snippets else desc
                neighbor_texts.append(f"({when}) {text[:200]}")

    # 最近对话：当前材料上的讲述与回应
    recent_query = select(Event).where(
        Event.material_id == material.id,
        Event.type.in_(
            [EventType.NARRATION, EventType.NOTE_ONLY, EventType.AI_RESPONSE]
        ),
    )
    if before_event_id is not None:
        # 本轮批次会作为 latest_input 单独传入，不能再从最近对话重复注入。
        recent_query = recent_query.where(Event.id < before_event_id)
    recent = list(
        db.scalars(
            recent_query.order_by(Event.id.desc()).limit(settings.recent_events)
        )
    )[::-1]
    dialogue: list[tuple[str, str]] = [
        ("assistant" if e.type == EventType.AI_RESPONSE else "user", e.content) for e in recent
    ]

    photo = None
    if material.kind == MaterialKind.PHOTO and material.file_path:
        photo = settings.media_dir / material.file_path

    desc_parts = []
    if material.taken_at:
        desc_parts.append(f"拍摄/时间：{material.taken_at.isoformat()}"
                          + ("" if material.time_reliable else "（时间不可靠）"))
    if material.note:
        desc_parts.append(f"用户备注：{material.note}")
    if material.text_content:
        desc_parts.append(f"文字内容：{material.text_content}")
    if material.kind == MaterialKind.NARRATIVE:
        desc_parts.append(
            f"当前是一个不附带图片的纯文字叙事节点；用户选择的起点是：{material.filename or '自由讲述'}。"
        )

    return ResponseContext(
        project_name=project.name,
        project_background=project.background,
        digest_lines=digest_lines,
        current_photo=photo,
        current_material_desc="\n".join(desc_parts),
        neighbor_texts=neighbor_texts,
        recent_dialogue=dialogue,
        latest_input=latest_input,
    )
