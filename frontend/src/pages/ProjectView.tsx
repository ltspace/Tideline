import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { confirmDialog, promptDialog } from '../components/Dialog'
import { Check, Cross } from '../components/icons'
import MoreMenu, { ThemeMenuItem } from '../components/MoreMenu'
import { useStuck } from '../hooks/useStuck'
import type { DigestEntry, Material, Project } from '../types'

export default function ProjectView() {
  const { projectId } = useParams()
  const nav = useNavigate()
  const [project, setProject] = useState<Project | null>(null)
  const [materials, setMaterials] = useState<Material[]>([])
  const [digest, setDigest] = useState<DigestEntry[]>([])
  const [showDigest, setShowDigest] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [filter, setFilter] = useState<'all' | 'unnarrated' | 'important'>('all')
  const [addingText, setAddingText] = useState(false)
  const [textDraft, setTextDraft] = useState('')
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
    // 纠正会触发后台纪要重算，稍等片刻再刷新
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
    // 重建在后台跑（逐批 LLM 调用），稍等再刷新一次
    setTimeout(async () => {
      setDigest(await api.get<DigestEntry[]>(`/api/projects/${projectId}/digest`))
    }, 6000)
  }

  async function addText(e: React.FormEvent) {
    e.preventDefault()
    if (!textDraft.trim()) return
    await api.post(`/api/projects/${projectId}/texts`, { text: textDraft.trim() })
    setTextDraft('')
    setAddingText(false)
    reload()
  }

  const visible = materials.filter((m) =>
    filter === 'unnarrated' ? m.narration_count === 0 && !m.skipped
    : filter === 'important' ? m.important
    : true,
  )
  const dateOf = (m: Material) => (m.taken_at ? m.taken_at.slice(0, 10) : '未定时间')
  const groups: [string, Material[]][] = []
  for (const m of visible) {
    const d = dateOf(m)
    const last = groups[groups.length - 1]
    if (last && last[0] === d) last[1].push(m)
    else groups.push([d, [m]])
  }

  return (
    <div>
      <div ref={sentinel} style={{ height: 1 }} aria-hidden />
      <div className={`topbar${stuck ? ' stuck' : ''}`}>
        <Link to="/" className="back">‹ 全部项目</Link>
        <span className="bar-title">{project?.name}</span>
        <span className="spacer" />
        <button className="primary" disabled={uploading} onClick={() => fileInput.current?.click()}>
          {uploading ? '上传中…' : '导入照片'}
        </button>
        <MoreMenu title="这个项目的更多操作">
          <button onClick={() => setAddingText(!addingText)}>{addingText ? '收起添加文字' : '添加文字'}</button>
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

      {addingText && (
        <form onSubmit={addText} className="card panel-in stack-2" style={{ marginBottom: 'var(--sp-3)' }}>
          <textarea
            placeholder="粘贴一段当时的文字：日记、聊天记录、随手记的话"
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            autoFocus
          />
          <button className="primary" type="submit" style={{ alignSelf: 'flex-start' }}>保存为材料</button>
        </form>
      )}

      <div className="seg" style={{ margin: 'var(--sp-3) 0' }}>
        {([
          ['all', '全部', materials.length],
          ['unnarrated', '未讲述', materials.filter((m) => m.narration_count === 0 && !m.skipped).length],
          ['important', '重要', materials.filter((m) => m.important).length],
        ] as const).map(([k, label, n]) => (
          <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>
            {label} {n}
          </button>
        ))}
      </div>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => upload(e.target.files)}
      />

      {showDigest && (
        <div className="card panel-in" style={{ marginBottom: 'var(--sp-4)' }}>
          {digest.length === 0 && <p className="dim">纪要还是空的。讲述几张照片后会自动生成。</p>}
          {digest.map((d) => (
            <div key={d.id} className="row spread" style={{ margin: 'var(--sp-2) 0', alignItems: 'flex-start' }}>
              <p className="digest-line">
                <span className="cat">{d.category}</span>
                {d.content}
              </p>
              <span className="row" style={{ gap: 'var(--sp-1)', flexShrink: 0 }}>
                <button className="icon" title="确认这条理解" onClick={() => sendFeedback(d, true)}><Check /></button>
                <button className="icon" title="纠正这条理解" onClick={() => sendFeedback(d, false)}><Cross /></button>
              </span>
            </div>
          ))}
        </div>
      )}

      {groups.map(([date, ms]) => (
        <section key={date} style={{ marginBottom: 'var(--sp-5)' }}>
          <div className="date-eyebrow">{date}</div>
          <div className="grid">
            {ms.map((m) => (
              <Link key={m.id} to={`/projects/${projectId}/materials/${m.id}`}>
                <div className={`thumb ${m.narration_count > 0 ? 'narrated' : ''} ${m.skipped ? 'skipped' : ''}`}>
                  {m.kind === 'photo' ? (
                    <img src={`/api/materials/${m.id}/file?size=thumb`} loading="lazy" alt={m.filename} />
                  ) : (
                    <div className="txt">{m.text_content.slice(0, 60) || m.filename}</div>
                  )}
                  {m.narration_count > 0 && <span className="badge">{m.narration_count}</span>}
                  {m.important && <span className="badge" style={{ right: 'auto', left: 6, color: '#d9b96a' }}>★</span>}
                  {!m.time_reliable && <span className="badge" style={{ top: 'auto', bottom: 6 }}>时间?</span>}
                </div>
              </Link>
            ))}
          </div>
        </section>
      ))}

      {materials.length === 0 && (
        <p className="empty-prose">还没有材料，先导入照片。</p>
      )}
    </div>
  )
}
