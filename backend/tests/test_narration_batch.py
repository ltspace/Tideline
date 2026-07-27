from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.db import Base
from app.models import Event, EventType, Material, MaterialKind, Project
from app.routers import memory
from app.routers.memory import _batch_text, _narration_batch
from app.schemas import NarrationIn
from app.services.context import build_response_context


def _event(db: Session, project_id: int, material_id: int, kind: EventType, content: str) -> Event:
    event = Event(
        project_id=project_id,
        material_id=material_id,
        type=kind,
        content=content,
    )
    db.add(event)
    db.commit()
    return event


def test_pending_notes_form_one_response_batch_without_context_duplication() -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)

    with Session(engine, expire_on_commit=False) as db:
        project = Project(name="旅程")
        db.add(project)
        db.commit()
        material = Material(
            project_id=project.id,
            kind=MaterialKind.TEXT,
            filename="片段",
            text_content="",
        )
        db.add(material)
        db.commit()

        _event(db, project.id, material.id, EventType.NARRATION, "上一轮讲述")
        _event(db, project.id, material.id, EventType.AI_RESPONSE, "上一轮回应")
        first = _event(db, project.id, material.id, EventType.NOTE_ONLY, "第一段")
        second = _event(db, project.id, material.id, EventType.NOTE_ONLY, "第二段")
        final = _event(db, project.id, material.id, EventType.NARRATION, "最后一段")

        batch = _narration_batch(db, material.id, final)
        assert [event.id for event in batch] == [first.id, second.id, final.id]
        assert _batch_text(batch) == "第一段\n\n第二段\n\n最后一段"

        context = build_response_context(
            db,
            project,
            material,
            _batch_text(batch),
            before_event_id=batch[0].id,
        )
        assert context.latest_input == "第一段\n\n第二段\n\n最后一段"
        assert context.recent_dialogue == [
            ("user", "上一轮讲述"),
            ("assistant", "上一轮回应"),
        ]


def test_retry_rebuilds_the_original_batch_even_after_a_response() -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)

    with Session(engine, expire_on_commit=False) as db:
        project = Project(name="旅程")
        db.add(project)
        db.commit()
        material = Material(project_id=project.id, kind=MaterialKind.TEXT, filename="片段")
        db.add(material)
        db.commit()

        first = _event(db, project.id, material.id, EventType.NOTE_ONLY, "第一段")
        final = _event(db, project.id, material.id, EventType.NARRATION, "最后一段")
        _event(db, project.id, material.id, EventType.AI_RESPONSE, "已经生成的回应")
        _event(db, project.id, material.id, EventType.NOTE_ONLY, "下一轮的分段")

        retry_batch = _narration_batch(db, material.id, final)
        assert [event.id for event in retry_batch] == [first.id, final.id]
        assert _batch_text(retry_batch) == "第一段\n\n最后一段"


def test_note_only_persists_without_calling_digest_model(monkeypatch) -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    digest_calls: list[tuple[int, list[int]]] = []
    monkeypatch.setattr(
        memory,
        "update_digest_for_events",
        lambda project_id, event_ids: digest_calls.append((project_id, event_ids)),
    )

    with Session(engine, expire_on_commit=False) as db:
        project = Project(name="旅程")
        db.add(project)
        db.commit()
        material = Material(project_id=project.id, kind=MaterialKind.TEXT, filename="片段")
        db.add(material)
        db.commit()

        result = memory.narrate(
            material.id,
            NarrationIn(content="先停在这里", note_only=True),
            db,
        )

        assert result["responded"] is False
        assert digest_calls == []
        saved = db.get(Event, result["event_id"])
        assert saved is not None
        assert saved.type == EventType.NOTE_ONLY
        assert saved.content == "先停在这里"
