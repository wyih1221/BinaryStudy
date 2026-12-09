import { Icon } from './icons'
import { LINE_COLORS, LINE_WIDTHS, type LineArrow, type LineDash, type LineShape, type NodeLine } from './model'
import s from './MindCanvas.module.css'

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
  readOnly: boolean
  onChange: (patch: Partial<NodeLine>) => void
  onRemove?: () => void
}

export function LineToolbar({ line, left, top, below, readOnly, onChange, onRemove }: LineToolbarProps) {
  const color = line.color ?? ''
  const width = line.width ?? 1.5
  const dash = line.dash ?? 'solid'
  const shape = line.shape ?? 'curve'
  const arrow = line.arrow ?? 'none'
  const bend = line.bend ?? 'M'

  return (
    <div
      className={`${s.bar} ${s.barCompact}`}
      data-below={below || undefined}
      style={{ left, top }}
      role="toolbar"
      aria-label="连线样式"
    >
      {LINE_COLORS.map((item) => (
        <button
          key={item.label}
          type="button"
          className={s.barBtn}
          aria-label={`连线颜色：${item.label}`}
          data-tip={item.label}
          aria-pressed={color === item.value}
          disabled={readOnly}
          onClick={() => onChange({ color: item.value })}
        >
          <span
            className={s.swatch}
            style={{ background: item.value || '#9ca3af', width: 14, height: 14 }}
          />
        </button>
      ))}
      <span className={s.tipAnchor} data-tip="自定义颜色">
        <label className={`${s.barBtn} ${s.colorPick}`}>
          <span className={`${s.swatch} ${s.swatchRainbow}`} style={{ width: 14, height: 14 }} />
          <input
            type="color"
            aria-label="自定义连线颜色"
            value={color || '#9ca3af'}
            disabled={readOnly}
            onChange={(event) => onChange({ color: event.target.value })}
          />
        </label>
      </span>

      <span className={`${s.barSep} ${s.barSepTight}`} aria-hidden="true" />

      {LINE_WIDTHS.map((value) => (
        <button
          key={value}
          type="button"
          className={s.optionText}
          aria-label={`线宽 ${value}`}
          data-tip={`线宽 ${value}`}
          aria-pressed={width === value}
          disabled={readOnly}
          onClick={() => onChange({ width: value })}
        >
          {value}
        </button>
      ))}

      <span className={`${s.barSep} ${s.barSepTight}`} aria-hidden="true" />

      {DASHES.map((item) => (
        <button
          key={item.value}
          type="button"
          className={s.barBtn}
          aria-label={item.label}
          data-tip={item.label}
          aria-pressed={dash === item.value}
          disabled={readOnly}
          onClick={() => onChange({ dash: item.value })}
        >
          <Icon name={item.icon} />
        </button>
      ))}

      <span className={`${s.barSep} ${s.barSepTight}`} aria-hidden="true" />

      {ARROWS.map((item) => (
        <button
          key={item.value}
          type="button"
          className={s.barBtn}
          aria-label={item.label}
          data-tip={item.label}
          aria-pressed={arrow === item.value}
          disabled={readOnly}
          onClick={() => onChange({ arrow: item.value })}
        >
          <Icon name={item.icon} />
        </button>
      ))}

      <span className={`${s.barSep} ${s.barSepTight}`} aria-hidden="true" />

      {SHAPES.map((item) => (
        <button
          key={item.value}
          type="button"
          className={s.barBtn}
          aria-label={item.label}
          data-tip={item.label}
          aria-pressed={shape === item.value}
          disabled={readOnly}
          onClick={() => onChange({ shape: item.value })}
        >
          <Icon name={`shape${item.value[0].toUpperCase()}${item.value.slice(1)}`} />
        </button>
      ))}

      <span className={`${s.barSep} ${s.barSepTight}`} aria-hidden="true" />

      <span className={s.curveLabel}>曲率</span>
      {(['S', 'M', 'L'] as const).map((value) => (
        <button
          key={value}
          type="button"
          className={s.optionText}
          aria-label={`曲率 ${value}`}
          data-tip={`曲率 ${value}`}
          aria-pressed={bend === value}
          disabled={readOnly || shape !== 'curve'}
          onClick={() => onChange({ bend: value })}
        >
          {value}
        </button>
      ))}

      {onRemove && (
        <>
          <span className={`${s.barSep} ${s.barSepTight}`} aria-hidden="true" />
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
    </div>
  )
}
