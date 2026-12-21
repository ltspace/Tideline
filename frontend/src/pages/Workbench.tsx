import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, narrateStream, respondStream } from '../api'
import { notifyProjectsChanged } from '../events'
import { confirmDialog } from '../components/Dialog'
import { ChevronLeft, ChevronRight, Star } from '../components/icons'
import MoreMenu from '../components/MoreMenu'
import { prefersReducedMotion, usePresence } from '../hooks/usePresence'
import { isNarrative, narrativeCue, narrativeTitle, NARRATIVE_PROMPTS } from '../narrative'
import type { NarrativePromptKind } from '../narrative'
import type { Material, MemoryEvent } from '../types'

/** 横向胶片条自行控制可见边界图片加载，避免一次解码数十张缩略图挤掉主图合成层。 */
function FilmstripImage({ materialId }: { materialId: number }) {
  const ref = useRef<HTMLImageElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const image = ref.current
    const root = image?.closest('.filmstrip')
    if (!image || !root || !('IntersectionObserver' in window)) {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { root, rootMargin: '0px 108px' },
    )
    observer.observe(image)
    return () => observer.disconnect()
  }, [])

  return (
    <img
      ref={ref}
      src={visible ? `/api/materials/${materialId}/file?size=thumb` : undefined}
      alt=""
      decoding="async"
    />
  )
}

