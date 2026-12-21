from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class ProjectCreate(BaseModel):
    name: str
    time_range: str = ""
    location: str = ""
    kind: str = ""
    background: str = ""


class ProjectUpdate(BaseModel):
    name: str | None = None
    time_range: str | None = None
    location: str | None = None
    kind: str | None = None
    background: str | None = None


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    time_range: str
    location: str
    kind: str
    background: str
    created_at: datetime
    updated_at: datetime
    material_count: int = 0
    narrated_count: int = 0
    cover_material_id: int | None = None  # 首页封面：加星照片优先，否则时间线第一张
    last_narrated_at: datetime | None = None  # 最近一次讲述时间（首页题记用）


class MaterialOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    kind: str
    filename: str
    taken_at: datetime | None
    tz_offset_minutes: int | None
    time_reliable: bool
    manual_order: float | None
    important: bool
    auxiliary: bool
    skipped: bool
    note: str
    text_content: str
    created_at: datetime
    narration_count: int = 0
    preview: str = ""


class MaterialUpdate(BaseModel):
    taken_at: datetime | None = None
    manual_order: float | None = None
    important: bool | None = None
    auxiliary: bool | None = None
    skipped: bool | None = None
    note: str | None = None


class TextMaterialCreate(BaseModel):
    """可插入时间线任意位置的纯文字叙事段。"""

    text: str
    position: Literal["start", "end", "before", "after"] = "end"
    anchor_material_id: int | None = None


class NarrativeNodeCreate(BaseModel):
    """在时间线指定位置开启一个不依赖图片的讲述节点。"""

    prompt_kind: Literal["background", "process", "feeling", "transition", "free"] = "free"
    position: Literal["start", "end", "before", "after"] = "end"
    anchor_material_id: int | None = None


class NarrativePromptUpdate(BaseModel):
    prompt_kind: Literal["background", "process", "feeling", "transition", "free"]


class MaterialMove(BaseModel):
    position: Literal["start", "end", "before", "after"]
    anchor_material_id: int | None = None


class NarrationIn(BaseModel):
    content: str
    # true = “先记下”，作为本轮待回应分段只入库，不调用任何模型
    note_only: bool = False


class FeedbackIn(BaseModel):
    """用户对某条纪要/AI 理解的确认或纠正。"""

    digest_entry_id: int | None = None
    confirm: bool
    comment: str = ""


class EventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    material_id: int | None
    type: str
    content: str
    created_at: datetime


class DigestEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    category: str
    content: str
    status: str
    source_event_ids: list[int] = []
    updated_at: datetime


class LoginIn(BaseModel):
    password: str


class ModelsIn(BaseModel):
    """AGY 模型热切换（空串 = 跟随服务端默认配置）。"""

    response_model: str = ""
    digest_model: str = ""
