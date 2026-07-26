import { useEffect, useRef, useState } from 'react'

/** 顶栏滚动行为：顶到顶部时透明，内容滚到下面才浮出材质和发丝线。
 *  用一个 1px 哨兵 + IntersectionObserver，哨兵放在 topbar 前面。 */
export function useStuck() {
  const [stuck, setStuck] = useState(false)
  const sentinel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return { stuck, sentinel }
}
