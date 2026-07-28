"""数据模型。

核心一致性模型（决策 10）：
- Event 是 append-only 的唯一事实源，只插入、永不更新或删除；
- DigestEntry（纪要）是可从事件流重放重建的派生缓存，每条带来源事件 ID。
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from enum import StrEnum

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class MaterialKind(StrEnum):
    PHOTO = "photo"
    TEXT = "text"
    NARRATIVE = "narrative"  # 不依赖附件、直接与 AI 讲述的时间线节点
    AUDIO = "audio"  # 录音管线后置（决策 7），字段先留
    OTHER = "other"


class EventType(StrEnum):
    NARRATION = "narration"          # 用户讲述
    NOTE_ONLY = "note_only"          # “先记下”：本轮待回应分段，只入库不调用模型
    AI_RESPONSE = "ai_response"      # AI 回应全文
    USER_CONFIRM = "user_confirm"    # 用户确认某条 AI 理解
    USER_CORRECTION = "user_correction"  # 用户纠正某条 AI 理解
    SYSTEM = "system"


class DigestCategory(StrEnum):
    TIMELINE = "timeline"        # 时间线条目
    PERSON = "person"            # 人物
    FACT = "fact"                # 已确认事实
    OPEN_QUESTION = "open_question"  # 待确认 / 不确定项
    EMOTION = "emotion"          # 情绪线索
    THEME = "theme"              # 反复出现的主题


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    time_range: Mapped[str] = mapped_column(String(200), default="")
    location: Mapped[str] = mapped_column(String(200), default="")
    kind: Mapped[str] = mapped_column(String(50), default="")  # 旅行/谈话/阶段…
    background: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    materials: Mapped[list[Material]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )


class Material(Base):
    __tablename__ = "materials"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(20), default=MaterialKind.PHOTO)
    filename: Mapped[str] = mapped_column(String(500), default="")
    file_path: Mapped[str] = mapped_column(String(1000), default="")   # 相对 media_dir
    thumb_path: Mapped[str] = mapped_column(String(1000), default="")  # 相对 thumb_dir

    # 时间线（决策 12）：存拍摄地本地时间（无时区 naive），偏移另存，不强转 UTC
    taken_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=False), nullable=True)
    tz_offset_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    time_reliable: Mapped[bool] = mapped_column(Boolean, default=False)
    # 手动拖动排序：浮点排序键，非空时优先于 taken_at
    manual_order: Mapped[float | None] = mapped_column(Float, nullable=True)

    important: Mapped[bool] = mapped_column(Boolean, default=False)
    auxiliary: Mapped[bool] = mapped_column(Boolean, default=False)  # 截图等辅助材料
    skipped: Mapped[bool] = mapped_column(Boolean, default=False)
    note: Mapped[str] = mapped_column(Text, default="")
    text_content: Mapped[str] = mapped_column(Text, default="")  # kind=text 时的正文
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    project: Mapped[Project] = relationship(back_populates="materials")


class Event(Base):
    """append-only 事件流：唯一事实源。禁止 UPDATE/DELETE。"""

    __tablename__ = "events"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    material_id: Mapped[int | None] = mapped_column(
        ForeignKey("materials.id", ondelete="SET NULL"), nullable=True
    )
    type: Mapped[str] = mapped_column(String(30))
    content: Mapped[str] = mapped_column(Text, default="")
    # 附加信息：如 user_correction 指向的 digest_entry_id、ai_response 的模型名等
    payload_json: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    @property
    def payload(self) -> dict:
        return json.loads(self.payload_json or "{}")


class AppSetting(Base):
    """运行期可热改的少量应用设置（如桥接引擎选择），区别于环境变量类静态配置。"""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class DigestEntry(Base):
    """项目纪要：派生缓存，可随时从事件流重建（决策 6/10）。"""

    __tablename__ = "digest_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    category: Mapped[str] = mapped_column(String(30))
    content: Mapped[str] = mapped_column(Text)
    # provenance：来源事件 ID 列表（JSON 数组）
    source_event_ids_json: Mapped[str] = mapped_column(Text, default="[]")
    # active | retracted（被用户纠正后标记撤回，不物理删除）
    status: Mapped[str] = mapped_column(String(20), default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    @property
    def source_event_ids(self) -> list[int]:
        return json.loads(self.source_event_ids_json or "[]")
