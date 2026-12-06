import { useRef, useState } from 'react'
import ReactCrop, { type PercentCrop } from 'react-image-crop'
import 'react-image-crop/dist/ReactCrop.css'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import type { Photo } from './diaryStore'
import styles from './DiaryPage.module.css'

interface Props {
  photo: Photo
  src: string
  onClose: () => void
  onApply: (changes: Pick<Photo, 'width' | 'height'>, source?: string) => Promise<void>
}

export function DiaryPhotoEditor({ photo, src, onClose, onApply }: Props) {
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<{ x: number; y: number; width: number; height: number }>()
  const [widthInput, setWidth] = useState(String(photo.width ?? 100))
  const [heightInput, setHeight] = useState(photo.height ? String(photo.height) : '')
  const [flipX, setFlipX] = useState(false)
  const [flipY, setFlipY] = useState(false)
  const [cropping, setCropping] = useState(false)
  const [crop, setCrop] = useState<PercentCrop>()
  const [busy, setBusy] = useState(false)
  const [naturalRatio, setNaturalRatio] = useState(1)
  const width = Math.min(100, Math.max(10, Number(widthInput) || 100))
  const height = heightInput ? Math.min(1200, Math.max(24, Number(heightInput))) : 0
  const validCrop = crop && crop.width > 0 && crop.height > 0 ? crop : undefined
  const transform = `scale(${flipX ? -1 : 1}, ${flipY ? -1 : 1})`

  async function apply() {
    if (busy || !image.current?.naturalWidth) return
    setBusy(true)
    try {
      let source: string | undefined
      if (validCrop || flipX || flipY) {
        const img = image.current
        const { naturalWidth, naturalHeight } = img
        const x = validCrop ? (flipX ? 100 - validCrop.x - validCrop.width : validCrop.x) * naturalWidth / 100 : 0
        const y = validCrop ? (flipY ? 100 - validCrop.y - validCrop.height : validCrop.y) * naturalHeight / 100 : 0
        const w = validCrop ? validCrop.width * naturalWidth / 100 : naturalWidth
        const h = validCrop ? validCrop.height * naturalHeight / 100 : naturalHeight
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(w))
        canvas.height = Math.max(1, Math.round(h))
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Canvas unavailable')
        ctx.translate(flipX ? canvas.width : 0, flipY ? canvas.height : 0)
        ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1)
        ctx.drawImage(img, x, y, w, h, 0, 0, canvas.width, canvas.height)
        source = canvas.toDataURL('image/webp', 0.92)
      }
      await onApply({ width, height: height || undefined }, source)
    } catch {
      toast('图片调整失败，请重试', 'error')
      setBusy(false)
    }
  }

  return (
    <Modal open wide title="调整图片" onClose={() => { if (!busy) onClose() }} footer={
      <>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={onClose}>取消</button>
        <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void apply()}>应用调整</button>
      </>
    }>
      <div className={styles.photoEditor}>
        <div className={styles.photoStage}>
          <ReactCrop crop={crop} disabled={!cropping} onChange={(_, percent) => setCrop(percent)}>
            <img ref={image} src={src} alt={photo.name} draggable={false} style={{ transform }} onLoad={(event) => {
              const img = event.currentTarget
              setNaturalRatio(img.naturalWidth / img.naturalHeight)
            }} />
          </ReactCrop>
        </div>
        <div className={styles.photoEditTools}>
          <button type="button" className="bh-btn bh-btn-ghost" aria-pressed={flipX} onClick={() => { setFlipX(!flipX); setCrop(undefined) }}>水平翻转</button>
          <button type="button" className="bh-btn bh-btn-ghost" aria-pressed={flipY} onClick={() => { setFlipY(!flipY); setCrop(undefined) }}>垂直翻转</button>
          <button type="button" className="bh-btn bh-btn-ghost" aria-pressed={cropping} onClick={() => { setCropping(!cropping); if (cropping) setCrop(undefined) }}>裁剪</button>
        </div>
        {cropping ? <p className={styles.photoEditorHint}>在图片上拖出裁剪框，拖动边角调整范围。</p> : (
          <>
            <div className={styles.photoEditTools}>
              <label>宽度 (%) <input type="number" min={10} max={100} value={widthInput} onChange={(event) => setWidth(event.currentTarget.value)} onBlur={() => setWidth(String(width))} /></label>
              <label>高度 (px) <input type="number" min={24} max={1200} value={heightInput} placeholder="自动" onChange={(event) => setHeight(event.currentTarget.value)} onBlur={() => setHeight(height ? String(height) : '')} /></label>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setHeight('')}>等比高度</button>
            </div>
            <div className={styles.photoSizeTrack}>
              <div className={styles.photoSizeBox} style={{ width: `${width}%`, height: height || undefined, aspectRatio: height ? undefined : naturalRatio }}>
                <img src={src} alt="" draggable={false} style={{ transform }} />
                <span className={styles.photoSizeHandle} title="拖动调整宽高" onPointerDown={(event) => {
                  const box = event.currentTarget.parentElement!
                  drag.current = { x: event.clientX, y: event.clientY, width, height: box.offsetHeight }
                  event.currentTarget.setPointerCapture(event.pointerId)
                }} onPointerMove={(event) => {
                  const start = drag.current
                  if (!start) return
                  const track = event.currentTarget.parentElement?.parentElement
                  if (!track?.clientWidth) return
                  setWidth(String(Math.round(Math.min(100, Math.max(10, start.width + (event.clientX - start.x) / track.clientWidth * 100)))))
                  setHeight(String(Math.round(Math.min(1200, Math.max(24, start.height + event.clientY - start.y)))))
                }} onLostPointerCapture={() => { drag.current = undefined }} />
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
