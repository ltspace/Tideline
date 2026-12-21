import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { TidelineMark } from '../components/icons'
import ThemeToggle from '../components/ThemeToggle'
import { usePresence } from '../hooks/usePresence'

export default function Login() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [shownError, setShownError] = useState('')
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const errPresence = usePresence(!!error, 140)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api.post('/api/auth/login', { password })
      nav('/')
    } catch {
      const msg = '密码不对，再试一次'
      setShownError(msg)
      setError(msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-page page-in">
      <div className="login-theme">
        <ThemeToggle />
      </div>
      <section className="login-card" aria-label="档案室入口">
        <div className="login-brand">
          <TidelineMark size={28} />
          <h1 className="wordmark">潮痕</h1>
          <p className="tagline">在记忆消失以前 · 个人记忆档案室</p>
        </div>
        <hr className="login-rule" />
        <form onSubmit={submit} className="login-form">
          <div className="field-group">
            <label htmlFor="login-password">访问口令</label>
            <input
              id="login-password"
              type="password"
              placeholder="输入口令"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                if (error) setError('')
              }}
              autoFocus
            />
          </div>
          {errPresence.mounted && (
            <div className="collapse-shell" data-phase={errPresence.phase}>
              <div className="collapse-inner">
                <span className="login-error">{shownError}</span>
              </div>
            </div>
          )}
          <button className="primary login-submit" type="submit" disabled={busy}>
            {busy ? '正在进入…' : '进入档案室'}
          </button>
        </form>
      </section>
    </div>
  )
}
