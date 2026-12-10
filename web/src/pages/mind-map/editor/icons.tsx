import type { ReactNode } from 'react'
import { IRREGULAR_SHAPES } from './model'

const PATHS: Record<string, ReactNode> = {
  circle: <circle cx="12" cy="12" r="10" />,
  sticker: (
    <>
      <path d="M15.5 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z" />
      <path d="M14 3v4a2 2 0 0 0 2 2h4" />
      <path d="M8 13h.01" />
      <path d="M16 13h.01" />
      <path d="M10 16s.8 1 2 1c1.3 0 2-1 2-1" />
    </>
  ),
  shapes: (
    <>
      <path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <circle cx="17.5" cy="17.5" r="3.5" />
    </>
  ),
  bold: <path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8" />,
  italic: (
    <>
      <line x1="19" x2="10" y1="4" y2="4" />
      <line x1="14" x2="5" y1="20" y2="20" />
      <line x1="15" x2="9" y1="4" y2="20" />
    </>
  ),
  alignLeft: (
    <>
      <line x1="21" x2="3" y1="6" y2="6" />
      <line x1="15" x2="3" y1="12" y2="12" />
      <line x1="17" x2="3" y1="18" y2="18" />
    </>
  ),
  alignCenter: (
    <>
      <line x1="21" x2="3" y1="6" y2="6" />
      <line x1="17" x2="7" y1="12" y2="12" />
      <line x1="19" x2="5" y1="18" y2="18" />
    </>
  ),
  alignRight: (
    <>
      <line x1="21" x2="3" y1="6" y2="6" />
      <line x1="21" x2="9" y1="12" y2="12" />
      <line x1="21" x2="7" y1="18" y2="18" />
    </>
  ),
  list: (
    <>
      <line x1="9" x2="21" y1="6" y2="6" />
      <line x1="9" x2="21" y1="12" y2="12" />
      <line x1="9" x2="21" y1="18" y2="18" />
      <line x1="3" x2="3.01" y1="6" y2="6" />
      <line x1="3" x2="3.01" y1="12" y2="12" />
      <line x1="3" x2="3.01" y1="18" y2="18" />
    </>
  ),
  listOrdered: (
    <>
      <line x1="10" x2="21" y1="6" y2="6" />
      <line x1="10" x2="21" y1="12" y2="12" />
      <line x1="10" x2="21" y1="18" y2="18" />
      <path d="M4 6h1v4" />
      <path d="M4 10h2" />
      <path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />
    </>
  ),
  note: (
    <>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
      <path d="M10 9H8" />
    </>
  ),
  link: (
    <>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </>
  ),
  image: (
    <>
      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </>
  ),
  video: (
    <>
      <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
      <rect x="2" y="6" width="14" height="12" rx="2" />
    </>
  ),
  child: (
    <>
      <path d="M6 3v12" />
      <circle cx="18" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M15 6a9 9 0 0 0-9 9" />
      <path d="M18 15v6" />
      <path d="M21 18h-6" />
    </>
  ),
  copy: (
    <>
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      <line x1="10" x2="10" y1="11" y2="17" />
      <line x1="14" x2="14" y1="11" y2="17" />
    </>
  ),
  solid: <path d="M3 12h18" />,
  dashed: <path d="M3 12h4M11 12h4M19 12h2" />,
  dotted: <path d="M3 12h1.5M8.5 12h1.5M14 12h1.5M19.5 12h1.5" />,
  arrowNone: <circle cx="12" cy="12" r="3.2" />,
  arrowEnd: (
    <>
      <path d="M3 12h13" />
      <path d="m12 8 4 4-4 4" />
    </>
  ),
  arrowStart: (
    <>
      <path d="M21 12H8" />
      <path d="m12 8-4 4 4 4" />
    </>
  ),
  arrowBoth: (
    <>
      <path d="M6 12h12" />
      <path d="m9 8-4 4 4 4" />
      <path d="m15 8 4 4-4 4" />
    </>
  ),
  shapeCurve: <path d="M2 18c5 0 5-12 10-12 3 0 4 1.4 4 1.4" />,
  shapeTaper: <path d="M2 17.5 22 12 2 6.5Z" />,
  shapeWave: <path d="M2 13.5c2.5-4 5-4 7.5 0s5 4 7.5 0" />,
  shapeElbow: <path d="M2 18h8v-9h12" />,
  shapeStep: <path d="M2 18h5v-6h5V6h10" />,
  shapeStraight: <path d="M2 18 22 6" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  crop: <path d="M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2" />,
  flipHorizontal: <path d="M12 3v18M9 5 3 17h6ZM15 5l6 12h-6Z" />,
  flipVertical: <path d="M3 12h18M5 9l12-6v6ZM5 15l12 6v-6Z" />,
  scaling: <path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M14 15H9v-5M16 3h5v5M21 3 9 15" />,
  plus: (
    <>
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </>
  ),
  corner: <circle cx="12" cy="12" r="10" />,
  corner_Square: <rect x="3" y="3" width="18" height="18" rx="1" />,
  corner_Tight: <rect x="3" y="3" width="18" height="18" rx="4" />,
  corner_Small: <rect x="3" y="3" width="18" height="18" rx="7" />,
  corner_Soft: <rect x="3" y="3" width="18" height="18" rx="10" />,
  corner_Round: <circle cx="12" cy="12" r="9" />,
  corner_Pill: <rect x="2" y="6.5" width="20" height="11" rx="5.5" />,
  shape_rect: <rect x="2" y="6.5" width="20" height="11" />,
  shape_tilt: <rect x="3" y="7" width="18" height="10" rx="2.5" transform="rotate(-6 12 12)" />,
  shape_cloud: <path d={IRREGULAR_SHAPES.cloud} transform="translate(1 2) scale(22 20)" vectorEffect="non-scaling-stroke" />,
  shape_blob: <path d={IRREGULAR_SHAPES.blob} transform="translate(1 2) scale(22 20)" vectorEffect="non-scaling-stroke" />,
}

export function Icon({ name, className }: { name: keyof typeof PATHS | string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name] ?? null}
    </svg>
  )
}

export function hasIcon(name: string): boolean {
  return name in PATHS
}
