import { useEffect, useRef, useState } from 'react'

export type PresencePhase = 'enter' | 'entered' | 'exit'

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** 声明式进出场状态机：
 *  - open true→false 时保留挂载 exitMs 毫秒并切到 'exit'，支持退场动画；
 *  - open false→true 时首帧给 'enter'，双 rAF 后切到 'entered' 确保 CSS 过渡生效；
 *  - 任意时刻反转都可立即中断并切换方向。 */
export function usePresence(
  open: boolean,
  exitMs = 160,
): { mounted: boolean; phase: PresencePhase; closing: boolean } {
  const [mounted, setMounted] = useState(open)
  const [phase, setPhase] = useState<PresencePhase>(open ? 'entered' : 'exit')
  const exitTimerRef = useRef<number | null>(null)
  const raf1Ref = useRef<number | null>(null)
  const raf2Ref = useRef<number | null>(null)

  useEffect(() => {
    const clearTimers = () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current)
        exitTimerRef.current = null
      }
      if (raf1Ref.current !== null) {
        window.cancelAnimationFrame(raf1Ref.current)
        raf1Ref.current = null
      }
      if (raf2Ref.current !== null) {
        window.cancelAnimationFrame(raf2Ref.current)
        raf2Ref.current = null
      }
    }

    clearTimers()

    if (open) {
      if (!mounted) {
        setMounted(true)
        setPhase('enter')
        raf1Ref.current = window.requestAnimationFrame(() => {
          raf2Ref.current = window.requestAnimationFrame(() => {
            setPhase('entered')
          })
        })
      } else {
        setPhase('entered')
      }
    } else if (mounted) {
      setPhase('exit')
      const wait = prefersReducedMotion() ? Math.min(80, exitMs) : exitMs
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null
        setMounted(false)
      }, wait)
    }

    return clearTimers
  }, [open, exitMs, mounted])

  return { mounted, phase, closing: phase === 'exit' }
}
