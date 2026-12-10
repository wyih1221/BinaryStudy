import { IRREGULAR_SHAPES, MAX_BORDER_WIDTH } from '../mind-map/editor/model'
import type { PhotoStyle } from './diaryStore'

function svgUrl(markup: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" preserveAspectRatio="none">${markup}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

export function diaryPhotoAppearance(style?: PhotoStyle): { imageCss: string; outline?: string } {
  if (!style) return { imageCss: '' }
  const { shape, radius, borderWidth, borderColor } = style
  const width = typeof borderWidth === 'number' && Number.isFinite(borderWidth)
    ? Math.min(MAX_BORDER_WIDTH, Math.max(0, borderWidth))
    : 0
  const color = borderColor && /^#[\da-f]{6}$/i.test(borderColor) ? borderColor : '#e4e4e7'
  if (shape === 'cloud' || shape === 'blob') {
    const path = IRREGULAR_SHAPES[shape]
    const mask = svgUrl(`<path d="${path}" fill="white"/>`)
    const outline = width ? svgUrl(`<path d="${path}" fill="none" stroke="${color}" stroke-width="${width}" vector-effect="non-scaling-stroke"/>`) : undefined
    return { imageCss: `border-radius:0;mask:${mask} center / 100% 100% no-repeat`, outline }
  }
  const corners = typeof radius === 'number' && Number.isFinite(radius)
    ? Math.min(999, Math.max(0, radius))
    : shape === 'rect' ? 0 : undefined
  return {
    imageCss: [
      corners !== undefined && `border-radius:${corners}px`,
      shape === 'tilt' && 'transform:rotate(-2deg)',
      width > 0 && `box-shadow:0 0 0 ${width}px ${color}`,
    ].filter(Boolean).join(';'),
  }
}
