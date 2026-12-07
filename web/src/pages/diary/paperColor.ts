import type { CSSProperties } from 'react'
import './paperColors.css'

export function colorChannels(color: string): number[] {
  return [1, 3, 5].map((index) => Number.parseInt(color.slice(index, index + 2), 16))
}

export function paperColorStyle(color?: string): CSSProperties | undefined {
  if (!color || !/^#[\da-f]{6}$/i.test(color)) return undefined
  const linear = colorChannels(color).map((value) => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
  const ink = luminance > 0.179 ? '#111111' : '#ffffff'
  return { '--paper-bg': color, '--paper-accent': color, '--paper-ink': ink } as CSSProperties
}
