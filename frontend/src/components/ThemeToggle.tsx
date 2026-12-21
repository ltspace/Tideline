import { useState } from 'react'
import { currentTheme, toggleTheme } from '../theme'
import { Moon, Sun } from './icons'

/** 主题切换：默认渲染图标按钮；showLabel 时渲染为侧栏工具行 */
export default function ThemeToggle({ showLabel = false }: { showLabel?: boolean }) {
  const [theme, setTheme] = useState(currentTheme())
  const label = theme === 'dark' ? '切换到浅色纸面' : '切换到深色暗房'

  function handleToggle() {
    setTheme(toggleTheme())
  }

  if (showLabel) {
    return (
      <button
        type="button"
        className="sidebar-util-btn"
        title={label}
        aria-label={label}
        onClick={handleToggle}
      >
        <span key={theme} className="theme-icon-swap">
          {theme === 'dark' ? <Sun /> : <Moon />}
        </span>
        <span className="sidebar-util-label">外观主题</span>
        <span className="sidebar-util-value">{theme === 'dark' ? '深色暗房' : '浅色纸面'}</span>
      </button>
    )
  }

  return (
    <button
      type="button"
      className="icon theme-toggle"
      title={label}
      aria-label={label}
      onClick={handleToggle}
    >
      <span key={theme} className="theme-icon-swap">
        {theme === 'dark' ? <Sun /> : <Moon />}
      </span>
    </button>
  )
}
