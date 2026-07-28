import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, narrateStream, respondStream } from '../api'
import { confirmDialog } from '../components/Dialog'
import { ChevronLeft, ChevronRight, Star } from '../components/icons'
import MoreMenu, { ThemeMenuItem } from '../components/MoreMenu'
import { useStuck } from '../hooks/useStuck'
import { isNarrative, narrativeCue, NARRATIVE_PROMPTS } from '../narrative'
import type { NarrativePromptKind } from '../narrative'
import type { Material, MemoryEvent } from '../types'

/** 横向胶片条必须自己控制图片加载。
 *  Android Chromium 会忽略横向滚动容器里 loading=lazy 的可见边界，
 *  133 张材料会一次解码几十张缩略图，挤掉主图的合成层。 */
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
  const [sendError, setSendError] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<number | null>(null)
  const [editingNote, setEditingNote] = useState(false)
  const [changingDirection, setChangingDirection] = useState(false)
  const dialogueRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const { stuck, sentinel } = useStuck()

  // Android 浏览器默认只缩小 visual viewport，sticky 仍可能贴在被键盘遮住的
  // layout viewport 底部。把两者的差值交给 CSS，输入框增高时也能留在键盘上方。
  useEffect(() => {
    const viewport = window.visualViewport
    const input = inputRef.current
    if (!viewport) return

    function syncKeyboardInset() {
      // 地址栏收放和双指缩放也会改变 visual viewport；只有输入框聚焦时
      // 才把差值视为键盘遮挡，避免平时滚动时 composer 无故上浮。
      const focused = document.activeElement === input
      const inset = focused
        ? Math.max(0, window.innerHeight - viewport!.height - viewport!.offsetTop)
        : 0
      document.documentElement.style.setProperty('--keyboard-inset', `${inset}px`)
    }

    syncKeyboardInset()
    viewport.addEventListener('resize', syncKeyboardInset)
    viewport.addEventListener('scroll', syncKeyboardInset)
    input?.addEventListener('focus', syncKeyboardInset)
    input?.addEventListener('blur', syncKeyboardInset)
    return () => {
      viewport.removeEventListener('resize', syncKeyboardInset)
      viewport.removeEventListener('scroll', syncKeyboardInset)
      input?.removeEventListener('focus', syncKeyboardInset)
      input?.removeEventListener('blur', syncKeyboardInset)
      document.documentElement.style.removeProperty('--keyboard-inset')
    }
  }, [])

  // 讲述输入框随内容长高：撑到 scrollHeight，上限由 CSS max-height 兜住。
  // useLayoutEffect：在绘制前完成，避免增高时闪一帧旧高度。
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

  useEffect(() => {
    api.get<Material[]>(`/api/projects/${projectId}/materials`).then(setMaterials).catch(() => {})
  }, [projectId])

  const loadEvents = useCallback(() => {
    api.get<MemoryEvent[]>(`/api/materials/${mid}/events`).then(setEvents).catch(() => {})
  }, [mid])

  useEffect(() => {
    loadEvents()
    setStreaming('')
    setInput('')
    setSendError(null)
    setEditingNote(false)
    setChangingDirection(false)
  }, [loadEvents])

  useEffect(() => {
    dialogueRef.current?.scrollTo({ top: dialogueRef.current.scrollHeight })
  }, [events, streaming, sendError])

  useEffect(() => {
    if (narrativeMode && events.length === 0) inputRef.current?.focus()
  }, [narrativeMode, events.length])

  // 桌面端方向键翻照片（输入框聚焦时不抢按键）
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement
      if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowLeft' && prev) nav(`/projects/${projectId}/materials/${prev.id}`)
      if (e.key === 'ArrowRight' && next) nav(`/projects/${projectId}/materials/${next.id}`)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prev, next, projectId, nav])

  const streamHandlers = {
    onDelta: (delta: string) => setStreaming((s) => s + delta),
    onDone: () => {
      setStreaming('')
      loadEvents()
    },
    onError: (msg: string) => {
      // 已生成的部分后端会落库，loadEvents 能捡回来；错误横幅提供重试入口
      setStreaming('')
      loadEvents()
      setSendError(msg)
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
        // “先记下”：只入库，不触发回应（决策记录·回应节奏）
        await api.post(`/api/materials/${mid}/narrate`, { content, note_only: true })
        loadEvents()
        return
      }
      setEvents((es) => [
        ...es,
        { id: -1, project_id: Number(projectId), material_id: mid, type: 'narration', content, created_at: '' },
      ])
      setStreaming('')
      await narrateStream(mid, content, streamHandlers)
    } catch (e) {
      // narrateStream 内部不抛错（错误走 onError）；这里兜的是“先记下”的入库失败
      setSendError(e instanceof Error ? e.message : String(e))
      setInput(content) // 没入库，还原输入避免内容丢失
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
    setMaterials((items) => items.map((item) => item.id === mid ? updated : item))
    setChangingDirection(false)
  }

  async function removeMaterial() {
    if (!material) return
    const n = events.filter((e) => e.type !== 'ai_response').length
    const ok = await confirmDialog({
      title: narrativeMode ? '删除这段纯文字讲述？' : '删除这份材料？',
      body: n > 0 ? `它有 ${n} 条讲述记录，会一并删除，无法恢复。` : '删除后无法恢复。',
      confirmLabel: '删除',
      danger: true,
    })
    if (!ok) return
    await api.del(`/api/materials/${mid}`)
    const go = next ?? prev
    if (go) nav(`/projects/${projectId}/materials/${go.id}`, { replace: true })
    else nav(`/projects/${projectId}`, { replace: true })
    setMaterials((ms) => ms.filter((m) => m.id !== mid))
  }

  async function copyResponse(e: MemoryEvent) {
    try {
      await navigator.clipboard.writeText(e.content)
      setCopiedId(e.id)
      setTimeout(() => setCopiedId((c) => (c === e.id ? null : c)), 1500)
    } catch {
      /* 剪贴板不可用（非 https 等）时静默 */
    }
  }

  const hasNarration = events.some((e) => e.type === 'narration')
  const lastResponseId = events.reduce(
    (latest, event) => event.type === 'ai_response' ? Math.max(latest, event.id) : latest,
    0,
  )
  const pendingNoteCount = events.filter(
    (event) => event.type === 'note_only' && event.id > lastResponseId,
  ).length

  const typeLabel: Record<string, string> = {
    narration: '讲述',
    note_only: '先记下',
    ai_response: '回应',
    user_confirm: '确认',
    user_correction: '纠正',
  }
  return (
    <div>
      <div ref={sentinel} style={{ height: 1 }} aria-hidden />
      <div className={`topbar${stuck ? ' stuck' : ''}`}>
        <Link to={`/projects/${projectId}`} className="back">‹ 时间轴</Link>
        <span className="spacer" />
        <span className="dim">{idx >= 0 ? `${idx + 1} / ${materials.length}` : ''}</span>
        <button
          className="icon"
          title="上一张"
          disabled={!prev}
          onClick={() => prev && nav(`/projects/${projectId}/materials/${prev.id}`)}
        >
          <ChevronLeft />
        </button>
        <button
          className="icon"
          title="下一张"
          disabled={!next}
          onClick={() => next && nav(`/projects/${projectId}/materials/${next.id}`)}
        >
          <ChevronRight />
        </button>
        <MoreMenu title="这份材料的更多操作">
          <button onClick={toggleSkip}>
            {material?.skipped ? '取消跳过' : narrativeMode ? '跳过这段' : '跳过这张'}
          </button>
          {hasNarration && (
            <button disabled={busy || !!streaming} title="对最近一次讲述重新生成回应" onClick={retryRespond}>
              重新回应
            </button>
          )}
          {narrativeMode && (
            <button onClick={() => setChangingDirection(true)}>更改讲述方向…</button>
          )}
          <div className="sep" />
          <ThemeMenuItem />
          <button onClick={() => nav('/console')}>服务状态</button>
          <div className="sep" />
          <button className="danger" title="删除这份材料及其讲述" onClick={removeMaterial}>
            {narrativeMode ? '删除叙事节点…' : '删除材料…'}
          </button>
        </MoreMenu>
      </div>
      <div className="workbench">
        <div>
          <div className="photo-stage">
            {material?.kind === 'photo' ? (
              <img
                src={`/api/materials/${mid}/file?size=cover`}
                alt={material.filename}
                fetchPriority="high"
              />
            ) : narrativeMode ? (
              <div className="card serif text-narrative-stage">
                <div className="narrative-kind-row">
                  <span className="text-kind">纯文字讲述</span>
                  <button
                    className="quiet narrative-kind-button"
                    onClick={() => setChangingDirection((value) => !value)}
                  >
                    {material?.filename} · 更改
                  </button>
                </div>
                {changingDirection && (
                  <div className="narrative-direction-editor panel-in">
                    <span>选择新的讲述方向</span>
                    <div>
                      {NARRATIVE_PROMPTS.map((prompt) => (
                        <button
                          key={prompt.kind}
                          className={material?.filename === prompt.label ? 'active' : ''}
                          onClick={() => changeDirection(prompt.kind)}
                        >
                          {prompt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <h1>{material?.note || material?.filename || '一段讲述'}</h1>
                {material?.text_content ? (
                  <p>{material.text_content}</p>
                ) : events.length === 0 ? (
                  <p className="narrative-cue">{narrativeCue(material?.filename)}</p>
                ) : (
                  <p className="narrative-cue">这段讲述可以随时继续，不必一次说完。</p>
                )}
              </div>
            ) : (
              <div className="card serif">{material?.filename}</div>
            )}
          </div>
          <div className="row spread" style={{ marginTop: 'var(--sp-2)' }}>
            {narrativeMode ? (
              <span className="dim">不依赖图片 · 位于故事时间线第 {idx + 1} 位</span>
            ) : (
              <span className="dim">
                {material?.taken_at?.replace('T', ' ').slice(0, 16) ?? ''}
                {material && !material.time_reliable && '（时间不可靠）'}
              </span>
            )}
            <div className="row" style={{ gap: 'var(--sp-1)' }}>
              {!editingNote && (narrativeMode || !material?.note) && (
                <button className="quiet" onClick={() => setEditingNote(true)}>
                  {narrativeMode ? '修改标题' : '＋ 备注'}
                </button>
              )}
              <button
                className={`icon star ${material?.important ? 'active' : ''}`}
                title={material?.important ? '取消重要标记' : '标记为重要'}
                onClick={toggleImportant}
              >
                <Star filled={!!material?.important} />
              </button>
            </div>
          </div>
          {(editingNote || (!narrativeMode && !!material?.note)) && (
            <input
              className="note-input"
              style={{ marginTop: 'var(--sp-2)' }}
              placeholder={narrativeMode ? '给这段讲述起个名字（可选）' : '一句话备注（可选）'}
              defaultValue={material?.note ?? ''}
              key={`note-${mid}`}
              autoFocus={editingNote}
              onBlur={(e) => saveNote(e.target.value.trim())}
            />
          )}
          <div className="filmstrip">
            {materials.map((m) => (
              <div
                key={m.id}
                className={`cell ${m.id === mid ? 'current' : ''} ${m.narration_count > 0 ? 'narrated' : ''} ${m.skipped ? 'skipped' : ''}`}
                title={m.filename}
                ref={m.id === mid ? (el) => el?.scrollIntoView({ inline: 'center', block: 'nearest' }) : undefined}
                onClick={() => nav(`/projects/${projectId}/materials/${m.id}`)}
              >
                {m.kind === 'photo' ? (
                  <FilmstripImage materialId={m.id} />
                ) : (
                  <div className="filmstrip-text">{m.note || m.preview.slice(0, 20) || m.filename || '讲述'}</div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="stack-2">
          <div className="dialogue" ref={dialogueRef}>
            {events.length === 0 && !streaming && (
              <div className="dialogue-empty">
                <p>{narrativeMode ? '第一句话会直接发给 AI。' : '还没有讲述。'}</p>
                {narrativeMode && <span>不需要先写成文章，想到哪里就从哪里开始。</span>}
              </div>
            )}
            {events.map((e, i) => (
              <div key={e.id > 0 ? e.id : `tmp-${i}`} className={`msg ${e.type === 'ai_response' ? 'ai' : 'user'}`}>
                <div className="meta">{typeLabel[e.type] ?? e.type}</div>
                {e.content}
                {e.type === 'ai_response' && e.id > 0 && (
                  <button className="quiet copy" title="复制这条回应" onClick={() => copyResponse(e)}>
                    {copiedId === e.id ? '已复制' : '复制'}
                  </button>
                )}
              </div>
            ))}
            {streaming && (
              <div className="msg ai">
                <div className="meta">
                  回应中<span className="pulse-dot" />
                </div>
                {streaming}
              </div>
            )}
            {sendError && (
              <div className="msg error">
                <div className="meta">回应中断</div>
                {sendError}
                <div style={{ marginTop: 'var(--sp-2)' }}>
                  <button onClick={retryRespond} disabled={busy}>
                    重试回应
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="composer-dock">
            <div className="composer">
              <textarea
                ref={inputRef}
                rows={1}
                placeholder={narrativeMode
                  ? events.length === 0 ? '从这里开始讲…' : '继续讲这一段…'
                  : '讲述（手机上可用输入法的语音转文字）'}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(false)
                }}
              />
              <div className="composer-actions">
                <button className="quiet" disabled={busy || !input.trim()} onClick={() => send(true)} title="只入库，不触发 AI 回应">
                  先记下
                </button>
                <button
                  className="primary"
                  disabled={busy || !input.trim()}
                  onClick={() => send(false)}
                  title={pendingNoteCount > 0
                    ? `发送当前内容，并一并回应此前先记下的 ${pendingNoteCount} 段`
                    : '发送（Ctrl+Enter）'}
                >
                  {busy ? '回应中…' : '发送'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
