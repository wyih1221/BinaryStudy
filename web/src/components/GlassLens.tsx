import { useEffect, useId, useRef } from 'react'
import { useTheme } from '../lib/theme'

function makeDisplacementMap(width: number, height: number, radius: number) {
  const step = Math.max(1, width / 420, height / 420)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width / step)
  canvas.height = Math.ceil(height / step)
  const context = canvas.getContext('2d')
  if (!context) return null

  const image = context.createImageData(canvas.width, canvas.height)
  const bevel = Math.min(28, height * .42, radius)

  for (let row = 0; row < canvas.height; row++) {
    const y = (row + .5) * height / canvas.height - height / 2
    for (let col = 0; col < canvas.width; col++) {
      const x = (col + .5) * width / canvas.width - width / 2
      const innerX = Math.abs(x) - width / 2 + radius
      const innerY = Math.abs(y) - height / 2 + radius
      const cornerX = Math.max(innerX, 0)
      const cornerY = Math.max(innerY, 0)
      const cornerLength = Math.hypot(cornerX, cornerY)
      const depth = radius - cornerLength - Math.min(Math.max(innerX, innerY), 0)
      const normalX = cornerLength ? cornerX / cornerLength : Number(innerX >= innerY)
      const normalY = cornerLength ? cornerY / cornerLength : Number(innerY > innerX)
      // Shift along the surface normal at the bevel and leave the flat center undistorted.
      const bend = depth >= 0 && depth < bevel ? (1 - depth / bevel) ** 1.45 : 0
      const index = (row * canvas.width + col) * 4
      image.data[index] = 128 - 112 * Math.sign(x) * normalX * bend
      image.data[index + 1] = 128 - 112 * Math.sign(y) * normalY * bend
      image.data[index + 2] = 128
      image.data[index + 3] = 255
    }
  }

  context.putImageData(image, 0, 0)
  return canvas.toDataURL('image/png')
}

export function GlassLens() {
  const glass = useTheme((state) => state.mode === 'glass')
  const id = `liquid-lens-${useId().replace(/[^a-z0-9_-]/gi, '')}`
  const lensRef = useRef<HTMLSpanElement>(null)
  const mapRef = useRef<SVGFEImageElement>(null)

  useEffect(() => {
    const lens = lensRef.current
    const map = mapRef.current
    // Chromium composites SVG URL filters in backdrop-filter. Other engines use the CSS lens.
    if (!glass || !lens || !map || !/Chrom(?:e|ium)\//.test(navigator.userAgent)) return

    const observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width)
      const height = Math.round(entry.contentRect.height)
      if (width < 2 || height < 2) return
      const radius = Math.min(width / 2, height / 2, parseFloat(getComputedStyle(lens).borderTopLeftRadius) || 24)
      const image = makeDisplacementMap(width, height, radius)
      if (!image) return
      map.setAttribute('href', image)
      lens.style.setProperty('--lens-filter', `url("#${id}") saturate(170%) blur(.65px)`)
    })

    observer.observe(lens)
    return () => observer.disconnect()
  }, [glass, id])

  if (!glass) return null

  return (
    <span ref={lensRef} className="liquid-lens" aria-hidden="true">
      <svg width="0" height="0" focusable="false">
        <defs>
          <filter id={id} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feImage ref={mapRef} x="0%" y="0%" width="100%" height="100%" preserveAspectRatio="none" result="refraction-map" />
            <feDisplacementMap in="SourceGraphic" in2="refraction-map" scale="72" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>
    </span>
  )
}
