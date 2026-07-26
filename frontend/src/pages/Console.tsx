import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import ThemeToggle from '../components/ThemeToggle'
import { useStuck } from '../hooks/useStuck'
import type { SystemStatus } from '../types'

/* 服务状态控制台：整条推理链路每一跳的状态 + 引擎热切换。
   壳页面（系统无衬线），文案朴实直白。 */

const PROVIDER_LABEL: Record<string, string> = {
  bridge: '桥接——推理经隧道转发到远端主机',
  api: '直连 Anthropic API',
  claude_cli: '本机 Claude CLI',
  echo: '开发占位（不调用 AI）',
  auto: '自动选择',
}

const ENGINE_META: Record<string, { name: string; sub: string }> = {
  claude: { name: 'Claude', sub: 'Claude 订阅 · Claude Code CLI' },
  codex: { name: 'Codex', sub: 'ChatGPT 订阅 · Codex CLI' },
}

const fmtSize = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

export default function Console() {
  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [switching, setSwitching] = useState(false)
  const { stuck, sentinel } = useStuck()

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setStatus(await api.get<SystemStatus>('/api/system/status'))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function choose(engine: string) {
    setSwitching(true)
    try {
      await api.put('/api/system/engine', { engine })
      setStatus((s) => (s ? { ...s, engine } : s))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSwitching(false)
    }
  }

  const bridge = status?.bridge
  // 空选择 = 跟随桥接主机默认引擎
  const activeEngine = status ? status.engine || bridge?.default_engine || 'claude' : ''

  return (
    <div>
      <div ref={sentinel} style={{ height: 1 }} aria-hidden />
      <div className={`topbar${stuck ? ' stuck' : ''}`}>
        <Link to="/" className="back">‹ 首页</Link>
        <span className="bar-title">服务状态</span>
        <span className="spacer" />
        <button className="quiet" onClick={load} disabled={loading}>
          {loading ? '检测中…' : '重新检测'}
        </button>
        <ThemeToggle />
      </div>

      <h1>服务状态</h1>

      {error && <div className="card console-card"><span className="status-dot bad" />{error}</div>}

      {status && (
        <div className="console">
          <section>
            <h3 className="console-title">本机服务</h3>
            <div className="card console-card">
              <div className="console-row">
                <span className="status-dot ok" />
                <span>运行中 · {PROVIDER_LABEL[status.app.provider] ?? status.app.provider}</span>
              </div>
              <div className="dim">
                {status.app.project_count} 个项目 · {status.app.material_count} 份材料 ·{' '}
                {status.app.event_count} 条事件 · 数据库 {fmtSize(status.app.db_size_bytes)}
              </div>
            </div>
          </section>

          {bridge?.configured && (
            <section>
              <h3 className="console-title">桥接链路</h3>
              <div className="card console-card">
                {bridge.reachable ? (
                  <>
                    <div className="console-row">
                      <span className="status-dot ok" />
                      <span>
                        可达 · 往返 {bridge.latency_ms} ms · 协议 v{bridge.protocol}
                      </span>
                    </div>
                    {bridge.engines === undefined && (
                      <div className="dim">对端是旧版桥接服务，看不到引擎详情，也不支持切换。</div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="console-row">
                      <span className="status-dot bad" />
                      <span>不可达</span>
                    </div>
                    <div className="dim">{bridge.error}</div>
                    <div className="dim">隧道或桥接主机没在跑；桥接主机随该电脑的登录会话存活。</div>
                  </>
                )}
              </div>
            </section>
          )}

          {bridge?.engines && (
            <section>
              <h3 className="console-title">推理引擎</h3>
              {Object.entries(ENGINE_META).map(([key, meta]) => {
                const info = bridge.engines?.[key]
                if (!info) return null
                const current = key === activeEngine
                return (
                  <div key={key} className="card console-card">
                    <div className="console-row">
                      <span className={`status-dot ${info.available ? 'ok' : 'bad'}`} />
                      <span className="engine-name">{meta.name}</span>
                      <span className="dim">{meta.sub}</span>
                      <span className="spacer" />
                      {current ? (
                        <span className="engine-current">正在使用</span>
                      ) : (
                        <button
                          className="quiet"
                          disabled={!info.available || switching}
                          onClick={() => choose(key)}
                        >
                          启用
                        </button>
                      )}
                    </div>
                    <div className="dim">{info.detail}</div>
                    {info.models && <div className="dim">{info.models}</div>}
                  </div>
                )
              })}
              <p className="dim console-note">切换立即生效，下一次回应和纪要就走新引擎。</p>
            </section>
          )}

          {!bridge?.configured && (
            <p className="dim console-note">当前模式下推理不经过桥接，没有可切换的引擎。</p>
          )}
        </div>
      )}
    </div>
  )
}
