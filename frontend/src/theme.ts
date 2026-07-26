/** 主题：浅色（默认，暖纸白）/ 深色。选择存 localStorage。 */
export type Theme = 'light' | 'dark'

const KEY = 'tideline-theme'

export function currentTheme(): Theme {
  return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'
}

export function applyTheme(t: Theme): void {
  document.documentElement.dataset.theme = t
  localStorage.setItem(KEY, t)
}

export function toggleTheme(): Theme {
  const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark'
  applyTheme(next)
  return next
}
