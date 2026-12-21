import { useCallback, useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { PROJECTS_CHANGED_EVENT } from '../events'
import { usePresence } from '../hooks/usePresence'
import type { Project } from '../types'
import {
  ArchiveGrid,
  Cross,
  FolderBook,
  LogOut,
  MenuBars,
  Plus,
  Sliders,
  TidelineMark,
} from './icons'
import ThemeToggle from './ThemeToggle'

export default function AppShell() {
  const location = useLocation()
  const nav = useNavigate()
  const [projects, setProjects] = useState<Project[]>([])
  const [authEnabled, setAuthEnabled] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawerPresence = usePresence(drawerOpen, 180)

  const loadProjects = useCallback(() => {
    api.get<Project[]>('/api/projects').then(setProjects).catch(() => {})
  }, [])

  useEffect(() => {
    loadProjects()
    api
      .get<{ ok: boolean; auth_enabled?: boolean }>('/api/health')
      .then((res) => setAuthEnabled(!!res.auth_enabled))
      .catch(() => {})
  }, [loadProjects])

  useEffect(() => {
    window.addEventListener(PROJECTS_CHANGED_EVENT, loadProjects)
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, loadProjects)
  }, [loadProjects])

  useEffect(() => {
    setDrawerOpen(false)
  }, [location.pathname, location.search])

  useEffect(() => {
    if (!drawerOpen) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        setDrawerOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen])

  async function handleLogout() {
    try {
      await api.post('/api/auth/logout')
    } finally {
      nav('/login', { replace: true })
    }
  }

  const isHome = location.pathname === '/'
  const isConsole = location.pathname.startsWith('/console')

  function isProjectActive(id: number) {
    return (
      location.pathname === `/projects/${id}` ||
      location.pathname.startsWith(`/projects/${id}/`)
    )
  }

  const navBody = (
    <>
      <nav aria-label="主导航" className="nav-group">
        <Link
          to="/"
          className="nav-item"
          aria-current={isHome ? 'page' : undefined}
        >
          <ArchiveGrid />
          <span>档案总览</span>
        </Link>
        <Link
          to="/console"
          className="nav-item"
          aria-current={isConsole ? 'page' : undefined}
        >
          <Sliders />
          <span>服务状态</span>
        </Link>
      </nav>

      <div className="sidebar-section">
        <div className="sidebar-section-head">
          <span className="sidebar-heading">记忆卷宗</span>
          <Link
            to="/?new=1"
            className="sidebar-add"
            title="新建卷宗"
            aria-label="新建卷宗"
          >
            <Plus />
          </Link>
        </div>
        <ul className="sidebar-projects">
          {projects.length === 0 ? (
            <li className="sidebar-empty">尚无卷宗</li>
          ) : (
            projects.map((p) => (
              <li key={p.id}>
                <Link
                  to={`/projects/${p.id}`}
                  className="nav-item project-nav-item"
                  aria-current={isProjectActive(p.id) ? 'page' : undefined}
                  title={p.name}
                >
                  <FolderBook />
                  <span className="nav-item-label">{p.name}</span>
                  <span className="sidebar-count tabular">
                    {p.narrated_count}/{p.material_count}
                  </span>
                </Link>
              </li>
            ))
          )}
        </ul>
      </div>

      <div className="sidebar-footer">
        <ThemeToggle showLabel />
        {authEnabled && (
          <button
            type="button"
            className="sidebar-util-btn"
            onClick={handleLogout}
          >
            <LogOut />
            <span className="sidebar-util-label">退出登录</span>
          </button>
        )}
      </div>
    </>
  )

  return (
    <div className="app-shell">
      <header className="mobile-topbar">
        <button
          type="button"
          className="icon"
          aria-label="打开导航菜单"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen(true)}
        >
          <MenuBars />
        </button>
        <Link to="/" className="mobile-brand">
          <TidelineMark size={18} />
          <span>潮痕</span>
        </Link>
        <span className="spacer" />
        <ThemeToggle />
      </header>

      <aside className="app-sidebar" aria-label="档案室边栏">
        <Link to="/" className="brand-link">
          <TidelineMark size={22} />
          <span className="brand-copy">
            <span className="brand-name">潮痕</span>
            <span className="brand-scope">个人记忆档案室</span>
          </span>
        </Link>
        {navBody}
      </aside>

      {drawerPresence.mounted && (
        <div
          className="mobile-drawer-layer"
          data-phase={drawerPresence.phase}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false)
          }}
        >
          <aside
            className="mobile-drawer"
            data-phase={drawerPresence.phase}
            aria-label="移动导航抽屉"
          >
            <div className="mobile-drawer-head">
              <Link to="/" className="brand-link">
                <TidelineMark size={20} />
                <span className="brand-copy">
                  <span className="brand-name">潮痕</span>
                  <span className="brand-scope">个人记忆档案室</span>
                </span>
              </Link>
              <button
                type="button"
                className="icon"
                aria-label="关闭导航菜单"
                onClick={() => setDrawerOpen(false)}
              >
                <Cross />
              </button>
            </div>
            {navBody}
          </aside>
        </div>
      )}

      <main className="app-canvas">
        <div className="canvas-inner">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
