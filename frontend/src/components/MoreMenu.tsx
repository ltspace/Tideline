import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePresence } from '../hooks/usePresence'
import { currentTheme, toggleTheme } from '../theme'
import { Check, Dots } from './icons'

/** ··· 溢出菜单：把次要操作收进二级栏，保持一级界面安静。
 *  菜单 portal 到 body，桌面渲染为右上角下拉，手机渲染为底部 sheet。
 *  不使用原生 Popover：部分 Android Chromium 打开 top-layer 时会发生整页缩放、
 *  图片合成层丢失且菜单本体不可见。 */
export default function MoreMenu({ title = '更多操作', children }: { title?: string; children: React.ReactNode }) {
  const id = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const { mounted, phase } = usePresence(open, 160)

  function close() {
    setOpen(false)
    requestAnimationFrame(() => buttonRef.current?.focus())
  }

  useEffect(() => {
    if (!open) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus())
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  return (
    <>
      <button
        ref={buttonRef}
        className="icon"
        aria-label={title}
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <Dots />
      </button>
      {mounted &&
        createPortal(
          <div
            className="menu-layer"
            data-phase={phase}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) close()
            }}
          >
            <div
              id={id}
              ref={menuRef}
              className="menu"
              data-phase={phase}
              role="menu"
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('button')) close()
              }}
            >
              {children}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}

/** 菜单里的主题行：深色外观（带勾选态） */
export function ThemeMenuItem() {
  const [theme, setTheme] = useState(currentTheme())
  return (
    <button onClick={() => setTheme(toggleTheme())}>
      深色外观
      {theme === 'dark' && <span className="check"><Check /></span>}
    </button>
  )
}
