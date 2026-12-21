import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { notifyProjectsChanged } from '../events'
import { confirmDialog, promptDialog } from '../components/Dialog'
import {
  Check,
  Cross,
  Grip,
  SidebarPanel,
  Star,
  TextNote,
  UploadPhoto,
} from '../components/icons'
import MoreMenu from '../components/MoreMenu'
import { useFlip } from '../hooks/useFlip'
import { usePresence } from '../hooks/usePresence'
import {
  isNarrative,
  narrativeTitle,
  NARRATIVE_PROMPTS,
} from '../narrative'
import type { NarrativePromptKind } from '../narrative'
import type { DigestEntry, Material, Project } from '../types'

type InsertTarget = {
  position: 'start' | 'end' | 'before' | 'after'
  anchorId?: number
  description: string
}
type DropTarget = {
  anchorId: number
  position: 'before' | 'after'
}
type TimelineBlock =
  | { type: 'materials'; key: string; date: string; materials: Material[] }
  | { type: 'narrative'; key: string; material: Material }

const DIGEST_CATEGORY_LABEL: Record<string, string> = {
  timeline: '时间线',
  person: '人物',
  fact: '事实',
  open_question: '待确认',
  emotion: '感受',
  theme: '脉络',
}

export default function ProjectView() {
  const { projectId } = useParams()
  const nav = useNavigate()
  const [project, setProject] = useState<Project | null>(null)
  const [materials, setMaterials] = useState<Material[]>([])
  const [digest, setDigest] = useState<DigestEntry[]>([])
  const [showDigest, setShowDigest] = useState(
    () => typeof window !== 'undefined' && window.innerWidth > 1024,
  )
  const [confirmedIds, setConfirmedIds] = useState<Record<number, boolean>>({})
  const [pendingCorrectionIds, setPendingCorrectionIds] = useState<Record<number, boolean>>({})
  const [freshMaterialIds, setFreshMaterialIds] = useState<Record<number, number>>({})
  const [uploading, setUploading] = useState(false)
  const [creatingNarrative, setCreatingNarrative] = useState(false)
  const [insertTarget, setInsertTarget] = useState<InsertTarget | null>(null)
  const [shownInsertTarget, setShownInsertTarget] = useState<InsertTarget | null>(null)
  const [draggingId, setDraggingId] = useState<number | null>(null)
  const [dragPoint, setDragPoint] = useState({ x: 0, y: 0 })
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const dragRef = useRef<{ materialId: number; pointerId: number } | null>(null)
  const dropTargetRef = useRef<DropTarget | null>(null)
  const freshTimerRef = useRef<number | null>(null)
  const [filter, setFilter] = useState<'all' | 'unnarrated' | 'important'>('all')
  const fileInput = useRef<HTMLInputElement>(null)
  const digestPresence = usePresence(showDigest, 180)
  const pickerPresence = usePresence(!!insertTarget, 170)

  const flipRef = useFlip<HTMLDivElement>(
    [filter, materials.map((m) => m.id).join(',')],
    draggingId !== null,
  )

  const reload = useCallback(() => {
    api.get<Project>(`/api/projects/${projectId}`).then(setProject).catch(() => {})
    api.get<Material[]>(`/api/projects/${projectId}/materials`).then(setMaterials).catch(() => {})
    api.get<DigestEntry[]>(`/api/projects/${projectId}/digest`).then(setDigest).catch(() => {})
  }, [projectId])

  useEffect(() => {
    reload()
    return () => {
      if (freshTimerRef.current !== null) window.clearTimeout(freshTimerRef.current)
    }
  }, [reload])

  useEffect(() => {
    if (!insertTarget) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !creatingNarrative) {
        e.preventDefault()
        setInsertTarget(null)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [insertTarget, creatingNarrative])

  function openInsert(target: InsertTarget) {
    setShownInsertTarget(target)
    setInsertTarget(target)
  }

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const form = new FormData()
      for (const f of files) form.append('files', f)
      const created = await api.upload<Material[]>(`/api/projects/${projectId}/materials`, form)
      const freshMap: Record<number, number> = {}
      created.forEach((m, idx) => {
        freshMap[m.id] = idx
      })
      setFreshMaterialIds(freshMap)
      if (freshTimerRef.current !== null) window.clearTimeout(freshTimerRef.current)
      freshTimerRef.current = window.setTimeout(() => setFreshMaterialIds({}), 900)
      reload()
      notifyProjectsChanged()
    } finally {
      setUploading(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  async function createNarrative(promptKind: NarrativePromptKind) {
    if (!insertTarget || creatingNarrative) return
    setCreatingNarrative(true)
    try {
      const created = await api.post<Material>(`/api/projects/${projectId}/narratives`, {
        prompt_kind: promptKind,
        position: insertTarget.position,
        anchor_material_id: insertTarget.anchorId ?? null,
      })
      setInsertTarget(null)
      notifyProjectsChanged()
      nav(`/projects/${projectId}/materials/${created.id}?new=1`)
    } finally {
      setCreatingNarrative(false)
    }
  }

  async function moveNarrative(material: Material, offset: -1 | 1) {
    const index = materials.findIndex((item) => item.id === material.id)
    const anchor = materials[index + offset]
    if (!anchor) return
    await api.post(`/api/materials/${material.id}/move`, {
      position: offset < 0 ? 'before' : 'after',
      anchor_material_id: anchor.id,
    })
    reload()
  }

  function startDragging(
    event: ReactPointerEvent<HTMLButtonElement>,
    material: Material,
  ) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    event.preventDefault()
    window.getSelection()?.removeAllRanges()
    dragRef.current = { materialId: material.id, pointerId: event.pointerId }
    dropTargetRef.current = null
    setDraggingId(material.id)
    setDragPoint({ x: event.clientX, y: event.clientY })
    setDropTarget(null)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function updateDragging(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    event.preventDefault()
    setDragPoint({ x: event.clientX, y: event.clientY })

    const edge = 72
    if (event.clientY < edge) window.scrollBy({ top: -18 })
    else if (event.clientY > window.innerHeight - edge) window.scrollBy({ top: 18 })

    const targetElement = document
      .elementsFromPoint(event.clientX, event.clientY)
      .map((element) => element.closest<HTMLElement>('[data-drop-material-id]'))
      .find((element) => element && Number(element.dataset.dropMaterialId) !== drag.materialId)

    if (!targetElement) {
      dropTargetRef.current = null
      setDropTarget(null)
      return
    }

    const anchorId = Number(targetElement.dataset.dropMaterialId)
    const rect = targetElement.getBoundingClientRect()
    const position =
      targetElement.dataset.dropLayout === 'grid'
        ? event.clientX < rect.left + rect.width / 2
          ? 'before'
          : 'after'
        : event.clientY < rect.top + rect.height / 2
          ? 'before'
          : 'after'
    const nextTarget: DropTarget = { anchorId, position }
    dropTargetRef.current = nextTarget
    setDropTarget(nextTarget)
  }

  async function finishDragging(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const target = dropTargetRef.current
    dragRef.current = null
    dropTargetRef.current = null
    setDraggingId(null)
    setDropTarget(null)
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* pointer capture 可能已自动释放 */
    }
    if (!target) return
    await api.post(`/api/materials/${drag.materialId}/move`, {
      position: target.position,
      anchor_material_id: target.anchorId,
    })
    reload()
  }

  function cancelDragging(event: ReactPointerEvent<HTMLButtonElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    dropTargetRef.current = null
    setDraggingId(null)
    setDropTarget(null)
  }

  async function toggleDigest() {
    if (!showDigest) {
      api.get<DigestEntry[]>(`/api/projects/${projectId}/digest`).then(setDigest).catch(() => {})
    }
    setShowDigest((v) => !v)
  }

  async function sendFeedback(entry: DigestEntry, confirm: boolean) {
    let comment = ''
    if (!confirm) {
      comment =
        (await promptDialog({
          title: '这条哪里不对？',
          body: '纠正会被记录下来，用于修正纪要。',
          prompt: { placeholder: '写下正确的情况…', multiline: true },
          confirmLabel: '提交纠正',
        })) ?? ''
      if (!comment.trim()) return
      setPendingCorrectionIds((prev) => ({ ...prev, [entry.id]: true }))
    }
    await api.post(`/api/projects/${projectId}/feedback`, {
      digest_entry_id: entry.id,
      confirm,
      comment,
    })
    if (confirm) {
      setConfirmedIds((prev) => ({ ...prev, [entry.id]: true }))
      return
    }
    window.setTimeout(async () => {
      const updated = await api.get<DigestEntry[]>(`/api/projects/${projectId}/digest`)
      setDigest(updated)
      setPendingCorrectionIds((prev) => {
        const next = { ...prev }
        delete next[entry.id]
        return next
      })
    }, 4000)
  }

  async function removeProject() {
    if (!project) return
    const typed = await promptDialog({
      title: '删除整个卷宗？',
      body: `照片、讲述、回应、纪要会一并删除，无法恢复。\n输入卷宗名「${project.name}」确认：`,
      prompt: { placeholder: project.name },
      confirmLabel: '删除',
      danger: true,
    })
    if (typed !== project.name) return
    await api.del(`/api/projects/${projectId}`)
    notifyProjectsChanged()
    nav('/', { replace: true })
  }

  async function rebuildDigest() {
    const ok = await confirmDialog({
      title: '重建纪要？',
      body: '从全部事件重放重建。现有条目会被替换，讲述本身不受影响。',
      confirmLabel: '重建',
    })
    if (!ok) return
    await api.post(`/api/projects/${projectId}/digest/rebuild`)
    window.setTimeout(async () => {
      setDigest(await api.get<DigestEntry[]>(`/api/projects/${projectId}/digest`))
    }, 6000)
  }

  const visible = materials.filter((material) =>
    filter === 'unnarrated'
      ? material.narration_count === 0 && !material.skipped
      : filter === 'important'
        ? material.important
        : true,
  )

  const blocks: TimelineBlock[] = []
  for (const material of visible) {
    if (isNarrative(material)) {
      blocks.push({ type: 'narrative', key: `narrative-${material.id}`, material })
      continue
    }
    const date = material.taken_at?.slice(0, 10) || '未定时间'
    const last = blocks[blocks.length - 1]
    if (last?.type === 'materials' && last.date === date) {
      last.materials.push(material)
    } else {
      blocks.push({
        type: 'materials',
        key: `materials-${material.id}`,
        date,
        materials: [material],
      })
    }
  }

  const placementButtons = (material: Material) => (
    <div className="placement-actions" aria-label={`在${material.filename || '这份材料'}附近插入讲述`}>
      <button
        type="button"
        title="在这份材料之前插入纯文字讲述"
        onClick={() =>
          openInsert({
            position: 'before',
            anchorId: material.id,
            description: `放在「${isNarrative(material) ? narrativeTitle(material) : material.filename}」之前`,
          })
        }
      >
        前＋
      </button>
      <button
        type="button"
        title="在这份材料之后插入纯文字讲述"
        onClick={() =>
          openInsert({
            position: 'after',
            anchorId: material.id,
            description: `放在「${isNarrative(material) ? narrativeTitle(material) : material.filename}」之后`,
          })
        }
      >
        ＋后
      </button>
    </div>
  )

  const narratedTotal = materials.filter((m) => m.narration_count > 0).length
  const metaParts = [project?.time_range, project?.location].filter(Boolean)
  const splitActive = digestPresence.mounted && materials.length > 0

  return (
    <div className="page-in screen-stack">
      <header className="screen-head">
        <div className="screen-head-copy">
          <nav aria-label="面包屑" className="crumb-nav">
            <Link to="/">档案总览</Link>
            <span aria-hidden="true">/</span>
            <span>卷宗时间轴</span>
          </nav>
          <h1>{project?.name ?? '加载卷宗…'}</h1>
          <div className="screen-sub project-meta-line">
            {metaParts.length > 0 && <span>{metaParts.join(' · ')}</span>}
            {metaParts.length > 0 && materials.length > 0 && <span aria-hidden="true">·</span>}
            <span className="tabular">
              {materials.length > 0
                ? `已讲述 ${narratedTotal} / ${materials.length} 份材料`
                : '尚未导入照片或口述节点'}
            </span>
          </div>
          {project?.background && <p className="project-bg">{project.background}</p>}
        </div>

        <div className="head-actions">
          <button
            type="button"
            onClick={() => openInsert({ position: 'end', description: '放在项目结尾' })}
          >
            <TextNote />
            <span>纯文字讲述</span>
          </button>
          <button
            type="button"
            className="primary"
            disabled={uploading}
            onClick={() => fileInput.current?.click()}
          >
            <UploadPhoto />
            <span>{uploading ? '上传中…' : '导入照片'}</span>
          </button>
          <MoreMenu title="这个卷宗的更多操作">
            <button type="button" onClick={toggleDigest}>
              {showDigest ? '收起项目纪要' : '展开项目纪要'}
            </button>
            <div className="sep" />
            <button
              type="button"
              onClick={() => {
                window.location.href = `/api/projects/${projectId}/export/markdown`
              }}
            >
              导出 Markdown
            </button>
            <button
              type="button"
              title="从全部事件重放重建纪要（纠正错误累积时用）"
              onClick={rebuildDigest}
            >
              重建纪要
            </button>
            <div className="sep" />
            <button type="button" className="danger" onClick={removeProject}>
              删除项目…
            </button>
          </MoreMenu>
        </div>
      </header>

      <input
        ref={fileInput}
        type="file"
        multiple
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(event) => upload(event.target.files)}
      />

      <div className="project-toolbar">
        <div className="seg" role="tablist" aria-label="材料筛选">
          {(
            [
              ['all', '全部', materials.length],
              ['unnarrated', '未讲述', materials.filter((m) => m.narration_count === 0 && !m.skipped).length],
              ['important', '重要', materials.filter((m) => m.important).length],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={filter === key ? 'active' : ''}
              onClick={() => setFilter(key)}
            >
              <span>{label}</span>
              <span className="seg-count tabular">{count}</span>
            </button>
          ))}
        </div>

        <div className="toolbar-actions">
          <button
            type="button"
            className={showDigest ? 'toggle-btn is-active' : 'toggle-btn'}
            onClick={toggleDigest}
          >
            <SidebarPanel />
            <span>项目纪要</span>
            <span className="seg-count tabular">{digest.length}</span>
          </button>
          <button
            type="button"
            className="quiet desktop-only"
            onClick={() => {
              window.location.href = `/api/projects/${projectId}/export/markdown`
            }}
          >
            导出 Markdown
          </button>
        </div>
      </div>

      {materials.length === 0 ? (
        <section className="empty-project panel-in">
          <h2>开始归档这册卷宗</h2>
          <p className="empty-prose">
            故事可以从一批照片开始，也可以先从一段没有图片的纯文字讲述起头。
          </p>
          <div className="row wrap">
            <button type="button" className="primary" onClick={() => fileInput.current?.click()}>
              <UploadPhoto />
              <span>导入照片</span>
            </button>
            <button
              type="button"
              onClick={() => openInsert({ position: 'start', description: '作为项目的第一段' })}
            >
              <TextNote />
              <span>开始纯文字讲述</span>
            </button>
          </div>
        </section>
      ) : (
        <div className={`project-workspace${splitActive ? ' has-rail' : ''}`}>
          <div className="workspace-main">
            {filter === 'all' && (
              <button
                type="button"
                className="narrative-boundary"
                onClick={() => openInsert({ position: 'start', description: '放在项目开头' })}
              >
                <span>＋</span> 从照片之前讲起
              </button>
            )}

            <div className="chronicle-blocks" ref={flipRef}>
              {blocks.map((block) =>
                block.type === 'materials' ? (
                  <section key={block.key} className="date-group">
                    <div className="date-head">
                      <h2 className="date-heading tabular">{block.date}</h2>
                      <span className="muted-text tabular">{block.materials.length} 份</span>
                    </div>
                    <div className="contact-grid">
                      {block.materials.map((material) => {
                        const freshIdx = freshMaterialIds[material.id]
                        const isFresh = freshIdx !== undefined
                        const clock = material.taken_at?.slice(11, 16)
                        return (
                          <div
                            className={`contact-plate${isFresh ? ' is-fresh-tile' : ''}${dropTarget?.anchorId === material.id ? ` drop-${dropTarget.position}` : ''}`}
                            style={
                              isFresh
                                ? ({ '--stagger': Math.min(freshIdx, 6) } as React.CSSProperties)
                                : undefined
                            }
                            data-drop-material-id={material.id}
                            data-drop-layout="grid"
                            data-flip-id={material.id}
                            key={material.id}
                          >
                            <Link
                              to={`/projects/${projectId}/materials/${material.id}`}
                              className="plate-link"
                            >
                              <div
                                className={`thumb${material.narration_count > 0 ? ' narrated' : ''}${material.skipped ? ' skipped' : ''}`}
                              >
                                {material.kind === 'photo' ? (
                                  <img
                                    src={`/api/materials/${material.id}/file?size=thumb`}
                                    loading="lazy"
                                    alt={material.filename}
                                  />
                                ) : (
                                  <div className="txt">{material.preview || material.filename}</div>
                                )}
                                {material.narration_count > 0 && (
                                  <span className="badge count-badge tabular">
                                    {material.narration_count}
                                  </span>
                                )}
                                {material.important && (
                                  <span className="badge star-badge" aria-label="重要">
                                    <Star filled size={12} />
                                  </span>
                                )}
                                {!material.time_reliable && material.kind === 'photo' && (
                                  <span className="badge uncertain-badge">时间待核</span>
                                )}
                              </div>
                            </Link>
                            <div className="plate-foot">
                              <span className="plate-caption tabular" title={material.filename}>
                                {material.note || clock || material.filename}
                              </span>
                              {filter === 'all' && placementButtons(material)}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </section>
                ) : (
                  <article
                    className={`narrative-card-shell${draggingId === block.material.id ? ' dragging' : ''}${dropTarget?.anchorId === block.material.id ? ` drop-${dropTarget.position}` : ''}`}
                    data-drop-material-id={block.material.id}
                    data-drop-layout="narrative"
                    data-flip-id={block.material.id}
                    key={block.key}
                  >
                    <Link
                      className={`narrative-card${block.material.narration_count > 0 ? ' narrated' : ''}`}
                      to={`/projects/${projectId}/materials/${block.material.id}`}
                    >
                      <div className="narrative-card-top">
                        <span className="narrative-card-kind">
                          纯文字讲述 · {block.material.filename}
                        </span>
                        <span className="narrative-card-state tabular">
                          {block.material.narration_count > 0
                            ? `${block.material.narration_count} 段讲述`
                            : '等待首段讲述'}
                        </span>
                      </div>
                      <h3>{narrativeTitle(block.material)}</h3>
                      <p>
                        {block.material.preview
                          ? block.material.preview.slice(0, 180)
                          : '还没有开始。进入后写下第一句话，潮痕会直接回应。'}
                      </p>
                    </Link>
                    {filter === 'all' && (
                      <div className="narrative-card-actions">
                        {placementButtons(block.material)}
                        <span className="spacer" />
                        <button
                          type="button"
                          className="quiet narrative-drag-handle"
                          title="按住并拖到任意材料前后"
                          aria-label={`拖动「${narrativeTitle(block.material)}」调整位置`}
                          onPointerDown={(event) => startDragging(event, block.material)}
                          onPointerMove={updateDragging}
                          onPointerUp={finishDragging}
                          onPointerCancel={cancelDragging}
                        >
                          <Grip />
                          <span>拖动</span>
                        </button>
                        <button
                          type="button"
                          className="quiet"
                          disabled={materials[0]?.id === block.material.id}
                          onClick={() => moveNarrative(block.material, -1)}
                        >
                          上移
                        </button>
                        <button
                          type="button"
                          className="quiet"
                          disabled={materials[materials.length - 1]?.id === block.material.id}
                          onClick={() => moveNarrative(block.material, 1)}
                        >
                          下移
                        </button>
                      </div>
                    )}
                  </article>
                ),
              )}
            </div>

            {filter !== 'all' && visible.length === 0 && (
              <p className="empty-prose panel-in">
                {filter === 'important' ? '还没有标记为重要的材料。' : '全部材料都已经讲述过了。'}
              </p>
            )}

            {filter === 'all' && (
              <button
                type="button"
                className="narrative-boundary end-boundary"
                onClick={() => openInsert({ position: 'end', description: '放在项目结尾' })}
              >
                <span>＋</span> 在结尾补一段讲述
              </button>
            )}
          </div>

          {splitActive && (
            <aside
              className="digest-rail"
              data-phase={digestPresence.phase}
              aria-label="项目纪要"
            >
              <div className="digest-panel">
                <div className="digest-head">
                  <div className="row" style={{ gap: '8px' }}>
                    <h2>项目纪要</h2>
                    <span className="pill pill-neutral tabular">{digest.length}</span>
                  </div>
                  <div className="row" style={{ gap: '4px' }}>
                    <button
                      type="button"
                      className="quiet small-btn"
                      onClick={rebuildDigest}
                      title="从全部事件重放重建纪要"
                    >
                      重建
                    </button>
                    <button
                      type="button"
                      className="quiet small-btn"
                      onClick={() => setShowDigest(false)}
                    >
                      收起
                    </button>
                  </div>
                </div>

                {digest.length === 0 ? (
                  <p className="digest-empty">
                    纪要还是空的。进入任意照片或纯文字节点开始讲述后，时间线、人物与事实会自动汇入这里。
                  </p>
                ) : (
                  <ul className="digest-list">
                    {digest.map((entry) => {
                      const catLabel = DIGEST_CATEGORY_LABEL[entry.category] ?? entry.category
                      const isConfirmed = !!confirmedIds[entry.id]
                      const isPending = !!pendingCorrectionIds[entry.id]
                      return (
                        <li
                          key={entry.id}
                          className={`digest-row${isPending ? ' is-pending' : ''}`}
                        >
                          <div className="digest-row-main">
                            <span className={`cat-pill cat-${entry.category}`}>{catLabel}</span>
                            <p className="digest-line">{entry.content}</p>
                          </div>
                          <div className="digest-actions">
                            {isPending ? (
                              <span className="digest-state">更新中…</span>
                            ) : isConfirmed ? (
                              <span className="digest-state ok panel-in">已确认</span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="icon tiny-icon"
                                  title="确认这条理解"
                                  aria-label="确认这条理解"
                                  onClick={() => sendFeedback(entry, true)}
                                >
                                  <Check />
                                </button>
                                <button
                                  type="button"
                                  className="icon tiny-icon"
                                  title="纠正这条理解"
                                  aria-label="纠正这条理解"
                                  onClick={() => sendFeedback(entry, false)}
                                >
                                  <Cross />
                                </button>
                              </>
                            )}
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </aside>
          )}
        </div>
      )}

      {pickerPresence.mounted && shownInsertTarget && (
        <div
          className="narrative-picker-layer"
          data-phase={pickerPresence.phase}
          role="presentation"
          onPointerDown={(event) => {
            if (event.currentTarget === event.target && !creatingNarrative) setInsertTarget(null)
          }}
        >
          <section
            className="narrative-picker"
            data-phase={pickerPresence.phase}
            role="dialog"
            aria-modal="true"
            aria-labelledby="narrative-picker-title"
          >
            <div className="row spread">
              <div>
                <div className="picker-meta">{shownInsertTarget.description}</div>
                <h2 id="narrative-picker-title">这段想从哪里讲起？</h2>
              </div>
              <button
                type="button"
                className="icon"
                title="关闭"
                aria-label="关闭"
                disabled={creatingNarrative}
                onClick={() => setInsertTarget(null)}
              >
                <Cross />
              </button>
            </div>
            <p className="muted-text">
              这里只选择一个起点，不需要预先写正文。创建后，你的第一句话会直接发给潮痕。
            </p>
            <div className="narrative-prompt-list">
              {NARRATIVE_PROMPTS.map((prompt) => (
                <button
                  key={prompt.kind}
                  type="button"
                  disabled={creatingNarrative}
                  onClick={() => createNarrative(prompt.kind)}
                >
                  <strong>{prompt.label}</strong>
                  <span>{prompt.description}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {draggingId !== null && (
        <div
          className="narrative-drag-ghost"
          style={{ transform: `translate3d(${dragPoint.x + 14}px, ${dragPoint.y + 14}px, 0)` }}
          aria-hidden="true"
        >
          {narrativeTitle(materials.find((material) => material.id === draggingId)!)}
        </div>
      )}
    </div>
  )
}
