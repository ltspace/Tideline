import { useId, useRef, useState } from 'react'
import { currentTheme, toggleTheme } from '../theme'

/** ··· 溢出菜单：把次要操作收进二级栏，保持一级界面安静。
 *  原生 Popover：顶层渲染、点外部/Esc 关闭、焦点归还都是免费的；
 *  同一个节点，桌面渲染为锚定下拉，手机渲染为底部 sheet（见 .menu 的媒体查询）。 */
export default function MoreMenu({ title = '更多操作', children }: { title?: string; children: React.ReactNode }) {
  const id = useId()
  const pop = useRef<HTMLDivElement>(null)
  return (
    <>
      <button className="icon" popoverTarget={id} aria-label={title} title={title}>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden>
          <circle cx="3.5" cy="9" r="1.5" />
          <circle cx="9" cy="9" r="1.5" />
          <circle cx="14.5" cy="9" r="1.5" />
        </svg>
      </button>
      <div
        id={id}
        ref={pop}
        popover="auto"
        className="menu"
        role="menu"
        onClick={(e) => {
          // 选中任意菜单项即收起
          if ((e.target as HTMLElement).closest('button')) pop.current?.hidePopover()
        }}
      >
        {children}
      </div>
    </>
  )
}

/** 菜单里的主题行：深色外观（带勾选态） */
export function ThemeMenuItem() {
  const [theme, setTheme] = useState(currentTheme())
  return (
    <button onClick={() => setTheme(toggleTheme())}>
      深色外观
      {theme === 'dark' && <span className="check">✓</span>}
    </button>
  )
}
