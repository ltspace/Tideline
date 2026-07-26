import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import ThemeToggle from '../components/ThemeToggle'
import type { Project } from '../types'

export default function Projects() {
  const [projects, setProjects] = useState<Project[]>([])
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [timeRange, setTimeRange] = useState('')
  const [background, setBackground] = useState('')

  useEffect(() => {
    api.get<Project[]>('/api/projects').then(setProjects).catch(() => {})
  }, [])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    const p = await api.post<Project>('/api/projects', {
      name: name.trim(),
      time_range: timeRange,
      background,
    })
    setProjects([p, ...projects])
    setCreating(false)
    setName('')
    setTimeRange('')
    setBackground('')
  }

  return (
    <div>
      <div className="row spread">
        <h1>潮痕</h1>
        <div className="row" style={{ gap: 8 }}>
          <ThemeToggle />
          <button className="primary" onClick={() => setCreating(!creating)}>
            {creating ? '取消' : '新建项目'}
          </button>
        </div>
      </div>

      {creating && (
        <form onSubmit={create} className="card" style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input placeholder="项目名称（如：2026 五一・日本）" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <input placeholder="时间范围（可选）" value={timeRange} onChange={(e) => setTimeRange(e.target.value)} />
          <textarea placeholder="简短背景（可选）" value={background} onChange={(e) => setBackground(e.target.value)} />
          <button className="primary" type="submit">创建</button>
        </form>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {projects.map((p) => (
          <Link key={p.id} to={`/projects/${p.id}`} className="card project-card" style={{ display: 'block' }}>
            <div className="row spread">
              <span className="project-name">{p.name}</span>
              <span className="dim">{p.time_range}</span>
            </div>
            <div className="dim">
              {p.material_count} 份材料 · {p.narrated_count} 份已讲述
            </div>
            <div className="progress">
              <i style={{ width: `${p.material_count ? Math.round((p.narrated_count / p.material_count) * 100) : 0}%` }} />
            </div>
          </Link>
        ))}
        {projects.length === 0 && !creating && (
          <p className="dim">还没有项目。为一段不想失去的经历建一个吧。</p>
        )}
      </div>
    </div>
  )
}
