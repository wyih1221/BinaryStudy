import { useState } from 'react'
import { Icon } from '../mind-map/editor/icons'
import { BORDER_COLORS, BORDER_WIDTHS, MAX_BORDER_WIDTH, RADIUS_STEPS, SHAPE_OPTIONS } from '../mind-map/editor/model'
import type { PhotoStyle } from './diaryStore'
import menu from '../mind-map/editor/MindCanvas.module.css'
import styles from './DiaryPage.module.css'

interface Props {
  rect: DOMRect
  photoStyle?: PhotoStyle
  busy: boolean
  onStyle: (style: PhotoStyle) => void
  onCrop: () => void
  onResize: () => void
  onFlip: (axis: 'horizontal' | 'vertical') => void
  onDelete: () => void
}

export function DiaryPhotoToolbar({ rect, photoStyle, busy, onStyle, onCrop, onResize, onFlip, onDelete }: Props) {
  const [panel, setPanel] = useState<'border' | 'shape' | null>(null)
  const center = rect.left + rect.width / 2
  const left = Math.max(8, Math.min(center - 75, window.innerWidth - 158))
  const top = Math.max(68, Math.min(rect.top >= 154 ? rect.top - 92 : rect.bottom + 8, window.innerHeight - 92))
  const panelLeft = Math.max(8, Math.min(left, window.innerWidth - 248)) - left
  const radius = photoStyle?.radius
  const canRound = photoStyle?.shape !== 'cloud' && photoStyle?.shape !== 'blob'
  const maxRadius = Math.floor(Math.min(rect.width, rect.height) / 2)
  const borderColor = photoStyle?.borderColor ?? '#e4e4e7'
  const borderWidth = photoStyle?.borderWidth ?? 0

  const toggle = (next: 'border' | 'shape') => setPanel((current) => current === next ? null : next)
  const action = (name: string, icon: string, run: () => void) => (
    <button type="button" className={menu.barBtn} title={name} aria-label={name} disabled={busy} onClick={() => {
      setPanel(null)
      run()
    }}>
      <Icon name={icon} />
    </button>
  )

  return (
    <div className={`${menu.bar} ${menu.barMulti} ${styles.photoMenu}`} role="toolbar" aria-label="图片工具" style={{ left, top }}>
      <div className={menu.barRow}>
        <button type="button" className={menu.barBtn} title="圆角与边框" aria-label="圆角与边框" aria-expanded={panel === 'border'} disabled={busy} onClick={() => toggle('border')}><Icon name="corner" /></button>
        <button type="button" className={menu.barBtn} title="形状" aria-label="形状" aria-expanded={panel === 'shape'} disabled={busy} onClick={() => toggle('shape')}><Icon name="shape_cloud" /></button>
        <span aria-hidden="true" className={menu.barSep} />
        {action('裁剪', 'crop', onCrop)}
        {action('调整大小', 'scaling', onResize)}
      </div>
      <div className={menu.barRow}>
        {action('水平翻转', 'flipHorizontal', () => onFlip('horizontal'))}
        {action('垂直翻转', 'flipVertical', () => onFlip('vertical'))}
        <span aria-hidden="true" className={menu.barSep} />
        {action('删除图片', 'trash', onDelete)}
      </div>
      {panel && (
        <div className={`${menu.pop} ${menu.popWide} ${styles.photoMenuPanel}`} data-above={top + 320 > window.innerHeight || undefined} style={{ left: panelLeft }}>
          {panel === 'shape' ? (
            <>
              <div className={menu.popTitle}>形状</div>
              <div className={menu.popShapeGrid}>
                {SHAPE_OPTIONS.map(({ key, label }) => (
                  <button key={key} type="button" className={menu.popShapeBtn} title={label} aria-label={`形状 ${label}`} aria-pressed={(photoStyle?.shape ?? 'rect') === key} onClick={() => onStyle({ shape: key })}>
                    <Icon name={`shape_${key}`} />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className={menu.popTitle}>圆角</div>
              <div className={menu.popRadiusRow}>
                {RADIUS_STEPS.map(({ label, value }) => (
                  <button key={value} type="button" className={menu.popRadiusBtn} title={`圆角 ${value}`} aria-label={`圆角 ${value}`} aria-pressed={radius === value} disabled={!canRound} onClick={() => onStyle({ radius: value })}>
                    <Icon name={`corner_${label}`} />
                  </button>
                ))}
                <input key={radius} className={'bs-text-input ' + (menu.popRadiusInput)} type="number" min={0} max={maxRadius} disabled={!canRound} title={`0–${maxRadius} px`} aria-label="自定义圆角"
                  defaultValue={radius !== 999 ? radius : undefined} placeholder="自定义" onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
                  onBlur={(event) => {
                    const value = event.currentTarget.valueAsNumber
                    if (Number.isFinite(value) && value !== radius) onStyle({ radius: Math.round(Math.min(maxRadius, Math.max(0, value))) })
                  }} />
              </div>
              <div className={menu.popDivider} />
              <div className={menu.popTitle}>边框颜色</div>
              <div className={menu.popDots}>
                {BORDER_COLORS.map((color) => (
                  <button key={color} type="button" className={menu.popDot} style={{ background: color }} title={color} aria-label={`边框 ${color}`} aria-pressed={color === borderColor} onClick={() => onStyle({ borderColor: color, borderWidth: borderWidth || 1 })} />
                ))}
                <label className={`${menu.popDot} ${menu.popDotCustom}`} title="自定义边框颜色">
                  <input type="color" aria-label="自定义边框颜色" value={borderColor} onChange={(event) => onStyle({ borderColor: event.target.value, borderWidth: borderWidth || 1 })} />
                </label>
              </div>
              <div className={menu.popDivider} />
              <div className={menu.popTitle}>边框粗细</div>
              <div className={menu.popWidthRow}>
                {BORDER_WIDTHS.map((width) => (
                  <button key={width} type="button" className={menu.popWidthBtn} aria-label={`边框 ${width}px`} aria-pressed={borderWidth === width} onClick={() => onStyle({ borderWidth: width })}>{width}</button>
                ))}
                <input key={borderWidth} className={'bs-text-input ' + (menu.popRadiusInput)} type="number" min={0} max={MAX_BORDER_WIDTH} step="any" title={`0–${MAX_BORDER_WIDTH} px`} aria-label="自定义边框粗细"
                  placeholder="自定义" defaultValue={BORDER_WIDTHS.some((width) => width === borderWidth) ? undefined : borderWidth} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
                  onBlur={(event) => {
                    const value = event.currentTarget.valueAsNumber
                    if (Number.isFinite(value) && value !== borderWidth) onStyle({ borderWidth: Math.min(MAX_BORDER_WIDTH, Math.max(0, value)) })
                  }} />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
