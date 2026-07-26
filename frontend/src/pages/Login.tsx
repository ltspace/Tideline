import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import ThemeToggle from '../components/ThemeToggle'

export default function Login() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const nav = useNavigate()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    try {
      await api.post('/api/auth/login', { password })
      nav('/')
    } catch {
      setError('密码不对，再试一次')
    }
  }

  return (
    <div className="login-hero">
      <div className="login-theme"><ThemeToggle /></div>
      <h1 className="wordmark">潮痕</h1>
      <hr className="tideline" />
      <p className="tagline">在记忆消失以前。</p>
      <form onSubmit={submit}>
        <input
          type="password"
          placeholder="密码"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoFocus
        />
        {error && <span style={{ color: 'var(--danger)', fontSize: 'var(--fs-footnote)' }}>{error}</span>}
        <button className="primary" type="submit">进入档案室</button>
      </form>
    </div>
  )
}
