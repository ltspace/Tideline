/** 手绘图标集：统一 viewBox 20、stroke 1.5、currentColor。
 *  取代散落的 ☾☀ ★☆ ✓✗ 字形（笔画粗细和基线各不相同，来自不同字体家族）。 */

function Svg({ children, filled = false }: { children: React.ReactNode; filled?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  )
}

export const ChevronLeft = () => (
  <Svg><path d="M12 4.5 6.5 10l5.5 5.5" /></Svg>
)

export const ChevronRight = () => (
  <Svg><path d="m8 4.5 5.5 5.5L8 15.5" /></Svg>
)

export const Dots = () => (
  <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
    <circle cx="4" cy="10" r="1.6" />
    <circle cx="10" cy="10" r="1.6" />
    <circle cx="16" cy="10" r="1.6" />
  </svg>
)

const STAR_PATH = 'M10 2.6l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 7.9l5-.7z'

export const Star = ({ filled = false }: { filled?: boolean }) => (
  <Svg filled={filled}><path d={STAR_PATH} /></Svg>
)

export const Check = () => (
  <Svg><path d="m4 10.5 4 4 8-9" /></Svg>
)

export const Cross = () => (
  <Svg><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" /></Svg>
)

export const Sun = () => (
  <Svg>
    <circle cx="10" cy="10" r="3.6" />
    <path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M15.7 4.3l-1.4 1.4M5.7 14.3l-1.4 1.4" />
  </Svg>
)

export const Moon = () => (
  <Svg><path d="M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7z" /></Svg>
)

export const Plus = () => (
  <Svg><path d="M10 4.5v11M4.5 10h11" /></Svg>
)