export default function Workbench() {
  const { projectId, materialId } = useParams()
  const nav = useNavigate()
  const [materials, setMaterials] = useState<Material[]>([])
  const [events, setEvents] = useState<MemoryEvent[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState('')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [shownError, setShownError] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<number | null>(null)
  const [editingNote, setEditingNote] = useState(false)
  const [changingDirection, setChangingDirection] = useState(false)
  const [stageDir, setStageDir] = useState<'prev' | 'next' | 'none'>('none')
  const dialogueRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const quietEventIdsRef = useRef<Set<number>>(new Set())

  useEffect(() => {
    const viewport = window.visualViewport
    const el = inputRef.current
    if (!viewport) return

    function syncKeyboardInset() {
      const focused = document.activeElement === el
      const inset = focused
        ? Math.max(0, window.innerHeight - viewport!.height - viewport!.offsetTop)
        : 0
      document.documentElement.style.setProperty('--keyboard-inset', `${inset}px`)
    }

    syncKeyboardInset()
    viewport.addEventListener('resize', syncKeyboardInset)
    viewport.addEventListener('scroll', syncKeyboardInset)
    el?.addEventListener('focus', syncKeyboardInset)
    el?.addEventListener('blur', syncKeyboardInset)
    return () => {
      viewport.removeEventListener('resize', syncKeyboardInset)
      viewport.removeEventListener('scroll', syncKeyboardInset)
      el?.removeEventListener('focus', syncKeyboardInset)
      el?.removeEventListener('blur', syncKeyboardInset)
      document.documentElement.style.removeProperty('--keyboard-inset')
    }
  }, [])

  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [input])

  const mid = Number(materialId)
  const material = materials.find((m) => m.id === mid)
  const narrativeMode = isNarrative(material)
  const idx = useMemo(() => materials.findIndex((m) => m.id === mid), [materials, mid])
  const prev = idx > 0 ? materials[idx - 1] : null
  const next = idx >= 0 && idx < materials.length - 1 ? materials[idx + 1] : null

  const noteVisible = editingNote || (!narrativeMode && !!material?.note)
  const notePresence = usePresence(noteVisible, 160)
  const directionPresence = usePresence(changingDirection, 160)
  const errorPresence = usePresence(!!sendError, 160)

  const lastResponseId = events.reduce(
    (latest, event) => (event.type === 'ai_response' ? Math.max(latest, event.id) : latest),
    0,
  )
  const pendingNoteCount = events.filter(
    (event) => event.type === 'note_only' && event.id > lastResponseId,
  ).length
  const shownPendingCountRef = useRef(0)
  if (pendingNoteCount > 0) {
    shownPendingCountRef.current = pendingNoteCount
  }
  const pendingPresence = usePresence(pendingNoteCount > 0, 150)

  const loadMaterials = useCallback(() => {
    api.get<Material[]>(`/api/projects/${projectId}/materials`).then(setMaterials).catch(() => {})
  }, [projectId])

  useEffect(() => {
    loadMaterials()
  }, [loadMaterials])

  const loadEvents = useCallback(async (): Promise<MemoryEvent[]> => {
    try {
      const data = await api.get<MemoryEvent[]>(`/api/materials/${mid}/events`)
      setEvents(data)
      return data
    } catch {
      return []
    }
  }, [mid])

  useEffect(() => {
    quietEventIdsRef.current.clear()
    loadEvents()
    setStreaming('')
    setInput('')
    setSendError(null)
    setEditingNote(false)
    setChangingDirection(false)
    setRemoving(false)
  }, [loadEvents])

  useEffect(() => {
    dialogueRef.current?.scrollTo({
      top: dialogueRef.current.scrollHeight,
      behavior: streaming ? 'auto' : 'smooth',
    })
  }, [events, streaming, sendError, busy])

  useEffect(() => {
    if (narrativeMode && events.length === 0) inputRef.current?.focus()
  }, [narrativeMode, events.length])

  const goMaterial = useCallback(
    (target: Material, dir: 'prev' | 'next') => {
      setStageDir(dir)
      nav(`/projects/${projectId}/materials/${target.id}`)
    },
    [nav, projectId],
  )

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement
      if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || e.metaKey || e.ctrlKey || e.altKey)
        return
      if (e.key === 'ArrowLeft' && prev) goMaterial(prev, 'prev')
      if (e.key === 'ArrowRight' && next) goMaterial(next, 'next')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prev, next, goMaterial])

  async function finalizeStream(errorMsg?: string) {
    const latest = await loadEvents()
    const tail = latest.slice(-3)
    for (const ev of tail) {
      quietEventIdsRef.current.add(ev.id)
    }
    setStreaming('')
    if (errorMsg) {
      setShownError(errorMsg)
      setSendError(errorMsg)
    } else {
      loadMaterials()
      notifyProjectsChanged()
    }
  }

  const streamHandlers = {
    onDelta: (delta: string) => setStreaming((s) => s + delta),
    onDone: () => {
      void finalizeStream()
    },
    onError: (msg: string) => {
      void finalizeStream(msg)
    },
  }

  async function send(noteOnly: boolean) {
    const content = input.trim()
    if (!content || busy) return
    setBusy(true)
    setSendError(null)
    setInput('')
    try {
      if (noteOnly) {
        await api.post(`/api/materials/${mid}/narrate`, { content, note_only: true })
        await loadEvents()
        loadMaterials()
        notifyProjectsChanged()
        return
      }
      setEvents((es) => [
        ...es,
        {
          id: -1,
          project_id: Number(projectId),
          material_id: mid,
          type: 'narration',
          content,
          created_at: '',
        },
      ])
      setStreaming('')
      await narrateStream(mid, content, streamHandlers)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setShownError(msg)
      setSendError(msg)
      setInput(content)
    } finally {
      setBusy(false)
    }
  }

  async function retryRespond() {
    if (busy) return
    setBusy(true)
    setSendError(null)
    setStreaming('')
    try {
      await respondStream(mid, streamHandlers)
    } finally {
      setBusy(false)
    }
  }

  async function toggleSkip() {
    if (!material) return
    await api.patch(`/api/materials/${mid}`, { skipped: !material.skipped })
    setMaterials((ms) => ms.map((m) => (m.id === mid ? { ...m, skipped: !m.skipped } : m)))
  }

  async function toggleImportant() {
    if (!material) return
    await api.patch(`/api/materials/${mid}`, { important: !material.important })
    setMaterials((ms) => ms.map((m) => (m.id === mid ? { ...m, important: !m.important } : m)))
  }

  async function saveNote(note: string) {
    setEditingNote(false)
    if (!material || note === material.note) return
    await api.patch(`/api/materials/${mid}`, { note })
    setMaterials((ms) => ms.map((m) => (m.id === mid ? { ...m, note } : m)))
  }

  async function changeDirection(promptKind: NarrativePromptKind) {
    const updated = await api.patch<Material>(`/api/materials/${mid}/narrative-prompt`, {
      prompt_kind: promptKind,
    })
    setMaterials((items) => items.map((item) => (item.id === mid ? updated : item)))
    setChangingDirection(false)
  }

  async function removeMaterial() {
    if (!material || removing) return
    const n = events.filter((e) => e.type !== 'ai_response').length
    const ok = await confirmDialog({
      title: narrativeMode ? '删除这段纯文字讲述？' : '删除这份材料？',
      body: n > 0 ? `它有 ${n} 条讲述记录，会一并删除，无法恢复。` : '删除后无法恢复。',
      confirmLabel: '删除',
      danger: true,
    })
    if (!ok) return
    setRemoving(true)
    const wait = prefersReducedMotion() ? 60 : 170
    await new Promise((r) => window.setTimeout(r, wait))
    await api.del(`/api/materials/${mid}`)
    notifyProjectsChanged()
    const go = next ?? prev
    if (go) nav(`/projects/${projectId}/materials/${go.id}`, { replace: true })
    else nav(`/projects/${projectId}`, { replace: true })
    setMaterials((ms) => ms.filter((m) => m.id !== mid))
  }

  async function copyResponse(e: MemoryEvent) {
    try {
      await navigator.clipboard.writeText(e.content)
      setCopiedId(e.id)
      window.setTimeout(() => setCopiedId((c) => (c === e.id ? null : c)), 1500)
    } catch {
      /* 剪贴板不可用时静默 */
    }
  }

  const hasNarration = events.some((e) => e.type === 'narration')
  const showLiveAi = busy || !!streaming
  const narrationTurnCount = events.filter(
    (e) => e.type === 'narration' || e.type === 'note_only',
  ).length

  const materialHeading = material
    ? narrativeMode
      ? narrativeTitle(material)
      : material.note || material.filename
    : '回忆工作台'

  const typeLabel: Record<string, string> = {
    narration: '讲述',
    note_only: '先记下',
    ai_response: '潮痕回应',
    user_confirm: '确认',
    user_correction: '纠正',
  }

  return (
    <div className="page-in screen-stack">
      <header className="workbench-bar">
        <div className="workbench-bar-left">
          <nav aria-label="面包屑" className="crumb-nav">
            <Link to={`/projects/${projectId}`} className="back-link">
              <ChevronLeft />
              <span>返回卷宗</span>
            </Link>
          </nav>
          <h1 className="workbench-title" title={materialHeading}>
            {materialHeading}
          </h1>
        </div>

        <div className="workbench-bar-actions">
          <span className="muted-text tabular">
            {idx >= 0 ? `${idx + 1} / ${materials.length}` : ''}
          </span>
          <button
            type="button"
            className="icon"
            title="上一张"
            aria-label="上一张"
            disabled={!prev}
            onClick={() => prev && goMaterial(prev, 'prev')}
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            className="icon"
            title="下一张"
            aria-label="下一张"
            disabled={!next}
            onClick={() => next && goMaterial(next, 'next')}
          >
            <ChevronRight />
          </button>
          <button
            type="button"
            className={`icon star${material?.important ? ' active' : ''}`}
            title={material?.important ? '取消重要标记' : '标记为重要'}
            aria-label={material?.important ? '取消重要标记' : '标记为重要'}
            onClick={toggleImportant}
          >
            <Star filled={!!material?.important} />
          </button>
          <MoreMenu title="这份材料的更多操作">
            <button type="button" onClick={toggleSkip}>
              {material?.skipped ? '取消跳过' : narrativeMode ? '跳过这段' : '跳过这张'}
            </button>
            {hasNarration && (
              <button
                type="button"
                disabled={busy || !!streaming}
                title="对最近一次讲述重新生成回应"
                onClick={retryRespond}
              >
                重新回应
              </button>
            )}
            {narrativeMode && (
              <button type="button" onClick={() => setChangingDirection(true)}>
                更改讲述方向…
              </button>
            )}
            <div className="sep" />
            <button type="button" onClick={() => nav('/console')}>
              服务状态
            </button>
            <div className="sep" />
            <button
              type="button"
              className="danger"
              title="删除这份材料及其讲述"
              onClick={removeMaterial}
            >
              {narrativeMode ? '删除叙事节点…' : '删除材料…'}
            </button>
          </MoreMenu>
        </div>
      </header>

      <div className={`workbench${removing ? ' is-exiting' : ''}`}>
        <div className="stage-column">
          <div className="photo-stage">
            <div key={mid} className="stage-swap" data-dir={stageDir}>
              {material?.kind === 'photo' ? (
                <img
                  src={`/api/materials/${mid}/file?size=cover`}
                  alt={material.filename}
                  fetchPriority="high"
                />
              ) : narrativeMode ? (
                <div className="serif text-narrative-stage">
                  <div className="narrative-kind-row">
                    <span className="pill pill-accent">纯文字讲述</span>
                    <button
                      type="button"
                      className="quiet small-btn"
                      onClick={() => setChangingDirection((value) => !value)}
                    >
                      {material?.filename} · 更改方向
                    </button>
                  </div>
                  {directionPresence.mounted && (
                    <div className="collapse-shell" data-phase={directionPresence.phase}>
                      <div className="collapse-inner">
                        <div className="narrative-direction-editor">
                          <span>选择新的讲述方向</span>
                          <div className="direction-options">
                            {NARRATIVE_PROMPTS.map((prompt) => (
                              <button
                                key={prompt.kind}
                                type="button"
                                className={material?.filename === prompt.label ? 'active' : ''}
                                onClick={() => changeDirection(prompt.kind)}
                              >
                                {prompt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                  <h2 className="narrative-stage-heading">
                    {material?.note || material?.filename || '一段讲述'}
                  </h2>
                  {material?.text_content ? (
                    <p>{material.text_content}</p>
                  ) : events.length === 0 ? (
                    <p className="narrative-cue">{narrativeCue(material?.filename)}</p>
                  ) : (
                    <p className="narrative-cue">这段讲述可以随时继续，不必一次说完。</p>
                  )}
                </div>
              ) : (
                <div className="serif text-narrative-stage">{material?.filename}</div>
              )}
            </div>
          </div>

          <div className="stage-meta-bar">
            {narrativeMode ? (
              <span className="muted-text tabular">
                不依赖图片 · 位于时间轴第 {idx + 1} 位
              </span>
            ) : (
              <span className="muted-text tabular">
                {material?.taken_at?.replace('T', ' ').slice(0, 16) || material?.filename || ''}
                {material && !material.time_reliable && ' · 时间待核实'}
              </span>
            )}
            {!editingNote && (narrativeMode || !material?.note) && (
              <button
                type="button"
                className="quiet small-btn"
                onClick={() => setEditingNote(true)}
              >
                {narrativeMode ? '修改标题' : '＋ 添加备注'}
              </button>
            )}
          </div>

          {notePresence.mounted && (
            <div className="collapse-shell" data-phase={notePresence.phase}>
              <div className="collapse-inner">
                <input
                  className="note-input"
                  placeholder={narrativeMode ? '给这段讲述起个名字（可选）' : '一句话备注（可选）'}
                  defaultValue={material?.note ?? ''}
                  key={`note-${mid}`}
                  autoFocus={editingNote}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    if (e.key === 'Escape') setEditingNote(false)
                  }}
                  onBlur={(e) => saveNote(e.target.value.trim())}
                />
              </div>
            </div>
          )}

          <div className="filmstrip" aria-label="卷宗材料胶片条">
            {materials.map((m, i) => (
              <button
                key={m.id}
                type="button"
                className={`cell${m.id === mid ? ' current' : ''}${m.narration_count > 0 ? ' narrated' : ''}${m.important ? ' important' : ''}${m.skipped ? ' skipped' : ''}${m.id === mid && removing ? ' is-exiting' : ''}`}
                title={m.filename}
                aria-label={m.note || m.filename}
                aria-current={m.id === mid ? 'true' : undefined}
                ref={
                  m.id === mid
                    ? (el) => el?.scrollIntoView({ inline: 'center', block: 'nearest' })
                    : undefined
                }
                onClick={() => {
                  if (m.id === mid) return
                  goMaterial(m, i < idx ? 'prev' : 'next')
                }}
              >
                {m.kind === 'photo' ? (
                  <FilmstripImage materialId={m.id} />
                ) : (
                  <span className="filmstrip-text">
                    {m.note || m.preview.slice(0, 18) || m.filename || '讲述'}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        <section className="transcript-panel" aria-label="口述与回应">
          <div className="transcript-head">
            <h2>口述与回应</h2>
            <span className="muted-text tabular">
              {narrationTurnCount > 0 ? `${narrationTurnCount} 段记录` : '等待首段讲述'}
            </span>
          </div>

          <div className="dialogue" ref={dialogueRef}>
            {events.length === 0 && !showLiveAi && (
              <div className="dialogue-empty panel-in">
                <p>{narrativeMode ? '第一句话会直接发给潮痕。' : '还没有讲述。'}</p>
                <span>
                  {narrativeMode
                    ? '不需要先整理成完整文章，想到哪里就从哪里起头。'
                    : '看着照片从能确定的一个细节讲起；也可以先点「先记下」分段保存，再一并发送。'}
                </span>
              </div>
            )}

            {events.map((e, i) => {
              const isPendingNote = e.type === 'note_only' && e.id > lastResponseId
              const isQuiet = quietEventIdsRef.current.has(e.id)
              return (
                <div
                  key={e.id > 0 ? e.id : `tmp-${i}`}
                  className={`msg ${e.type === 'ai_response' ? 'ai' : 'user'}${isPendingNote ? ' pending-note' : ''}${isQuiet ? ' no-anim' : ''}`}
                >
                  <div className="meta">
                    {isPendingNote ? '先记下 · 待一并回应' : (typeLabel[e.type] ?? e.type)}
                  </div>
                  <div className="msg-body">{e.content}</div>
                  {e.type === 'ai_response' && e.id > 0 && (
                    <button
                      type="button"
                      className="quiet copy"
                      title="复制这条回应"
                      onClick={() => copyResponse(e)}
                    >
                      {copiedId === e.id ? '已复制' : '复制'}
                    </button>
                  )}
                </div>
              )
            })}

            {showLiveAi && (
              <div className="msg ai">
                <div className="meta">
                  回应中
                  <span className="pulse-dot" />
                </div>
                <div className="msg-body">
                  {streaming || <span className="ai-thinking">正在细读材料与上下文…</span>}
                </div>
              </div>
            )}

            {errorPresence.mounted && shownError && (
              <div className="collapse-shell" data-phase={errorPresence.phase}>
                <div className="collapse-inner">
                  <div className="msg error">
                    <div className="meta">回应中断</div>
                    <div className="msg-body">{shownError}</div>
                    <div style={{ marginTop: '10px' }}>
                      <button type="button" onClick={retryRespond} disabled={busy}>
                        重试回应
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="composer-dock">
            <div className="composer">
              <textarea
                ref={inputRef}
                rows={1}
                placeholder={
                  narrativeMode
                    ? events.length === 0
                      ? '从这里开始讲…'
                      : '继续讲这一段…'
                    : '讲述（支持输入法语音转文字，Ctrl+Enter 发送）'
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(false)
                }}
              />
              <div className="composer-actions">
                <div className="row" style={{ gap: '8px' }}>
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy || !input.trim()}
                    onClick={() => send(true)}
                    title="只入库，不触发 AI 回应"
                  >
                    先记下
                  </button>
                  {pendingPresence.mounted && (
                    <span className="pending-pill tabular" data-phase={pendingPresence.phase}>
                      待一并回应 · {shownPendingCountRef.current} 段
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !input.trim()}
                  onClick={() => send(false)}
                  title={
                    pendingNoteCount > 0
                      ? `发送当前内容，并一并回应此前先记下的 ${pendingNoteCount} 段`
                      : '发送（Ctrl+Enter）'
                  }
                >
                  {busy ? '回应中…' : '发送'}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
