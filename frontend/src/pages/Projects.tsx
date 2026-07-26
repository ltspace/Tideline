import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { Plus } from '../components/icons'
import ThemeToggle from '../components/ThemeToggle'
import { useStuck } from '../hooks/useStuck'
import type { Project } from '../types'

/* 首页：题记 + 项目卡片（小缩略图）+ 新建入口。文案朴实直白，不端腔调。 */

/** 绝对日期，不用"5 天前"。 */
function fmtDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.getFullYear() === new Date().getFullYear()
    ? `${d.getMonth() + 1} 月 ${d.getDate()} 日`
    : `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`
}

const plaqueTitle = (n: number) => (n === 0 ? '还没有项目。' : `${n} 个项目`)

function plaqueSub(n: number, total: number, told: number, last?: string) {
  if (n === 0) return '新建一个开始。'
  if (told === 0) return `共 ${total} 张照片，还没讲述。`
  const when = last ? `上次讲述 ${fmtDate(last)}。` : ''
  return `共 ${total} 张照片，已讲述 ${told} 张。${when}`
}

function stateLine(p: Project) {
  if (p.material_count === 0) return '还没有照片'
  if (p.narrated_count === 0) return `${p.material_count} 张照片，还没讲述`
  if (p.narrated_count >= p.material_count) return `${p.material_count} 张照片，已全部讲述`
  return `${p.material_count} 张照片，已讲述 ${p.narrated_count} 张`
}

const pct = (p: Project) =>
  p.material_count ? Math.round((p.narrated_count / p.material_count) * 100) : 0

function NewFrame({ onDone, onCancel }: { onDone: (p: Project) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [timeRange, setTimeRange] = useState('')
  const [background, setBackground] = useState('')

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    const p = await api.post<Project>('/api/projects', {
      name: name.trim(),
      time_range: timeRange,
      background,
    })
    onDone(p)
  }

  return (
    <form
      className="new-frame panel-in"
      onSubmit={create}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
    >
      {/* 名字输入即项目名实样：同一字体、同一字号 */}
      <input
        className="name-input"
        autoFocus
        placeholder="项目名称（如：2026 五一・日本）"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <input
        placeholder="时间范围（可选，如 2026-04-30 – 05-06）"
        value={timeRange}
        onChange={(e) => setTimeRange(e.target.value)}
      />
      <textarea
        placeholder="简短背景（可选）"
        value={background}
        onChange={(e) => setBackground(e.target.value)}
      />
      <div className="row end">
        <button type="button" className="quiet" onClick={onCancel}>取消</button>
        <button type="submit" className="primary" disabled={!name.trim()}>创建</button>
      </div>
    </form>
  )
}

export default function Projects() {
  const [projects, setProjects] = useState<Project[]>([])
  const [loaded, setLoaded] = useState(false) // 避免闪一下「档案室是空的」
  const [creating, setCreating] = useState(false)
  const { stuck, sentinel } = useStuck()

  useEffect(() => {
    api.get<Project[]>('/api/projects')
      .then(setProjects)
      .catch(() => {})
      .finally(() => setLoaded(true))
  }, [])

  const total = projects.reduce((s, p) => s + p.material_count, 0)
  const told = projects.reduce((s, p) => s + p.narrated_count, 0)
  const last = projects
    .map((p) => p.last_narrated_at)
    .filter((t): t is string => !!t)
    .sort()
    .at(-1)

  return (
    <div>
      <div ref={sentinel} style={{ height: 1 }} aria-hidden />
      <div className={`topbar${stuck ? ' stuck' : ''}`}>
        <h1 className="home-mark">潮痕</h1>
        <span className="spacer" />
        <button className="quiet" onClick={() => setCreating(true)}>新建</button>
        <ThemeToggle />
      </div>

      {/* 题记：两行朴素的概况 */}
      <header className="hall-plaque">
        {loaded && (
          <>
            <p className="line1">{plaqueTitle(projects.length)}</p>
            <p className="line2">{plaqueSub(projects.length, total, told, last)}</p>
          </>
        )}
      </header>
      <hr className="tideline hall-tideline" />

      <ul className="wall">
        {projects.map((p, i) => (
          <li key={p.id}>
            <Link
              to={`/projects/${p.id}`}
              className="card memory-card"
              style={{ '--i': i } as React.CSSProperties}
            >
              <div className="mc-thumb">
                {p.cover_material_id && (
                  <img
                    src={`/api/materials/${p.cover_material_id}/file?size=thumb`}
                    loading="lazy"
                    decoding="async"
                    alt=""
                  />
                )}
              </div>
              <div className="mc-body">
                <div className="mc-eyebrow">
                  {[p.time_range, p.location].filter(Boolean).join(' · ')}
                </div>
                <h2 className="mc-name">{p.name}</h2>
                <div className="mc-state">{stateLine(p)}</div>
              </div>
              {/* 潮痕：这段经历被讲到哪里的水位 */}
              <div className="tidemark" aria-hidden>
                <i style={{ width: `${pct(p)}%` }} />
              </div>
            </Link>
          </li>
        ))}
      </ul>

      {/* 列表尾部的新建入口 */}
      {loaded &&
        (creating ? (
          <NewFrame
            onDone={(p) => {
              setProjects([p, ...projects])
              setCreating(false)
            }}
            onCancel={() => setCreating(false)}
          />
        ) : (
          <button
            className={`new-frame${projects.length === 0 ? ' empty' : ''}`}
            onClick={() => setCreating(true)}
          >
            <Plus />
            {projects.length === 0 ? '新建第一个项目' : '新建项目'}
          </button>
        ))}

      {/* 墙尾脚注：通往服务状态控制台的安静入口 */}
      {loaded && (
        <footer className="hall-foot">
          <Link to="/console">服务状态</Link>
        </footer>
      )}
    </div>
  )
}
