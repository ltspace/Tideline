"""回忆工作台核心接口：讲述入库（append-only）、AI 流式回应、确认/纠正反馈。"""
from __future__ import annotations

import json
import queue
import threading
import time

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import SessionLocal, get_db
from ..models import Event, EventType, Material, Project
from ..schemas import EventOut, FeedbackIn, NarrationIn
from ..services.ai import ResponseContext, get_provider
from ..services.context import build_response_context
from ..services.digest import rebuild_digest, update_digest_for_events

router = APIRouter(prefix="/api", tags=["memory"])


def _ai_response_sse(
    project_id: int,
    mat_id: int,
    narration_event_ids: list[int],
    ctx: ResponseContext,
) -> StreamingResponse:
    """流式回应的公共实现：心跳保活 + 上游停滞超时 + 断连也保存已生成部分。

    上游（bridge/CLI/API）在守护线程里跑，主生成器每 sse_heartbeat_seconds
    发一行 SSE 注释（": ping"）让前端知道链路还活着；上游超过
    ai_stall_timeout_seconds 无输出则主动报错收尾，而不是让按钮永远灰着。
    """
    provider = get_provider()
    chunks: list[str] = []
    saved = False

    def persist():
        """落库 + 触发纪要更新。客户端断连也必须执行（保存完整对话是硬要求）。"""
        nonlocal saved
        if saved or not chunks:
            return
        saved = True
        db2 = SessionLocal()
        try:
            resp_ev = Event(
                project_id=project_id,
                material_id=mat_id,
                type=EventType.AI_RESPONSE,
                content="".join(chunks),
                payload_json=json.dumps(
                    {
                        # 保留单数键兼容既有数据读取；复数键记录本轮实际消费的完整分段。
                        "narration_event_id": narration_event_ids[-1],
                        "narration_event_ids": narration_event_ids,
                    }
                ),
            )
            db2.add(resp_ev)
            db2.commit()
            event_ids = [*narration_event_ids, resp_ev.id]
        finally:
            db2.close()
        # 纪要更新（调用 B）是一次 LLM 调用，放守护线程避免拖住连接关闭
        threading.Thread(
            target=update_digest_for_events, args=(project_id, event_ids), daemon=True
        ).start()

    _EOF = object()

    def produce(q: queue.Queue):
        try:
            for delta in provider.stream_response(ctx):
                q.put(delta)
            q.put(_EOF)
        except Exception as exc:  # noqa: BLE001 —— 原样透传给前端展示
            q.put(exc)

    def stream():
        q: queue.Queue = queue.Queue(maxsize=256)
        threading.Thread(target=produce, args=(q,), daemon=True).start()
        last_progress = time.monotonic()
        try:
            while True:
                try:
                    item = q.get(timeout=settings.sse_heartbeat_seconds)
                except queue.Empty:
                    if time.monotonic() - last_progress > settings.ai_stall_timeout_seconds:
                        persist()
                        yield f"data: {json.dumps({'error': 'AI 长时间无输出，本次回应已中止'}, ensure_ascii=False)}\n\n"
                        return
                    yield ": ping\n\n"
                    continue
                if item is _EOF:
                    persist()
                    yield f"data: {json.dumps({'done': True}, ensure_ascii=False)}\n\n"
                    return
                if isinstance(item, Exception):
                    persist()
                    yield f"data: {json.dumps({'error': str(item)}, ensure_ascii=False)}\n\n"
                    return
                last_progress = time.monotonic()
                chunks.append(item)
                yield f"data: {json.dumps({'delta': item}, ensure_ascii=False)}\n\n"
        except GeneratorExit:
            # 客户端中途断开（手机锁屏/断网/前端超时放弃）：保住已生成的部分
            persist()
            raise

    return StreamingResponse(stream(), media_type="text/event-stream")


