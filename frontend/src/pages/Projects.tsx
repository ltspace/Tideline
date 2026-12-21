import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { notifyProjectsChanged } from '../events'
import { Plus } from '../components/icons'
import { usePresence } from '../hooks/usePresence'
import type { Project } from '../types'

/* 档案总览（editorial-greeting 首页）：
   实时档案概况题记 + 4 格核心统计带 + 12 栏双区档案总账（左：记忆卷宗，右：记忆水位谱）。 */

function fmtDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.getFullYear() === new Date().getFullYear()
    ? `${d.getMonth() + 1} 月 ${d.getDate()} 日`
    : `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`
}

function greetingSub(n: number, total: number, told: number, last?: string) {
  if (n === 0) return '尚无归档卷宗。建立第一册后，可批量导入照片或直接从一段口述起头。'
  if (total === 0) return `已建立 ${n} 册卷宗，尚未导入照片或纯文字讲述节点。`
  const remaining = Math.max(0, total - told)
  if (told === 0) return `已归档 ${n} 册卷宗 · 共 ${total} 份材料待讲述。`
  const when = last ? ` · 最近讲述 ${fmtDate(last)}` : ''
  return remaining > 0
    ? `已归档 ${n} 册卷宗 · 共 ${total} 份材料，尚余 ${remaining} 份待讲述${when}`
    : `已归档 ${n} 册卷宗 · 全部 ${total} 份材料均已完成口述${when}`
}

function stateLine(p: Project) {
  if (p.material_count === 0) return '尚未导入材料'
  if (p.narrated_count === 0) return `${p.material_count} 份材料，待讲述`
  if (p.narrated_count >= p.material_count) return `${p.material_count} 份材料，已全部讲述`
  return `已讲述 ${p.narrated_count} / ${p.material_count} 份`
}

const ratio = (p: Project) =>
  p.material_count ? Math.min(1, p.narrated_count / p.material_count) : 0

/** 4:3 无封面接触印样占位：三条安静水平潮线（零渐变） */
function CoverPlaceholder() {
  return (
    <div className="volume-placeholder" aria-hidden="true">
      <svg
        width="36"
        height="20"
        viewBox="0 0 36 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      >
        <path d="M3 5h30" opacity="0.65" />
        <path d="M7 10h22" opacity="0.45" />
        <path d="M12 15h12" opacity="0.28" />
      </svg>
    </div>
  )
}

function NewVolumeForm({
  onDone,
  onCancel,
}: {
  onDone: (p: Project) => void
  onCancel: () => void
}) {
  const [name, setName] = useState('')
  const [timeRange, setTimeRange] = useState('')
  const [background, setBackground] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || submitting) return
    setSubmitting(true)
    try {
      const p = await api.post<Project>('/api/projects', {
        name: name.trim(),
        time_range: timeRange.trim(),
        background: background.trim(),
      })
      onDone(p)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form
      className="new-volume-panel"
      onSubmit={create}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel()
      }}
    >
      <div className="new-volume-head">
        <h2>新建记忆卷宗</h2>
        <span className="muted-text">以一段旅行、一个年份或一场经历独立成册</span>
      </div>
      <div className="new-volume-fields">
        <div className="field-group">
          <label htmlFor="new-vol-name">卷宗名称</label>
          <input
            id="new-vol-name"
            className="name-input"
            autoFocus
            placeholder="例如：2026 春・京都岚山"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="field-group">
          <label htmlFor="new-vol-time">时间范围（可选）</label>
          <input
            id="new-vol-time"
            placeholder="例如：2026-04-04 – 04-08"
            value={timeRange}
            onChange={(e) => setTimeRange(e.target.value)}
          />
        </div>
        <div className="field-group field-span-full">
          <label htmlFor="new-vol-bg">简短背景（可选）</label>
          <textarea
            id="new-vol-bg"
            rows={2}
            placeholder="写下当时的同行人、缘起或地点线索，方便后续口述时保持上下文连贯"
            value={background}
            onChange={(e) => setBackground(e.target.value)}
          />
        </div>
      </div>
      <div className="new-volume-actions">
        <button type="button" className="quiet" onClick={onCancel} disabled={submitting}>
          取消
        </button>
        <button type="submit" className="primary" disabled={!name.trim() || submitting}>
          {submitting ? '创建中…' : '创建卷宗'}
        </button>
      </div>
    </form>
  )
}

