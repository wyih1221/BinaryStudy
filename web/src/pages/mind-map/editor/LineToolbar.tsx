import { useEffect, useRef, useState } from 'react'
import { Icon } from './icons'
import { LINE_COLORS, LINE_WIDTHS, type LineArrow, type LineDash, type LineShape, type NodeLine } from './model'
import s from './MindCanvas.module.css'

type LinePopoverKey = 'color' | 'dash' | 'width' | 'shape' | 'bend' | 'arrow' | null

const POPOVER_WIDTHS: Record<Exclude<LinePopoverKey, null>, number> = {
  color: 220,
  dash: 180,
  width: 200,
  shape: 240,
  bend: 180,
  arrow: 200,
}

const SHAPES: Array<{ value: LineShape; label: string }> = [
  { value: 'curve', label: '曲线' },
  { value: 'taper', label: '锥形' },
  { value: 'wave', label: '波浪' },
  { value: 'elbow', label: '折线' },
  { value: 'step', label: '阶梯' },
  { value: 'straight', label: '直线' },
]

const DASHES: Array<{ value: LineDash; icon: string; label: string }> = [
  { value: 'solid', icon: 'solid', label: '实线' },
  { value: 'dashed', icon: 'dashed', label: '虚线' },
  { value: 'dotted', icon: 'dotted', label: '点线' },
]

const ARROWS: Array<{ value: LineArrow; icon: string; label: string }> = [
  { value: 'none', icon: 'arrowNone', label: '无箭头' },
  { value: 'start', icon: 'arrowStart', label: '起点箭头' },
  { value: 'end', icon: 'arrowEnd', label: '终点箭头' },
  { value: 'both', icon: 'arrowBoth', label: '双向箭头' },
]

export interface LineToolbarProps {
  line: NodeLine
  left: number
  top: number
  below?: boolean
  hidden?: boolean
  readOnly: boolean
  onPointerEnter?: () => void
  onPointerLeave?: () => void
  onChange: (patch: Partial<NodeLine>) => void
  onRemove?: () => void
}

