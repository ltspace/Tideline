import { useState } from 'react'
import { currentTheme, toggleTheme } from '../theme'
import { Moon, Sun } from './icons'

/** 顶栏主题切换：浅色显月亮（点击去深色），深色显太阳 */
export default function ThemeToggle() {
  const [theme, setTheme] = useState(currentTheme())
  return (
    <button
      className="icon theme-toggle"
      title={theme === 'dark' ? '切换到浅色' : '切换到深色'}
      onClick={() => setTheme(toggleTheme())}
    >
      {theme === 'dark' ? <Sun /> : <Moon />}
    </button>
  )
}
