import { useLayoutEffect, useRef } from 'react'
import { prefersReducedMotion } from './usePresence'

/** 轻量 FLIP 布局过渡：监听容器内带 data-flip-id 的子元素位置变化，
 *  在过滤切换、节点上移/下移后用 Web Animations API 平滑归位。
 *  不引入第三方动画库；拖拽中或 reduced-motion 下自动跳过。 */
export function useFlip<T extends HTMLElement>(
  deps: readonly unknown[],
  disabled = false,
) {
  const containerRef = useRef<T>(null)
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map())
  const depsKey = deps.map((d) => String(d)).join('|')

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return

    const els = container.querySelectorAll<HTMLElement>('[data-flip-id]')
    const nextRects = new Map<string, DOMRect>()
    els.forEach((el) => {
      const id = el.dataset.flipId
      if (id) nextRects.set(id, el.getBoundingClientRect())
    })

    const prevRects = prevRectsRef.current
    if (!disabled && !prefersReducedMotion() && prevRects.size > 0) {
      els.forEach((el) => {
        const id = el.dataset.flipId
        if (!id) return
        const prev = prevRects.get(id)
        const next = nextRects.get(id)
        if (!prev || !next) return
        const dx = prev.left - next.left
        const dy = prev.top - next.top
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          el.animate(
            [
              { transform: `translate(${dx}px, ${dy}px)` },
              { transform: 'none' },
            ],
            {
              duration: 220,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            },
          )
        }
      })
    }

    prevRectsRef.current = nextRects
  }, [depsKey, disabled])

  return containerRef
}