export function LineToolbar({
  line,
  left,
  top,
  below,
  hidden,
  readOnly,
  onPointerEnter,
  onPointerLeave,
  onChange,
  onRemove,
}: LineToolbarProps) {
  const [popover, setPopover] = useState<LinePopoverKey>(null)
  const [popLeft, setPopLeft] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const color = line.color ?? ''
  const width = line.width ?? 1.5
  const dash = line.dash ?? 'solid'
  const shape = line.shape ?? 'curve'
  const arrow = line.arrow ?? 'none'
  const bend = line.bend ?? 'M'

  useEffect(() => {
    if (hidden) setPopover(null)
  }, [hidden])

  useEffect(() => {
    if (!popover) return
    function onPointerDown(event: PointerEvent) {
      const target = event.target
      if (target instanceof Element) {
        if (popoverRef.current?.contains(target)) return
        if (target.closest('[data-popover-trigger="true"]')) return
      }
      setPopover(null)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setPopover(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [popover])

  function toggle(next: Exclude<LinePopoverKey, null>, triggerEl: HTMLElement) {
    if (popover === next) {
      setPopover(null)
      return
    }
    const bar = rootRef.current
    if (bar) {
      const barRect = bar.getBoundingClientRect()
      const btnRect = triggerEl.getBoundingClientRect()
      const popWidth = POPOVER_WIDTHS[next]
      const rawLeft = btnRect.left - barRect.left
      setPopLeft(Math.max(0, Math.min(rawLeft, Math.max(0, barRect.width - popWidth))))
    }
    setPopover(next)
  }

  const dashIcon = DASHES.find((item) => item.value === dash)?.icon ?? 'solid'
  const arrowIcon = ARROWS.find((item) => item.value === arrow)?.icon ?? 'arrowNone'
  const shapeIcon = `shape${shape[0].toUpperCase()}${shape.slice(1)}`

  return (
    <div
      ref={rootRef}
      className={s.bar}
      data-below={below || undefined}
      data-hidden={hidden || undefined}
      style={{ left, top }}
      role="toolbar"
      aria-label="连线样式"
      aria-hidden={hidden || undefined}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <button
        type="button"
        className={s.barBtn}
        aria-label="连线颜色"
        data-tip="颜色"
        data-popover-trigger="true"
        aria-expanded={popover === 'color'}
        disabled={readOnly}
        onClick={(event) => toggle('color', event.currentTarget)}
      >
        <span className={s.swatch} style={{ background: color || '#9ca3af' }} />
      </button>

      <button
        type="button"
        className={s.barBtn}
        aria-label="线型"
        data-tip="线型"
        data-popover-trigger="true"
        aria-expanded={popover === 'dash'}
        disabled={readOnly}
        onClick={(event) => toggle('dash', event.currentTarget)}
      >
        <Icon name={dashIcon} />
      </button>

      <button
        type="button"
        className={s.barBtn}
        aria-label="粗细"
        data-tip="粗细"
        data-popover-trigger="true"
        aria-expanded={popover === 'width'}
        disabled={readOnly}
        onClick={(event) => toggle('width', event.currentTarget)}
      >
        <span className={s.barBtnText}>{width}</span>
      </button>

      <button
        type="button"
        className={s.barBtn}
        aria-label="形状"
        data-tip="形状"
        data-popover-trigger="true"
        aria-expanded={popover === 'shape'}
        disabled={readOnly}
        onClick={(event) => toggle('shape', event.currentTarget)}
      >
        <Icon name={shapeIcon} />
      </button>

      <button
        type="button"
        className={s.barBtn}
        aria-label="曲率"
        data-tip="曲率"
        data-popover-trigger="true"
        aria-expanded={popover === 'bend'}
        disabled={readOnly || shape !== 'curve'}
        onClick={(event) => toggle('bend', event.currentTarget)}
      >
        <span className={s.barBtnText}>{bend}</span>
      </button>

      <button
        type="button"
        className={s.barBtn}
        aria-label="箭头"
        data-tip="箭头"
        data-popover-trigger="true"
        aria-expanded={popover === 'arrow'}
        disabled={readOnly}
        onClick={(event) => toggle('arrow', event.currentTarget)}
      >
        <Icon name={arrowIcon} />
      </button>

      {onRemove && (
        <>
          <span className={s.barSep} aria-hidden="true" />
          <button
            type="button"
            className={s.barBtn}
            aria-label="删除连线"
            data-tip="删除连线"
            disabled={readOnly}
            onClick={onRemove}
          >
            <Icon name="trash" />
          </button>
        </>
      )}

      {popover === 'color' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popNarrow}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>连线颜色</div>
          <div className={s.popDots}>
            {LINE_COLORS.map((item) => (
              <button
                key={item.label}
                type="button"
                className={s.popDot}
                style={{ background: item.value || '#9ca3af' }}
                aria-label={`连线颜色：${item.label}`}
                data-tip={item.label}
                aria-pressed={color === item.value}
                onClick={() => onChange({ color: item.value })}
              />
            ))}
            <span className={s.tipAnchor} data-tip="自定义颜色">
              <label className={`${s.popDot} ${s.popDotCustom}`}>
                <input
                  type="color"
                  aria-label="自定义连线颜色"
                  value={color || '#9ca3af'}
                  onChange={(event) => onChange({ color: event.target.value })}
                />
              </label>
            </span>
          </div>
        </div>
      )}

      {popover === 'dash' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popNarrow}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>线型</div>
          <div className={s.popWidthRow}>
            {DASHES.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`${s.popWidthBtn} ${dash === item.value ? s.popPressed : ''}`}
                aria-label={item.label}
                data-tip={item.label}
                aria-pressed={dash === item.value}
                onClick={() => onChange({ dash: item.value })}
              >
                <Icon name={item.icon} />
              </button>
            ))}
          </div>
        </div>
      )}

      {popover === 'width' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popNarrow}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>粗细</div>
          <div className={s.popWidthRow}>
            {LINE_WIDTHS.map((value) => (
              <button
                key={value}
                type="button"
                className={`${s.popWidthBtn} ${width === value ? s.popPressed : ''}`}
                aria-label={`线宽 ${value}`}
                aria-pressed={width === value}
                onClick={() => onChange({ width: value })}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
      )}

      {popover === 'shape' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popWide}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>形状</div>
          <div className={s.popWidthRow}>
            {SHAPES.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`${s.popWidthBtn} ${shape === item.value ? s.popPressed : ''}`}
                aria-label={item.label}
                data-tip={item.label}
                aria-pressed={shape === item.value}
                onClick={() => onChange({ shape: item.value })}
              >
                <Icon name={`shape${item.value[0].toUpperCase()}${item.value.slice(1)}`} />
              </button>
            ))}
          </div>
        </div>
      )}

      {popover === 'bend' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popNarrow}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>曲率</div>
          <div className={s.popWidthRow}>
            {(['S', 'M', 'L'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className={`${s.popWidthBtn} ${bend === value ? s.popPressed : ''}`}
                aria-label={`曲率 ${value}`}
                aria-pressed={bend === value}
                onClick={() => onChange({ bend: value })}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
      )}

      {popover === 'arrow' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popNarrow}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>箭头</div>
          <div className={s.popWidthRow}>
            {ARROWS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`${s.popWidthBtn} ${arrow === item.value ? s.popPressed : ''}`}
                aria-label={item.label}
                data-tip={item.label}
                aria-pressed={arrow === item.value}
                onClick={() => onChange({ arrow: item.value })}
              >
                <Icon name={item.icon} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
