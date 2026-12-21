import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { usePresence } from '../hooks/usePresence'
import type { AgyModelOption, SystemStatus } from '../types'

/* 服务状态（settings-two-column 架构）：
   左列标题与说明直接落在页底，右列承载结构化键值表与全量 AGY 模型热切换控件。 */

const PROVIDER_LABEL: Record<string, string> = {
  bridge: '桥接通道（转发至远端 Antigravity 主机）',
  agy: '本机 Antigravity CLI（agy）',
  agy_cli: '本机 Antigravity CLI（agy）',
  echo: '开发占位（不调用 AI）',
  auto: '自动选择（Antigravity CLI 优先）',
}

const fmtSize = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

function groupModels(models: AgyModelOption[]): Array<[string, AgyModelOption[]]> {
  const map = new Map<string, AgyModelOption[]>()
  for (const m of models) {
    const key = m.group || '其他模型'
    const list = map.get(key)
    if (list) list.push(m)
    else map.set(key, [m])
  }
  return Array.from(map.entries())
}

function modelLabel(models: AgyModelOption[], id: string): string {
  const found = models.find((m) => m.id === id)
  return found ? found.label : id
}

export default function Console() {
  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [error, setError] = useState('')
  const [shownError, setShownError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)
  const flashTimerRef = useRef<number | null>(null)
  const errorPresence = usePresence(!!error, 150)
  const savedPresence = usePresence(savedFlash, 160)

  const load = useCallback(async (refresh = false) => {
    setLoading(true)
    setError('')
    try {
      const qs = refresh ? '?refresh=true' : ''
      setStatus(await api.get<SystemStatus>(`/api/system/status${qs}`))
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setShownError(msg)
      setError(msg)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load(false)
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current)
    }
  }, [load])

  async function saveModels(responseModel: string, digestModel: string) {
    setSaving(true)
    setError('')
    try {
      const res = await api.put<{
        ok: boolean
        models: { response_model: string; digest_model: string }
      }>('/api/system/models', { response_model: responseModel, digest_model: digestModel })
      setStatus((s) => (s ? { ...s, models: res.models } : s))
      setSavedFlash(true)
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current)
      flashTimerRef.current = window.setTimeout(() => setSavedFlash(false), 1800)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setShownError(msg)
      setError(msg)
    } finally {
      setSaving(false)
    }
  }

  const bridge = status?.bridge
  const agy = status?.agy
  const grouped = useMemo(() => groupModels(agy?.models ?? []), [agy?.models])
  const selectedResp = status?.models.response_model ?? ''
  const selectedDigest = status?.models.digest_model ?? ''
  const hasCustom = !!selectedResp || !!selectedDigest
  const defaultRespLabel = agy ? modelLabel(agy.models, agy.default_response_model) : ''
  const defaultDigestLabel = agy ? modelLabel(agy.models, agy.default_digest_model) : ''

  return (
    <div className="page-in screen-stack">
      <header className="screen-head">
        <div className="screen-head-copy">
          <h1>服务状态</h1>
          <p className="screen-sub">
            本机 SQLite 归档库、桥接隧道与 Antigravity CLI 模型编排
          </p>
        </div>
        <div className="head-actions">
          <button type="button" onClick={() => load(true)} disabled={loading}>
            {loading ? '检测中…' : '重新检测'}
          </button>
        </div>
      </header>

      {errorPresence.mounted && shownError && (
        <div className="collapse-shell" data-phase={errorPresence.phase}>
          <div className="collapse-inner">
            <div className="alert-banner negative">
              <span className="pill pill-negative">异常</span>
              <span>{shownError}</span>
            </div>
          </div>
        </div>
      )}

      {status && (
        <div className="settings-stack">
          <section className="settings-row">
            <div className="settings-aside">
              <h2>推理链路与归档库</h2>
              <p className="muted-text">
                照片原件、事件溯源流与结构化纪要全部保存在本地存储中；推理请求直接经 Antigravity CLI 或远端桥接隧道执行。
              </p>
            </div>

            <div className="settings-panel">
              <div className="kv-list">
                <div className="kv-row">
                  <span className="kv-key">推理通道</span>
                  <div className="kv-val">
                    <span className="pill pill-positive">运行中</span>
                    <span>{PROVIDER_LABEL[status.app.provider] ?? status.app.provider}</span>
                  </div>
                </div>

                {bridge?.configured && (
                  <div className="kv-row">
                    <span className="kv-key">远端桥接隧道</span>
                    <div className="kv-val">
                      {bridge.reachable ? (
                        <>
                          <span className="pill pill-positive">可达</span>
                          <span className="tabular">
                            往返 {bridge.latency_ms} ms · 协议 v{bridge.protocol}
                          </span>
                        </>
                      ) : (
                        <div className="kv-val-stack">
                          <div className="kv-val">
                            <span className="pill pill-negative">不可达</span>
                            <span>{bridge.error || '连接失败'}</span>
                          </div>
                          <span className="muted-text">
                            隧道或桥接主机未运行；桥接进程随宿主机登录会话存活。
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {agy && (
                  <div className="kv-row">
                    <span className="kv-key">Antigravity CLI</span>
                    <div className="kv-val-stack">
                      <div className="kv-val">
                        <span className={`pill ${agy.available ? 'pill-positive' : 'pill-negative'}`}>
                          {agy.available ? '就绪' : '不可用'}
                        </span>
                        <span className="tabular">已接入 {agy.models.length} 个 AGY 模型</span>
                      </div>
                      <span className="muted-text">{agy.detail}</span>
                    </div>
                  </div>
                )}

                <div className="kv-row">
                  <span className="kv-key">卷宗与材料</span>
                  <div className="kv-val tabular">
                    {status.app.project_count} 册卷宗 · {status.app.material_count} 份材料
                  </div>
                </div>

                <div className="kv-row">
                  <span className="kv-key">事件流与数据库</span>
                  <div className="kv-val tabular">
                    {status.app.event_count} 条事件 · {fmtSize(status.app.db_size_bytes)}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {status.app.provider !== 'echo' && agy && (
            <section className="settings-row">
              <div className="settings-aside">
                <h2>Antigravity 模型编排</h2>
                <p className="muted-text">
                  交互拆为两条独立调用：主调用细读照片并流式回应口述，后台调用从事件流增量提炼项目纪要。切换后立即对下一次调用生效。
                </p>
                <div className="settings-aside-actions">
                  {savedPresence.mounted && (
                    <span className="saved-pill" data-phase={savedPresence.phase}>
                      已更新
                    </span>
                  )}
                  {hasCustom && (
                    <button
                      type="button"
                      className="quiet"
                      disabled={saving}
                      onClick={() => saveModels('', '')}
                    >
                      恢复默认
                    </button>
                  )}
                </div>
              </div>

              <div className="settings-panel settings-form">
                <div className="model-field">
                  <div className="model-field-head">
                    <label htmlFor="select-response-model">回应模型</label>
                    <span className={`pill ${selectedResp ? 'pill-accent' : 'pill-neutral'}`}>
                      {selectedResp ? '自定义' : '默认'}
                    </span>
                  </div>
                  <p className="field-hint">主调用 · 照片视觉理解与口述流式回应</p>
                  <select
                    id="select-response-model"
                    className="console-select"
                    value={selectedResp}
                    disabled={saving}
                    onChange={(e) => saveModels(e.target.value, selectedDigest)}
                  >
                    <option value="">跟随默认（{defaultRespLabel}）</option>
                    {grouped.map(([group, items]) => (
                      <optgroup key={group} label={group}>
                        {items.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}（{m.id}）
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                <div className="model-field">
                  <div className="model-field-head">
                    <label htmlFor="select-digest-model">纪要模型</label>
                    <span className={`pill ${selectedDigest ? 'pill-accent' : 'pill-neutral'}`}>
                      {selectedDigest ? '自定义' : '默认'}
                    </span>
                  </div>
                  <p className="field-hint">后台调用 · 时间线、人物与事实增量提取</p>
                  <select
                    id="select-digest-model"
                    className="console-select"
                    value={selectedDigest}
                    disabled={saving}
                    onChange={(e) => saveModels(selectedResp, e.target.value)}
                  >
                    <option value="">跟随默认（{defaultDigestLabel}）</option>
                    {grouped.map(([group, items]) => (
                      <optgroup key={group} label={group}>
                        {items.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}（{m.id}）
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
