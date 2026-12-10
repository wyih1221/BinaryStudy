import { useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent, type Ref } from 'react'
import { createPortal } from 'react-dom'

import ReactCrop, { type PercentCrop } from 'react-image-crop'
import 'react-image-crop/dist/ReactCrop.css'
import { toast } from '../../lib/toast'
import type { Photo, PhotoStyle } from './diaryStore'
import { DiaryPhotoToolbar } from './DiaryPhotoToolbar'
import styles from './DiaryPage.module.css'

const handles = [
  ['nw', -1, -1, '左上'], ['n', 0, -1, '上'], ['ne', 1, -1, '右上'],
  ['w', -1, 0, '左'], ['e', 1, 0, '右'],
  ['sw', -1, 1, '左下'], ['s', 0, 1, '下'], ['se', 1, 1, '右下'],
] as const

interface Props {
  image: HTMLImageElement
  maxWidth?: number
  trackKey?: string
  zIndex?: number
  mode?: 'idle' | 'crop' | 'resize'
  flipRef?: Ref<(axis: 'horizontal' | 'vertical') => void>
  photoStyle?: PhotoStyle
  onPhotoStyle?: (style: PhotoStyle) => void
  onResizePixels?: (width: number, height: number) => void
  onClose: () => void
  onDelete: () => void
  onApply: (changes: Partial<Pick<Photo, 'width' | 'ratio'>>, source?: string, croppedBox?: { widthRatio: number; heightRatio: number }) => Promise<void>
}

