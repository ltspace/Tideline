/** 手绘图标集：统一 viewBox 20、stroke 1.5、currentColor。
 *  取代散落的字形与符号，保持线宽与光学基线一致。 */

function Svg({
  children,
  filled = false,
  size = 18,
}: {
  children: React.ReactNode
  filled?: boolean
  size?: number
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

/** 潮痕品牌标：三道水平潮线与一枚打捞回来的金色记忆节点（零渐变） */
export const TidelineMark = ({ size = 20 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 20 20"
    fill="none"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path
      d="M2.5 5.5c1.8-1.2 3.6-1.2 5.4 0s3.6 1.2 5.4 0c1.4-.9 2.8-.9 4.2 0"
      stroke="var(--accent)"
      strokeWidth="1.5"
      opacity="0.55"
    />
    <path
      d="M2.5 10c1.8-1.2 3.6-1.2 5.4 0s3.6 1.2 5.4 0c1.4-.9 2.8-.9 4.2 0"
      stroke="var(--accent)"
      strokeWidth="1.6"
    />
    <path
      d="M2.5 14.5c1.8-1.1 3.6-1.1 5.4 0 1.3.8 2.6.8 3.9 0"
      stroke="currentColor"
      strokeWidth="1.5"
    />
    <circle cx="15.4" cy="14.5" r="1.45" fill="var(--gold)" />
  </svg>
)

export const ChevronLeft = () => (
  <Svg><path d="M12 4.5 6.5 10l5.5 5.5" /></Svg>
)

export const ChevronRight = () => (
  <Svg><path d="m8 4.5 5.5 5.5L8 15.5" /></Svg>
)

export const Dots = () => (
  <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <circle cx="4" cy="10" r="1.5" />
    <circle cx="10" cy="10" r="1.5" />
    <circle cx="16" cy="10" r="1.5" />
  </svg>
)

const STAR_PATH = 'M10 2.6l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 7.9l5-.7z'

export const Star = ({ filled = false, size = 16 }: { filled?: boolean; size?: number }) => (
  <Svg filled={filled} size={size}><path d={STAR_PATH} /></Svg>
)

export const Check = () => (
  <Svg size={16}><path d="m4 10.5 4 4 8-9" /></Svg>
)

export const Cross = () => (
  <Svg size={16}><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" /></Svg>
)

export const Sun = () => (
  <Svg size={16}>
    <circle cx="10" cy="10" r="3.4" />
    <path d="M10 2.2v1.8M10 16v1.8M2.2 10H4M16 10h1.8M4.5 4.5l1.3 1.3M14.2 14.2l1.3 1.3M15.5 4.5l-1.3 1.3M5.8 14.2l-1.3 1.3" />
  </Svg>
)

export const Moon = () => (
  <Svg size={16}><path d="M16.2 12.1A6.8 6.8 0 0 1 7.9 3.8a6.8 6.8 0 1 0 8.3 8.3z" /></Svg>
)

export const Plus = () => (
  <Svg size={16}><path d="M10 4.5v11M4.5 10h11" /></Svg>
)

export const ArchiveGrid = () => (
  <Svg size={16}>
    <rect x="3" y="3.5" width="5.5" height="5.5" rx="1.2" />
    <rect x="11.5" y="3.5" width="5.5" height="5.5" rx="1.2" />
    <rect x="3" y="11.5" width="5.5" height="5.5" rx="1.2" />
    <rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1.2" />
  </Svg>
)

export const Sliders = () => (
  <Svg size={16}>
    <path d="M3.5 6h13M3.5 14h13" />
    <circle cx="7.5" cy="6" r="1.8" fill="var(--ground)" />
    <circle cx="12.5" cy="14" r="1.8" fill="var(--ground)" />
  </Svg>
)

export const FolderBook = () => (
  <Svg size={16}>
    <path d="M4.5 3.5h8.5a2 2 0 0 1 2 2v11H6a1.5 1.5 0 0 0-1.5 1.5V3.5z" />
    <path d="M4.5 15h10.5" />
  </Svg>
)

export const MenuBars = () => (
  <Svg size={18}>
    <path d="M3.5 6h13M3.5 10h13M3.5 14h13" />
  </Svg>
)

export const UploadPhoto = () => (
  <Svg size={16}>
    <path d="M10 13V4.5m0 0-3 3m3-3 3 3" />
    <path d="M4 13.5v1.5a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-1.5" />
  </Svg>
)

export const TextNote = () => (
  <Svg size={16}>
    <path d="M4 5.5h12M4 10h9M4 14.5h6.5" />
  </Svg>
)

export const SidebarPanel = () => (
  <Svg size={16}>
    <rect x="3" y="3.5" width="14" height="13" rx="1.8" />
    <path d="M12.2 3.5v13" />
  </Svg>
)

export const Grip = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <circle cx="5.5" cy="4.2" r="1.15" />
    <circle cx="10.5" cy="4.2" r="1.15" />
    <circle cx="5.5" cy="8" r="1.15" />
    <circle cx="10.5" cy="8" r="1.15" />
    <circle cx="5.5" cy="11.8" r="1.15" />
    <circle cx="10.5" cy="11.8" r="1.15" />
  </svg>
)

export const LogOut = () => (
  <Svg size={16}>
    <path d="M8.5 3.5H5a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 5 16.5h3.5" />
    <path d="M12.5 13 16 10l-3.5-3M16 10H8" />
  </Svg>
)
