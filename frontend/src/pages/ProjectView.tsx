import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { confirmDialog, promptDialog } from '../components/Dialog'
import { Check, Cross } from '../components/icons'
import MoreMenu, { ThemeMenuItem } from '../components/MoreMenu'
import { useStuck } from '../hooks/useStuck'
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

export default function ProjectView() {
  const { projectId } = useParams()
  const nav = useNavigate()
  const [project, setProject] = useState<Project | null>(null)
  const [materials, setMaterials] = useState<Material[]>([])
  const [digest, setDigest] = useState<DigestEntry[]>([])
  const [showDigest, setShowDigest] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [creatingNarrative, setCreatingNarrative] = useState(false)
  const [insertTarget, setInsertTarget] = useState<InsertTarget | null>(null)
  const [draggingId, setDraggingId] = useState<number | null>(null)
  const [dragPoint, setDragPoint] = useState({ x: 0, y: 0 })
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const dragRef = useRef<{ materialId: number; pointerId: number } | null>(null)
  const dropTargetRef = useRef<DropTarget | null>(null)
  const [filter, setFilter] = useState<'all' | 'unnarrated' | 'important'>('all')
  const fileInput = useRef<HTMLInputElement>(null)
  const { stuck, sentinel } = useStuck()

  const reload = useCallback(() => {
    api.get<Project>(`/api/projects/${projectId}`).then(setProject).catch(() => {})
    api.get<Material[]>(`/api/projects/${projectId}/materials`).then(setMaterials).catch(() => {})
  }, [projectId])

  useEffect(reload, [reload])

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const form = new FormData()
      for (const f of files) form.append('files', f)
      await api.upload(`/api/projects/${projectId}/materials`, form)
      reload()
    } finally {
      setUploading(false)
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
    const position = targetElement.dataset.dropLayout === 'grid'
      ? event.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
      : event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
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
      // pointer capture 可能已由浏览器在抬手时自动释放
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
      setDigest(await api.get<DigestEntry[]>(`/api/projects/${projectId}/digest`))
    }
    setShowDigest(!showDigest)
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
    }
    await api.post(`/api/projects/${projectId}/feedback`, {
      digest_entry_id: entry.id,
      confirm,
      comment,
    })
    setTimeout(async () => {
      setDigest(await api.get<DigestEntry[]>(`/api/projects/${projectId}/digest`))
    }, confirm ? 0 : 4000)
  }

  async function removeProject() {
    if (!project) return
    const typed = await promptDialog({
      title: '删除整个项目？',
      body: `照片、讲述、回应、纪要会一并删除，无法恢复。\n输入项目名「${project.name}」确认：`,
      prompt: { placeholder: project.name },
      confirmLabel: '删除',
      danger: true,
    })
    if (typed !== project.name) return
    await api.del(`/api/projects/${projectId}`)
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
    setTimeout(async () => {
      setDigest(await api.get<DigestEntry[]>(`/api/projects/${projectId}/digest`))
    }, 6000)
  }

  const visible = materials.filter((material) =>
    filter === 'unnarrated' ? material.narration_count === 0 && !material.skipped
    : filter === 'important' ? material.important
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
        onClick={() => setInsertTarget({
          position: 'before',
          anchorId: material.id,
          description: `放在「${isNarrative(material) ? narrativeTitle(material) : material.filename}」之前`,
        })}
      >
        前＋
      </button>
      <button
        type="button"
        title="在这份材料之后插入纯文字讲述"
        onClick={() => setInsertTarget({
          position: 'after',
          anchorId: material.id,
          description: `放在「${isNarrative(material) ? narrativeTitle(material) : material.filename}」之后`,
        })}
      >
        ＋后
      </button>
    </div>
  )

  return (
    <div>
      <div ref={sentinel} style={{ height: 1 }} aria-hidden />
      <div className={`topbar${stuck ? ' stuck' : ''}`}>
        <Link to="/" className="back">‹ 全部项目</Link>
        <span className="bar-title">{project?.name}</span>
        <span className="spacer" />
        <button
          className="quiet"
          onClick={() => setInsertTarget({ position: 'end', description: '放在项目结尾' })}
        >
          ＋ 纯文字讲述
        </button>
        <button className="primary" disabled={uploading} onClick={() => fileInput.current?.click()}>
          {uploading ? '上传中…' : '导入照片'}
        </button>
        <MoreMenu title="这个项目的更多操作">
          <button onClick={toggleDigest}>{showDigest ? '收起纪要' : '项目纪要'}</button>
          <div className="sep" />
          <button onClick={() => { window.location.href = `/api/projects/${projectId}/export/markdown` }}>
            导出 Markdown
          </button>
          <button title="从全部事件重放重建纪要（纠正错误累积时用）" onClick={rebuildDigest}>重建纪要</button>
          <div className="sep" />
          <ThemeMenuItem />
          <div className="sep" />
          <button className="danger" onClick={removeProject}>删除项目…</button>
        </MoreMenu>
      </div>
      <h1>{project?.name ?? '…'}</h1>

      <div className="seg" style={{ margin: 'var(--sp-3) 0' }}>
        {([
          ['all', '全部', materials.length],
          ['unnarrated', '未讲述', materials.filter((m) => m.narration_count === 0 && !m.skipped).length],
          ['important', '重要', materials.filter((m) => m.important).length],
        ] as const).map(([key, label, count]) => (
          <button key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>
            {label} {count}
          </button>
        ))}
      </div>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(event) => upload(event.target.files)}
      />

      {showDigest && (
        <div className="card panel-in" style={{ marginBottom: 'var(--sp-4)' }}>
          {digest.length === 0 && <p className="dim">纪要还是空的。开始讲述后会逐渐生成。</p>}
          {digest.map((entry) => (
            <div key={entry.id} className="row spread" style={{ margin: 'var(--sp-2) 0', alignItems: 'flex-start' }}>
              <p className="digest-line">
                <span className="cat">{entry.category}</span>
                {entry.content}
              </p>
              <span className="row" style={{ gap: 'var(--sp-1)', flexShrink: 0 }}>
                <button className="icon" title="确认这条理解" onClick={() => sendFeedback(entry, true)}><Check /></button>
                <button className="icon" title="纠正这条理解" onClick={() => sendFeedback(entry, false)}><Cross /></button>
              </span>
            </div>
          ))}
        </div>
      )}

      {filter === 'all' && materials.length > 0 && (
        <button
          className="narrative-boundary"
          onClick={() => setInsertTarget({ position: 'start', description: '放在项目开头' })}
        >
          <span>＋</span> 从照片之前讲起
        </button>
      )}

      <div className="timeline-blocks">
        {blocks.map((block) => block.type === 'materials' ? (
          <section key={block.key}>
            <div className="date-eyebrow">{block.date}</div>
            <div className="grid">
              {block.materials.map((material) => (
                <div
                  className={`timeline-card-shell${dropTarget?.anchorId === material.id ? ` drop-${dropTarget.position}` : ''}`}
                  data-drop-material-id={material.id}
                  data-drop-layout="grid"
                  key={material.id}
                >
                  <Link to={`/projects/${projectId}/materials/${material.id}`}>
                    <div className={`thumb ${material.narration_count > 0 ? 'narrated' : ''} ${material.skipped ? 'skipped' : ''}`}>
                      {material.kind === 'photo' ? (
                        <img src={`/api/materials/${material.id}/file?size=thumb`} loading="lazy" alt={material.filename} />
                      ) : (
                        <div className="txt">{material.preview || material.filename}</div>
                      )}
                      {material.narration_count > 0 && <span className="badge">{material.narration_count}</span>}
                      {material.important && <span className="badge star-badge">★</span>}
                      {!material.time_reliable && material.kind === 'photo' && <span className="badge uncertain-badge">时间?</span>}
                    </div>
                  </Link>
                  {filter === 'all' && placementButtons(material)}
                </div>
              ))}
            </div>
          </section>
        ) : (
          <article
            className={`narrative-node-shell${draggingId === block.material.id ? ' dragging' : ''}${dropTarget?.anchorId === block.material.id ? ` drop-${dropTarget.position}` : ''}`}
            data-drop-material-id={block.material.id}
            data-drop-layout="narrative"
            key={block.key}
          >
            <Link
              className={`narrative-node ${block.material.narration_count > 0 ? 'narrated' : ''}`}
              to={`/projects/${projectId}/materials/${block.material.id}`}
            >
              <span className="narrative-node-kind">纯文字讲述 · {block.material.filename}</span>
              <h2>{narrativeTitle(block.material)}</h2>
              <p>
                {block.material.preview
                  ? block.material.preview.slice(0, 180)
                  : '还没有开始。进入后说下第一句话，AI 会直接回应。'}
              </p>
              <span className="narrative-node-state">
                {block.material.narration_count > 0 ? `${block.material.narration_count} 段讲述` : '等待第一段讲述'}
              </span>
            </Link>
            {filter === 'all' && (
              <div className="narrative-node-actions">
                {placementButtons(block.material)}
                <span className="spacer" />
                <button
                  className="quiet narrative-drag-handle"
                  title="按住并拖到任意材料前后"
                  aria-label={`拖动「${narrativeTitle(block.material)}」调整位置`}
                  onPointerDown={(event) => startDragging(event, block.material)}
                  onPointerMove={updateDragging}
                  onPointerUp={finishDragging}
                  onPointerCancel={cancelDragging}
                >
                  <span aria-hidden>⠿</span> 拖动
                </button>
                <button
                  className="quiet"
                  disabled={materials[0]?.id === block.material.id}
                  onClick={() => moveNarrative(block.material, -1)}
                >
                  上移
                </button>
                <button
                  className="quiet"
                  disabled={materials[materials.length - 1]?.id === block.material.id}
                  onClick={() => moveNarrative(block.material, 1)}
                >
                  下移
                </button>
              </div>
            )}
          </article>
        ))}
      </div>

      {filter === 'all' && materials.length > 0 && (
        <button
          className="narrative-boundary end-boundary"
          onClick={() => setInsertTarget({ position: 'end', description: '放在项目结尾' })}
        >
          <span>＋</span> 在结尾补一段讲述
        </button>
      )}

      {materials.length === 0 && (
        <div className="empty-project">
          <p className="empty-prose">故事可以从照片开始，也可以先从一段话开始。</p>
          <div className="row wrap" style={{ justifyContent: 'center' }}>
            <button className="primary" onClick={() => fileInput.current?.click()}>导入照片</button>
            <button onClick={() => setInsertTarget({ position: 'start', description: '作为项目的第一段' })}>
              开始纯文字讲述
            </button>
          </div>
        </div>
      )}

      {insertTarget && (
        <div
          className="narrative-picker-layer"
          role="presentation"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target && !creatingNarrative) setInsertTarget(null)
          }}
        >
          <section className="narrative-picker" role="dialog" aria-modal="true" aria-labelledby="narrative-picker-title">
            <div className="row spread">
              <div>
                <div className="form-label">{insertTarget.description}</div>
                <h2 id="narrative-picker-title">这段想从哪里讲起？</h2>
              </div>
              <button className="icon" title="关闭" disabled={creatingNarrative} onClick={() => setInsertTarget(null)}>×</button>
            </div>
            <p className="dim">这里只选择一个起点，不需要预先写正文。创建后，你的第一句话会直接发给 AI。</p>
            <div className="narrative-prompt-list">
              {NARRATIVE_PROMPTS.map((prompt) => (
                <button key={prompt.kind} disabled={creatingNarrative} onClick={() => createNarrative(prompt.kind)}>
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
          aria-hidden
        >
          {narrativeTitle(materials.find((material) => material.id === draggingId)!)}
        </div>
      )}
    </div>
  )
}