export function DiaryPhotoEditor({ image, maxWidth, trackKey, zIndex, mode, flipRef, photoStyle, onPhotoStyle, onResizePixels, onClose, onDelete, onApply }: Props) {
  const overlay = useRef<HTMLDivElement>(null)
  const [rect, setRect] = useState(() => image.getBoundingClientRect())
  const [size, setSize] = useState<{ left: number; top: number; width: number; height: number }>()
  const sizeRef = useRef<typeof size>()
  const drag = useRef<{ x: number; y: number; left: number; top: number; width: number; height: number; max: number }>()
  const [diaryMode, setDiaryMode] = useState<'idle' | 'crop' | 'resize'>('idle')
  const activeMode = mode ?? diaryMode
  const cropping = activeMode === 'crop'
  const [crop, setCrop] = useState<PercentCrop>()
  const [busy, setBusy] = useState(false)

  useLayoutEffect(() => {
    const update = () => setRect(image.getBoundingClientRect())
    const observer = new ResizeObserver(update)
    observer.observe(image)
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    update()
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [image, trackKey])

  useLayoutEffect(() => {
    if (mode === 'idle') return
    function outside(event: globalThis.PointerEvent) {
      if (event.target instanceof Node && !overlay.current?.contains(event.target) && event.target !== image) onClose()
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select')) return
      if (event.key === 'Backspace' || event.key === 'Delete') {
        const target = event.target as HTMLElement
        if (!cropping && !busy && (target === document.body || target === image || target.contains(image) || overlay.current?.contains(target))) {
          event.preventDefault()
          event.stopPropagation()
          onDelete()
        }
        return
      }
      if (event.key !== 'Escape') return
      if (mode !== undefined) {
        event.stopPropagation()
        setCrop(undefined)
        onClose()
      } else if (diaryMode !== 'idle') {
        setDiaryMode('idle')
        setCrop(undefined)
      }
      else onClose()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [image, onClose, onDelete, cropping, busy, mode, diaryMode])

  function containerWidth() {
    if (maxWidth && maxWidth > 0) return maxWidth
    return image.closest<HTMLElement>('[data-source-photo]')?.parentElement?.clientWidth ?? image.closest<HTMLElement>('[data-diary-end]')?.querySelector('p')?.clientWidth ?? image.parentElement?.clientWidth ?? rect.width
  }

  function startResize(event: PointerEvent<HTMLButtonElement>) {
    event.preventDefault()
    event.stopPropagation()
    drag.current = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, width: rect.width, height: rect.height, max: containerWidth() }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveResize(event: PointerEvent<HTMLButtonElement>, x: number, y: number) {
    const start = drag.current
    if (!start) return
    const width = Math.min(start.max, Math.max(Math.min(48, start.max * 0.1), start.width + x * (event.clientX - start.x)))
    const height = Math.min(1200, Math.max(24, start.height + y * (event.clientY - start.y)))
    const next = {
      left: x < 0 ? start.left + (start.width - width) : start.left,
      top: y < 0 ? start.top + (start.height - height) : start.top,
      width,
      height,
    }
    sizeRef.current = next
    setSize(next)
  }

  function endResize(x: number, _y: number, cancel: boolean) {
    const start = drag.current
    const next = sizeRef.current
    drag.current = undefined
    sizeRef.current = undefined
    setSize(undefined)
    if (!cancel && start && next) {
      if (onResizePixels) {
        onResizePixels(next.width, next.height)
        return
      }
      void onApply({
        ...(x ? { width: Math.round(Math.min(100, next.width / start.max * 100)) } : {}),
        ratio: Number((next.height / Math.max(1, next.width)).toFixed(4)),
      })
    }
  }

  async function transform(flipX = false, flipY = false) {
    if (busy || !image.naturalWidth) return
    setBusy(true)
    try {
      const { naturalWidth: width, naturalHeight: height } = image
      const area = flipX || flipY ? undefined : crop
      let sx = 0
      let sy = 0
      let sw = width
      let sh = height
      if (area && rect.width > 0 && rect.height > 0) {
        const dispRatio = rect.width / rect.height
        const natRatio = width / height
        if (natRatio > dispRatio + 0.001) {
          sw = height * dispRatio
          sx = (width - sw) / 2
        } else if (natRatio < dispRatio - 0.001) {
          sh = width / dispRatio
          sy = (height - sh) / 2
        }
      }
      const srcX = sx + sw * (area?.x ?? 0) / 100
      const srcY = sy + sh * (area?.y ?? 0) / 100
      const srcW = sw * (area?.width ?? 100) / 100
      const srcH = sh * (area?.height ?? 100) / 100
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(srcW))
      canvas.height = Math.max(1, Math.round(srcH))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas unavailable')
      ctx.translate(flipX ? canvas.width : 0, flipY ? canvas.height : 0)
      ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1)
      ctx.drawImage(image, srcX, srcY, srcW, srcH, 0, 0, canvas.width, canvas.height)
      if (!flipX && !flipY && area && area.width && area.height) {
        const maxW = Math.max(1, containerWidth())
        const nextWidthPct = Math.max(10, Math.min(100, Math.round(((rect.width * area.width / 100) / maxW) * 100)))
        const nextRatio = Number((canvas.height / Math.max(1, canvas.width)).toFixed(4))
        await onApply(
          { width: nextWidthPct, ratio: nextRatio },
          canvas.toDataURL('image/webp', .92),
          { widthRatio: area.width / 100, heightRatio: area.height / 100 },
        )
      } else {
        await onApply({}, canvas.toDataURL('image/webp', .92))
      }
      setCrop(undefined)
      if (mode === 'crop') onClose()
      else setDiaryMode('idle')
    } catch {
      toast('图片调整失败，请重试', 'error')
    } finally {
      setBusy(false)
    }
  }

  useImperativeHandle(flipRef, () => (axis) => void transform(axis === 'horizontal', axis === 'vertical'))

  function finishEditing() {
    setCrop(undefined)
    if (mode === undefined) setDiaryMode('idle')
    else onClose()
  }

  if (mode === 'idle' || !rect.width || !rect.height) return null
  const activeWidth = size?.width ?? rect.width
  const toolbarInside = (size?.left ?? rect.left) + activeWidth + 48 > window.innerWidth
  return createPortal(
    <div ref={overlay} className={styles.photoSelection} role="group" aria-label="图片调整"
      onPointerDown={(event) => event.stopPropagation()}
      style={{ left: size?.left ?? rect.left, top: size?.top ?? rect.top, width: activeWidth, height: size?.height ?? rect.height, zIndex }}>
      {size && <img className={styles.photoResizeGhost} src={image.src} alt="" />}
      {cropping ? (
        <ReactCrop className={styles.photoInlineCrop} crop={crop} onChange={(_, percent) => setCrop(percent)}>
          <img src={image.src} alt="裁剪预览" draggable={false} style={{ width: rect.width, height: rect.height, objectFit: 'cover' }} />
        </ReactCrop>
      ) : activeMode === 'resize' && handles.map(([position, x, y, label]) => (
        <button key={position} className={styles.photoHandle} data-position={position} type="button"
          aria-label={`拖动${label}调整图片`}
          onPointerDown={startResize} onPointerMove={(event) => moveResize(event, x, y)}
          onPointerUp={() => endResize(x, y, false)} onPointerCancel={() => endResize(x, y, true)}
          onKeyDown={(event) => {
            const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -8 : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 8 : 0
            if (!delta) return
            event.preventDefault()
            const max = containerWidth()
            const nextWidth = x ? Math.max(1, rect.width + delta) : rect.width
            const nextHeight = y ? Math.max(1, rect.height + delta) : rect.height
            void onApply({
              ...(x ? { width: Math.round(Math.min(100, Math.max(10, nextWidth / max * 100))) } : {}),
              ratio: Number((nextHeight / nextWidth).toFixed(4)),
            })
          }} />
      ))}
      {activeMode === 'idle' && onPhotoStyle ? (
        <DiaryPhotoToolbar
          rect={rect}
          photoStyle={photoStyle}
          busy={busy}
          onStyle={onPhotoStyle}
          onCrop={() => setDiaryMode('crop')}
          onResize={() => setDiaryMode('resize')}
          onFlip={(axis) => void transform(axis === 'horizontal', axis === 'vertical')}
          onDelete={onDelete}
        />
      ) : (
        <div className={styles.photoToolbar} data-inside={toolbarInside} role="toolbar" aria-label="图片工具">
          {cropping ? (
            <>
              <button type="button" title="应用裁剪" aria-label="应用裁剪" disabled={busy || !crop?.width || !crop.height} onClick={() => void transform()}>✓</button>
              <button type="button" title="取消裁剪" aria-label="取消裁剪" disabled={busy} onClick={finishEditing}>×</button>
            </>
          ) : (
            <button type="button" title="完成调整大小" aria-label="完成调整大小" onClick={finishEditing}>✓</button>
          )}
        </div>
      )}
    </div>, document.body,
  )
}
