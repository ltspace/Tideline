import { useState } from 'react'
import { currentTheme, toggleTheme } from '../theme'

/** 顶栏主题切换：☀ 浅色 / ☾ 深色 */
export default function ThemeToggle() {
  const [theme, setTheme] = useState(currentTheme())
  return (
    <button
      className="quiet theme-toggle"
      title={theme === 'dark' ? '切换到浅色' : '切换到深色'}
      onClick={() => setTheme(toggleTheme())}
    >
      {theme === 'dark' ? '☀' : '☾'}
    </button>
  )
}
