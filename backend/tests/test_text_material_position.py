from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.db import Base
from app.models import Material, MaterialKind, Project
from app.routers.materials import (
    add_narrative_node,
    add_text_material,
    move_material,
    update_narrative_prompt,
)
from app.schemas import (
    MaterialMove,
    NarrativeNodeCreate,
    NarrativePromptUpdate,
    TextMaterialCreate,
)
from app.services.context import build_response_context, sorted_materials


def _photo(db: Session, project_id: int, name: str) -> Material:
    material = Material(project_id=project_id, kind=MaterialKind.PHOTO, filename=name)
    db.add(material)
    db.commit()
    return material


def test_text_segment_can_be_inserted_before_a_specific_material() -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)

    with Session(engine, expire_on_commit=False) as db:
        project = Project(name="旅程")
        db.add(project)
        db.commit()
        first = _photo(db, project.id, "第一张.jpg")
        second = _photo(db, project.id, "第二张.jpg")

        created = add_text_material(
            project.id,
            TextMaterialCreate(
                text="中间发生了一些没有拍下来的事",
                position="before",
                anchor_material_id=second.id,
            ),
            db,
        )

        assert [m.id for m in sorted_materials(db, project.id)] == [
            first.id,
            created.id,
            second.id,
        ]
        assert created.kind == MaterialKind.TEXT
        assert created.text_content == "中间发生了一些没有拍下来的事"


def test_text_segments_support_project_start_and_end() -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)

    with Session(engine, expire_on_commit=False) as db:
        project = Project(name="旅程")
        db.add(project)
        db.commit()
        photo = _photo(db, project.id, "照片.jpg")

        ending = add_text_material(
            project.id,
            TextMaterialCreate(text="后来回看时的感受", position="end"),
            db,
        )
        opening = add_text_material(
            project.id,
            TextMaterialCreate(text="事情开始前的背景", position="start"),
            db,
        )

        assert [m.id for m in sorted_materials(db, project.id)] == [
            opening.id,
            photo.id,
            ending.id,
        ]


def test_narrative_node_starts_empty_at_the_chosen_story_position() -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)

    with Session(engine, expire_on_commit=False) as db:
        project = Project(name="旅程")
        db.add(project)
        db.commit()
        first = _photo(db, project.id, "出发.jpg")
        second = _photo(db, project.id, "抵达.jpg")

        node = add_narrative_node(
            project.id,
            NarrativeNodeCreate(
                prompt_kind="process",
                position="before",
                anchor_material_id=second.id,
            ),
            db,
        )

        assert node.kind == MaterialKind.NARRATIVE
        assert node.filename == "中间过程"
        assert node.text_content == ""
        assert node.preview == ""
        assert [m.id for m in sorted_materials(db, project.id)] == [
            first.id,
            node.id,
            second.id,
        ]
        context = build_response_context(db, project, db.get(Material, node.id), "继续讲")
        assert context.current_photo is None
        assert any("出发.jpg" in text for text in context.neighbor_texts)
        assert any("抵达.jpg" in text for text in context.neighbor_texts)


def test_narrative_node_can_move_one_story_position() -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)

    with Session(engine, expire_on_commit=False) as db:
        project = Project(name="旅程")
        db.add(project)
        db.commit()
        first = _photo(db, project.id, "第一张.jpg")
        second = _photo(db, project.id, "第二张.jpg")
        node = add_narrative_node(
            project.id,
            NarrativeNodeCreate(prompt_kind="feeling", position="end"),
            db,
        )

        move_material(
            node.id,
            MaterialMove(position="before", anchor_material_id=second.id),
            db,
        )

        assert [m.id for m in sorted_materials(db, project.id)] == [
            first.id,
            node.id,
            second.id,
        ]


def test_narrative_prompt_can_change_after_creation() -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)

    with Session(engine, expire_on_commit=False) as db:
        project = Project(name="旅程")
        db.add(project)
        db.commit()
        node = add_narrative_node(
            project.id,
            NarrativeNodeCreate(prompt_kind="background"),
            db,
        )

        updated = update_narrative_prompt(
            node.id,
            NarrativePromptUpdate(prompt_kind="feeling"),
            db,
        )

        assert updated.filename == "回看感受"