def _narration_batch(db: Session, material_id: int, final_event: Event) -> list[Event]:
    """重建一次回应的用户输入批次。

    “先记下”是同一轮讲述里的分段气口：取上一次回应之后、最终发送事件之前
    的全部 note_only，再接上最终发送的 narration。用事件边界而不是条数限制，
    因而长讲述不会丢掉较早分段；重试时也能重建出完全相同的批次。
    """
    previous_response_id = db.scalar(
        select(Event.id)
        .where(
            Event.material_id == material_id,
            Event.type == EventType.AI_RESPONSE,
            Event.id < final_event.id,
        )
        .order_by(Event.id.desc())
        .limit(1)
    )
    pending = list(
        db.scalars(
            select(Event)
            .where(
                Event.material_id == material_id,
                Event.type == EventType.NOTE_ONLY,
                Event.id > (previous_response_id or 0),
                Event.id < final_event.id,
            )
            .order_by(Event.id)
        )
    )
    return [*pending, final_event]


def _batch_text(events: list[Event]) -> str:
    """保留分段边界，作为一条完整的本轮用户消息交给模型。"""
    return "\n\n".join(event.content for event in events)


@router.get("/materials/{material_id}/events", response_model=list[EventOut])
def material_events(material_id: int, db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Event).where(Event.material_id == material_id).order_by(Event.id)
    )
    return list(rows)


@router.post("/materials/{material_id}/narrate")
def narrate(
    material_id: int,
    body: NarrationIn,
    db: Session = Depends(get_db),
):
    """讲述入库。

    note_only=true 时只保存一个待回应分段，不调用任何模型；最终发送时，把上次
    回应后的全部待回应分段与当前内容合成一轮，流式回应，随后统一更新纪要。
    """
    material = db.get(Material, material_id)
    if material is None:
        raise HTTPException(404, "material not found")
    project = db.get(Project, material.project_id)

    if not body.content.strip():
        raise HTTPException(422, "empty content")

    ev = Event(
        project_id=project.id,
        material_id=material.id,
        type=EventType.NOTE_ONLY if body.note_only else EventType.NARRATION,
        content=body.content.strip(),
    )
    db.add(ev)
    db.commit()

    if body.note_only:
        return {"ok": True, "event_id": ev.id, "responded": False}

    batch = _narration_batch(db, material.id, ev)
    ctx = build_response_context(
        db,
        project,
        material,
        _batch_text(batch),
        before_event_id=batch[0].id,
    )
    return _ai_response_sse(project.id, material.id, [event.id for event in batch], ctx)


@router.post("/materials/{material_id}/respond")
def respond_again(material_id: int, db: Session = Depends(get_db)):
    """对最近一次讲述重新生成回应（前端超时/出错后的“重试”入口）。

    讲述事件在 narrate 里流式开始前就已落库，重试若再走 narrate 会造成
    重复讲述事件（污染 append-only 事实源，决策 10），故单独开口子。
    """
    material = db.get(Material, material_id)
    if material is None:
        raise HTTPException(404, "material not found")
    project = db.get(Project, material.project_id)
    last = db.scalar(
        select(Event)
        .where(Event.material_id == material_id, Event.type == EventType.NARRATION)
        .order_by(Event.id.desc())
        .limit(1)
    )
    if last is None:
        raise HTTPException(409, "no narration to respond to")
    batch = _narration_batch(db, material.id, last)
    ctx = build_response_context(
        db,
        project,
        material,
        _batch_text(batch),
        before_event_id=batch[0].id,
    )
    return _ai_response_sse(project.id, material.id, [event.id for event in batch], ctx)


@router.post("/projects/{project_id}/feedback")
def feedback(
    project_id: int,
    body: FeedbackIn,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """用户对 AI 理解/纪要条目的确认或纠正——本身就是重要的记忆材料。"""
    if db.get(Project, project_id) is None:
        raise HTTPException(404)
    ev = Event(
        project_id=project_id,
        type=EventType.USER_CONFIRM if body.confirm else EventType.USER_CORRECTION,
        content=body.comment,
        payload_json=json.dumps({"digest_entry_id": body.digest_entry_id}),
    )
    db.add(ev)
    db.commit()
    background.add_task(update_digest_for_events, project_id, [ev.id])
    return {"ok": True, "event_id": ev.id}


@router.post("/projects/{project_id}/digest/rebuild")
def digest_rebuild(project_id: int, background: BackgroundTasks, db: Session = Depends(get_db)):
    """全量重建纪要：兑现“纪要是可重建的派生缓存”（决策 10）。"""
    if db.get(Project, project_id) is None:
        raise HTTPException(404)
    background.add_task(rebuild_digest, project_id)
    return {"ok": True, "rebuilding": True}