export default function Projects() {
  const [projects, setProjects] = useState<Project[]>([])
  const [loaded, setLoaded] = useState(false)
  const [creating, setCreating] = useState(false)
  const [justCreatedId, setJustCreatedId] = useState<number | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const settleTimerRef = useRef<number | null>(null)
  const createPresence = usePresence(creating, 170)

  const load = useCallback(() => {
    api
      .get<Project[]>('/api/projects')
      .then(setProjects)
      .catch(() => {})
      .finally(() => setLoaded(true))
  }, [])

  useEffect(() => {
    load()
    return () => {
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current)
    }
  }, [load])

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreating(true)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const total = projects.reduce((s, p) => s + p.material_count, 0)
  const told = projects.reduce((s, p) => s + p.narrated_count, 0)
  const remaining = Math.max(0, total - told)
  const progressPct = total > 0 ? Math.round((told / total) * 100) : 0
  const last = projects
    .map((p) => p.last_narrated_at)
    .filter((t): t is string => !!t)
    .sort()
    .at(-1)

  const recentProject = useMemo(() => {
    if (projects.length === 0) return null
    const withUnnarrated = projects.find(
      (p) => p.material_count > 0 && p.narrated_count < p.material_count,
    )
    return withUnnarrated ?? projects[0]
  }, [projects])

  const tideItems = useMemo(() => projects.slice(0, 7), [projects])

  return (
    <div className="page-in screen-stack">
      <header className="screen-head">
        <div className="screen-head-copy">
          <h1>潮痕档案室</h1>
          <p className="screen-sub">
            {loaded ? greetingSub(projects.length, total, told, last) : '正在读取本地记忆档案…'}
          </p>
        </div>
        <div className="head-actions">
          {recentProject && (
            <Link to={`/projects/${recentProject.id}`} className="btn">
              继续讲述
            </Link>
          )}
          <button
            type="button"
            className="primary"
            onClick={() => setCreating((v) => !v)}
          >
            <Plus />
            <span>新建卷宗</span>
          </button>
        </div>
      </header>

      {createPresence.mounted && (
        <div className="collapse-shell" data-phase={createPresence.phase}>
          <div className="collapse-inner">
            <NewVolumeForm
              onDone={(p) => {
                setCreating(false)
                setProjects((prev) => [p, ...prev])
                setJustCreatedId(p.id)
                notifyProjectsChanged()
                if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current)
                settleTimerRef.current = window.setTimeout(() => setJustCreatedId(null), 1400)
              }}
              onCancel={() => setCreating(false)}
            />
          </div>
        </div>
      )}

      <section className="kpi-grid" aria-label="档案室概览指标">
        <div className="kpi-tile">
          <span className="kpi-label">记忆卷宗</span>
          <span className="kpi-value tabular">{projects.length}</span>
          <span className="kpi-caption">
            {projects.length > 0 ? '按经历独立归档成册' : '等待建立首册卷宗'}
          </span>
        </div>
        <div className="kpi-tile">
          <span className="kpi-label">归档材料</span>
          <span className="kpi-value tabular">{total}</span>
          <span className="kpi-caption">照片与纯文字讲述节点</span>
        </div>
        <div className="kpi-tile">
          <span className="kpi-label">已讲述</span>
          <span className="kpi-value tabular">{told}</span>
          <span className="kpi-caption">
            {remaining > 0
              ? `尚余 ${remaining} 份待口述`
              : total > 0
                ? '当前材料已全部讲述'
                : '导入后逐份口述留存'}
          </span>
        </div>
        <div className="kpi-tile">
          <span className="kpi-label">整理进度</span>
          <span className="kpi-value tabular">{progressPct}%</span>
          <span className="kpi-caption">
            {last ? `上次讲述 ${fmtDate(last)}` : '尚未开始口述记录'}
          </span>
        </div>
      </section>

      <section className="archive-sheet" aria-label="记忆卷宗与水位谱">
        <div className="sheet-main">
          <div className="sheet-head">
            <h2>记忆卷宗</h2>
            <span className="muted-text tabular">{projects.length} 册</span>
          </div>

          {loaded && projects.length === 0 ? (
            <div className="empty-ledger">
              <p className="empty-ledger-lead">
                用一册卷宗收拢一段完整经历：导入照片并按时间轴排布，配合口述逐段追忆，系统会自动提炼人物、时间线与细节纪要。
              </p>
              <ol className="workflow-steps">
                <li>
                  <strong>建立卷宗</strong>
                  <span>定下经历名称、起止日期与简要背景，作为上下文锚点。</span>
                </li>
                <li>
                  <strong>导入照片或插入纯文字起点</strong>
                  <span>支持按拍摄时间归组，也可在照片前后补充没有影像的经过。</span>
                </li>
                <li>
                  <strong>口述对话并沉淀纪要</strong>
                  <span>每段讲述都会保留原始事件流，并可随时导出 Markdown 完整手稿。</span>
                </li>
              </ol>
              <div>
                <button type="button" className="primary" onClick={() => setCreating(true)}>
                  <Plus />
                  <span>新建第一册卷宗</span>
                </button>
              </div>
            </div>
          ) : (
            <ul className="volume-list">
              {projects.map((p) => {
                const pct = Math.round(ratio(p) * 100)
                const isComplete = p.material_count > 0 && p.narrated_count >= p.material_count
                const metaText = [p.time_range, p.location].filter(Boolean).join(' · ') || '个人记忆卷宗'
                return (
                  <li key={p.id}>
                    <Link
                      to={`/projects/${p.id}`}
                      className={`volume-row${p.id === justCreatedId ? ' is-fresh' : ''}`}
                    >
                      <div className="volume-thumb">
                        {p.cover_material_id ? (
                          <img
                            src={`/api/materials/${p.cover_material_id}/file?size=thumb`}
                            loading="lazy"
                            decoding="async"
                            alt=""
                          />
                        ) : (
                          <CoverPlaceholder />
                        )}
                      </div>
                      <div className="volume-body">
                        <h3 className="volume-title">{p.name}</h3>
                        <div className="volume-meta">
                          <span>{metaText}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular">{stateLine(p)}</span>
                        </div>
                        {p.background && <p className="volume-bg">{p.background}</p>}
                      </div>
                      <div className="volume-metrics">
                        <div className="volume-metrics-top">
                          <span className="volume-ratio tabular">
                            {p.narrated_count} / {p.material_count}
                          </span>
                          <span className={`pill ${isComplete ? 'pill-accent' : 'pill-neutral'}`}>
                            {p.material_count === 0 ? '空卷宗' : isComplete ? '已讲完' : `${pct}%`}
                          </span>
                        </div>
                        <div className="tide-mini" aria-hidden="true">
                          <span style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <aside className="sheet-side" aria-label="记忆水位谱">
          <div className="sheet-head">
            <h2>记忆水位谱</h2>
            <span className="muted-text">口述完成度</span>
          </div>

          <div className="tide-ledger-body">
            {tideItems.length === 0 ? (
              <div className="tide-empty">
                <p>建立卷宗并开始口述后，各册已讲述比例会按水位直观排布在此处。</p>
                <ul className="archive-invariants">
                  <li>
                    <span>存储方式</span>
                    <span>本地 SQLite 事件溯源</span>
                  </li>
                  <li>
                    <span>照片原件</span>
                    <span>本地媒体目录离线保存</span>
                  </li>
                  <li>
                    <span>手稿导出</span>
                    <span>随时输出完整 Markdown</span>
                  </li>
                </ul>
              </div>
            ) : (
              <ul className="tide-bars">
                {tideItems.map((p) => {
                  const pct = Math.round(ratio(p) * 100)
                  return (
                    <li key={p.id} className="tide-bar-item">
                      <Link to={`/projects/${p.id}`} className="tide-bar-link">
                        <div className="tide-bar-meta">
                          <span className="tide-bar-name">{p.name}</span>
                          <span className="tide-bar-stat tabular">
                            {p.narrated_count}/{p.material_count} · {pct}%
                          </span>
                        </div>
                        <div className="tide-track" aria-hidden="true">
                          <span className="tide-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div className="sheet-side-foot">
            <span className="muted-text">Antigravity 推理与模型编排</span>
            <Link to="/console" className="text-link">
              服务状态
            </Link>
          </div>
        </aside>
      </section>
    </div>
  )
}
