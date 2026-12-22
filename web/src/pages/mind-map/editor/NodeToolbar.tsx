import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './icons'
import {
  BG_PRESETS,
  BORDER_COLORS,
  BORDER_WIDTHS,
  FONT_OPTIONS,
  FONT_SIZES,
  MAX_BORDER_WIDTH,
  RADIUS_STEPS,
  ROOT_DEFAULT_BG,
  SHAPE_OPTIONS,
  STYLE_PRESETS,
  TEXT_PRESETS,
  type MindNode,
  type NodeStyle,
} from './model'
import s from './MindCanvas.module.css'

type PopoverKey = 'bg' | 'fg' | 'radius' | 'shape' | 'preset' | 'font' | null

const POPOVER_WIDTHS: Record<Exclude<PopoverKey, null>, number> = {
  bg: 220,
  fg: 220,
  radius: 240,
  shape: 240,
  preset: 228,
  font: 240,
}

const BG_LABELS: Record<string, string> = {
  '#ffffff': '纯白',
  '#1c1c1e': '深墨',
  '#fef3c7': '暖杏',
  '#dbeafe': '天青',
  '#dcfce7': '薄荷',
  '#fce7f3': '樱粉',
  '#f3e8ff': '淡紫',
}

const TEXT_LABELS: Record<string, string> = {
  '#18181b': '墨黑',
  '#ffffff': '纯白',
  '#3b82f6': '晴蓝',
  '#ef4444': '珊瑚红',
  '#10b981': '碧绿',
  '#8b5cf6': '藤紫',
}

const BORDER_LABELS: Record<string, string> = {
  '#e4e4e7': '浅灰',
  '#a1a1aa': '中灰',
  '#52525b': '深灰',
  '#1c1c1e': '深墨',
  '#3b82f6': '晴蓝',
  '#8b5cf6': '藤紫',
  '#ec4899': '玫粉',
  '#ef4444': '珊瑚红',
  '#f59e0b': '琥珀橙',
  '#10b981': '碧绿',
}

const RADIUS_LABELS: Record<number, string> = {
  0: '直角 (0)',
  2: '极小圆角 (2)',
  6: '小圆角 (6)',
  12: '柔和圆角 (12)',
  20: '大圆角 (20)',
  999: '胶囊 (999)',
}

export interface NodeToolbarProps {
  node: MindNode
  depth: number
  maxRadius: number
  left: number
  top: number
  below?: boolean
  hidden?: boolean
  readOnly: boolean
  onPointerEnter?: () => void
  onPointerLeave?: () => void
  onStyle: (patch: Partial<NodeStyle>) => void
  onAddChild: () => void
  onDuplicate: () => void
  onRemove: () => void
  onLink: () => void
  onImage: () => void
  imageActions?: ReactNode
}

export function NodeToolbar({
  node,
  depth,
  maxRadius,
  left,
  top,
  below,
  hidden,
  readOnly,
  onPointerEnter,
  onPointerLeave,
  onStyle,
  onAddChild,
  onDuplicate,
  onRemove,
  onLink,
  onImage,
  imageActions,
}: NodeToolbarProps) {
  const isImageOnly = Boolean(node.image?.url) && !node.topic.trim()
  const [popover, setPopover] = useState<PopoverKey>(null)
  const [popLeft, setPopLeft] = useState(0)
  const [radiusInput, setRadiusInput] = useState('')
  const [borderWidthInput, setBorderWidthInput] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setPopover(null)
  }, [node.id])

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

  const style = node.style ?? {}
  const isRoot = depth === 0
  const radius = style.radius ?? (style.shape === 'rect' ? 0 : isImageOnly ? 12 : 999)
  const borderColor = style.borderColor ?? '#e4e4e7'
  const borderWidth = style.borderWidth ?? (isRoot || isImageOnly ? 0 : 1)
  const shape = style.shape ?? 'rect'
  const radiusDisabled = shape !== 'rect' && shape !== 'tilt'
  const align = style.align ?? 'center'
  const bullet = style.bullet ?? 'none'
  const fontSize = style.fontSize ?? 14
  const background = style.background ?? (isRoot ? ROOT_DEFAULT_BG : '#ffffff')
  const fontFamily = style.fontFamily ?? 'inter'

  function toggle(next: Exclude<PopoverKey, null>, triggerEl: HTMLElement) {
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

  function commitRadius(raw: string) {
    const value = Number(raw)
    setRadiusInput('')
    if (raw && Number.isFinite(value)) onStyle({ radius: Math.min(maxRadius, Math.max(0, Math.round(value))) })
  }

  function commitBorderWidth(raw: string) {
    const value = Number(raw)
    setBorderWidthInput('')
    if (raw && Number.isFinite(value)) onStyle({ borderWidth: Math.min(MAX_BORDER_WIDTH, Math.max(0, value)) })
  }

  return (
    <div
      ref={rootRef}
      className={`${s.bar} ${isImageOnly ? s.barImage : s.barMulti}`}
      data-below={below || undefined}
      data-hidden={hidden || undefined}
      style={{ left, top }}
      role="toolbar"
      aria-label="节点样式"
      aria-hidden={hidden || undefined}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div className={s.barRow}>
        {!isImageOnly && (
          <>
            <button
              type="button"
              className={s.barBtn}
              aria-label="背景"
              data-tip="背景"
              data-popover-trigger="true"
              aria-pressed={popover === 'bg'}
              disabled={readOnly}
              onClick={(event) => toggle('bg', event.currentTarget)}
            >
              <span className={s.swatch} style={{ background: background === 'transparent' ? 'none' : background }} />
            </button>

            <button
              type="button"
              className={s.barBtn}
              aria-label="文字颜色"
              data-tip="文字颜色"
              data-popover-trigger="true"
              aria-pressed={popover === 'fg'}
              disabled={readOnly}
              onClick={(event) => toggle('fg', event.currentTarget)}
            >
              <span className={s.letterSwatch}>
                A
                <i style={{ background: style.color ?? (isRoot ? '#ffffff' : '#18181b') }} />
              </span>
            </button>
          </>
        )}

        <button
          type="button"
          className={s.barBtn}
          aria-label="圆角与边框"
          data-tip="圆角与边框"
          data-popover-trigger="true"
          aria-pressed={popover === 'radius'}
          disabled={readOnly}
          onClick={(event) => toggle('radius', event.currentTarget)}
        >
          <Icon name="corner" />
        </button>

        <button
          type="button"
          className={s.barBtn}
          aria-label="形状"
          data-tip="形状"
          data-popover-trigger="true"
          aria-pressed={popover === 'shape'}
          disabled={readOnly}
          onClick={(event) => toggle('shape', event.currentTarget)}
        >
          <Icon name="shape_cloud" />
        </button>

        {isImageOnly && <span className={s.barSep} aria-hidden="true" />}

        {!isImageOnly && (
          <>
            <button
              type="button"
              className={s.barBtn}
              aria-label="样式"
              data-tip="样式"
              data-popover-trigger="true"
              aria-pressed={popover === 'preset'}
              disabled={readOnly}
              onClick={(event) => toggle('preset', event.currentTarget)}
            >
              <Icon name="shapes" />
            </button>

            <span className={s.barSep} aria-hidden="true" />

            <button
              type="button"
              className={s.barBtn}
              aria-label="加粗"
              data-tip="加粗"
              aria-pressed={Boolean(style.bold)}
              disabled={readOnly}
              onClick={() => onStyle({ bold: !style.bold })}
            >
              <Icon name="bold" />
            </button>
            <button
              type="button"
              className={s.barBtn}
              aria-label="斜体"
              data-tip="斜体"
              aria-pressed={Boolean(style.italic)}
              disabled={readOnly}
              onClick={() => onStyle({ italic: !style.italic })}
            >
              <Icon name="italic" />
            </button>

            <div className={s.stepper}>
              <button
                type="button"
                className={s.stepperBtn}
                aria-label="减小字号"
                data-tip="减小字号"
                disabled={readOnly || fontSize <= 8}
                onClick={() => onStyle({ fontSize: Math.max(8, fontSize - 1) })}
              >
                −
              </button>
              <button
                type="button"
                className={s.stepperValue}
                aria-label="字号与字体"
                data-tip="字号与字体"
                data-popover-trigger="true"
                aria-pressed={popover === 'font'}
                disabled={readOnly}
                onClick={(event) => toggle('font', event.currentTarget)}
              >
                {fontSize}
              </button>
              <button
                type="button"
                className={s.stepperBtn}
                aria-label="增大字号"
                data-tip="增大字号"
                disabled={readOnly || fontSize >= 48}
                onClick={() => onStyle({ fontSize: Math.min(48, fontSize + 1) })}
              >
                +
              </button>
            </div>

            <span className={s.barSep} aria-hidden="true" />

            {([
              ['left', 'alignLeft', '左对齐'],
              ['center', 'alignCenter', '居中'],
              ['right', 'alignRight', '右对齐'],
            ] as const).map(([value, icon, label]) => (
              <button
                key={value}
                type="button"
                className={s.barBtn}
                aria-label={label}
                data-tip={label}
                aria-pressed={align === value}
                disabled={readOnly}
                onClick={() => onStyle({ align: value })}
              >
                <Icon name={icon} />
              </button>
            ))}
          </>
        )}

      </div>

      <div className={s.barRow}>
        {!isImageOnly && (
          <>
            <button
              type="button"
              className={s.barBtn}
              aria-label="项目符号"
              data-tip="项目符号"
              aria-pressed={bullet === 'disc'}
              disabled={readOnly}
              onClick={() => onStyle({ bullet: bullet === 'disc' ? 'none' : 'disc' })}
            >
              <Icon name="list" />
            </button>
            <button
              type="button"
              className={s.barBtn}
              aria-label="编号列表"
              data-tip="编号列表"
              aria-pressed={bullet === 'decimal'}
              disabled={readOnly}
              onClick={() => onStyle({ bullet: bullet === 'decimal' ? 'none' : 'decimal' })}
            >
              <Icon name="listOrdered" />
            </button>

            <span className={s.barSep} aria-hidden="true" />
          </>
        )}

        <button
          type="button"
          className={s.barBtn}
          aria-label="链接"
          data-tip="链接"
          aria-pressed={Boolean(node.hyperLink)}
          disabled={readOnly}
          onClick={onLink}
        >
          <Icon name="link" />
        </button>
        <button
          type="button"
          className={s.barBtn}
          aria-label="添加图片"
          data-tip="添加图片"
          disabled={readOnly}
          onClick={onImage}
        >
          <Icon name="image" />
        </button>

        <span className={s.barSep} aria-hidden="true" />

        <button
          type="button"
          className={s.barBtn}
          aria-label="添加子节点"
          data-tip="添加子节点"
          disabled={readOnly}
          onClick={onAddChild}
        >
          <Icon name="plus" />
        </button>
        <button
          type="button"
          className={s.barBtn}
          aria-label="复制节点"
          data-tip="复制节点"
          disabled={readOnly || depth === 0}
          onClick={onDuplicate}
        >
          <Icon name="copy" />
        </button>
        <button
          type="button"
          className={s.barBtn}
          aria-label="删除节点"
          data-tip="删除节点"
          disabled={readOnly || depth === 0}
          onClick={onRemove}
        >
          <Icon name="trash" />
        </button>
      </div>

      {imageActions && <div className={`${s.barRow} ${s.barImageActions}`}>{imageActions}</div>}

      {popover === 'bg' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popNarrow}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>背景</div>
          <div className={s.popDots}>
            {BG_PRESETS.map((color) => (
              <button
                key={color}
                type="button"
                className={s.popDot}
                style={{ background: color }}
                aria-label={`背景 ${BG_LABELS[color] ?? color}`}
                data-tip={BG_LABELS[color] ?? color}
                aria-pressed={background === color}
                onClick={() => onStyle({ background: color })}
              />
            ))}
            <span className={s.tipAnchor} data-tip="自定义背景色">
              <label className={`${s.popDot} ${s.popDotCustom}`}>
                <input
                  type="color"
                  aria-label="自定义背景色"
                  value={background === 'transparent' ? '#ffffff' : background}
                  onChange={(event) => onStyle({ background: event.target.value })}
                />
              </label>
            </span>
            <button
              type="button"
              className={`${s.popDot} ${s.popDotNone}`}
              aria-label="无填充"
              data-tip="无填充"
              aria-pressed={background === 'transparent'}
              onClick={() => onStyle({ background: 'transparent' })}
            />
          </div>
        </div>
      )}

      {popover === 'fg' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popNarrow}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>文字颜色</div>
          <div className={s.popDots}>
            {TEXT_PRESETS.map((color) => (
              <button
                key={color}
                type="button"
                className={s.popDot}
                style={{ background: color }}
                aria-label={`文字 ${TEXT_LABELS[color] ?? color}`}
                data-tip={TEXT_LABELS[color] ?? color}
                aria-pressed={style.color === color}
                onClick={() => onStyle({ color })}
              />
            ))}
            <span className={s.tipAnchor} data-tip="自定义文字色">
              <label className={`${s.popDot} ${s.popDotCustom}`}>
                <input
                  type="color"
                  aria-label="自定义文字颜色"
                  value={style.color ?? '#18181b'}
                  onChange={(event) => onStyle({ color: event.target.value })}
                />
              </label>
            </span>
          </div>
        </div>
      )}

      {popover === 'radius' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popWide}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>圆角</div>
          <div className={s.popRadiusRow}>
            {RADIUS_STEPS.map((step) => (
              <button
                key={step.label}
                type="button"
                className={`${s.popRadiusBtn} ${!radiusDisabled && radius === step.value ? s.popPressed : ''}`}
                aria-label={`圆角 ${RADIUS_LABELS[step.value] ?? step.label}`}
                data-tip={RADIUS_LABELS[step.value] ?? step.label}
                aria-pressed={!radiusDisabled && radius === step.value}
                disabled={radiusDisabled}
                onClick={() => onStyle({ radius: step.value })}
              >
                <Icon name={`corner_${step.label}`} />
              </button>
            ))}
            <span className={s.tipAnchor} data-tip={`自定义圆角 0–${maxRadius} px`}>
              <input
                className={'bs-text-input ' + (s.popRadiusInput)}
                type="number"
                inputMode="numeric"
                min={0}
                max={maxRadius}
                placeholder="自定义"
                aria-label="自定义圆角"
                disabled={radiusDisabled}
                value={radiusInput}
                onChange={(event) => setRadiusInput(event.target.value)}
                onBlur={() => commitRadius(radiusInput)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                }}
              />
            </span>
          </div>

          <div className={s.popDivider} />
          <div className={s.popTitle}>边框颜色</div>
          <div className={s.popDots}>
            {BORDER_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className={s.popDot}
                style={{ background: color }}
                aria-label={`边框 ${BORDER_LABELS[color] ?? color}`}
                data-tip={BORDER_LABELS[color] ?? color}
                aria-pressed={borderColor === color}
                onClick={() => onStyle({ borderColor: color })}
              />
            ))}
            <span className={s.tipAnchor} data-tip="自定义边框色">
              <label className={`${s.popDot} ${s.popDotCustom}`}>
                <input
                  type="color"
                  aria-label="自定义边框颜色"
                  value={borderColor}
                  onChange={(event) => onStyle({ borderColor: event.target.value })}
                />
              </label>
            </span>
            <button
              type="button"
              className={`${s.popDot} ${s.popDotNone}`}
              aria-label="无边框"
              data-tip="无边框"
              aria-pressed={borderWidth === 0}
              onClick={() => onStyle({ borderWidth: 0 })}
            />
          </div>

          <div className={s.popDivider} />
          <div className={s.popTitle}>边框粗细</div>
          <div className={s.popWidthRow}>
            {BORDER_WIDTHS.map((value) => (
              <button
                key={value}
                type="button"
                className={`${s.popWidthBtn} ${borderWidth === value ? s.popPressed : ''}`}
                aria-label={value === 0 ? '无边框' : `边框 ${value}px`}
                data-tip={value === 0 ? '无边框' : `边框 ${value}px`}
                aria-pressed={borderWidth === value}
                onClick={() => onStyle({ borderWidth: value })}
              >
                {value}
              </button>
            ))}
            <span className={s.tipAnchor} data-tip={`自定义边框粗细 0–${MAX_BORDER_WIDTH} px`}>
              <input
                className={'bs-text-input ' + (s.popRadiusInput)}
                type="number"
                inputMode="decimal"
                min={0}
                max={MAX_BORDER_WIDTH}
                step="any"
                placeholder="自定义"
                aria-label="自定义边框粗细"
                value={borderWidthInput}
                onChange={(event) => setBorderWidthInput(event.target.value)}
                onBlur={() => commitBorderWidth(borderWidthInput)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                }}
              />
            </span>
          </div>
        </div>
      )}

      {popover === 'shape' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popWide}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>形状</div>
          <div className={s.popShapeGrid}>
            {SHAPE_OPTIONS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`${s.popShapeBtn} ${shape === item.key ? s.popPressed : ''}`}
                aria-label={`形状 ${item.label}`}
                data-tip={item.label}
                aria-pressed={shape === item.key}
                onClick={() => onStyle({ shape: item.key })}
              >
                <Icon name={`shape_${item.key}`} />
              </button>
            ))}
          </div>
        </div>
      )}

      {popover === 'preset' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popStyle}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>节点样式</div>
          <div className={s.popStyleGrid}>
            {STYLE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className={s.popStyleBtn}
                data-tip={`样式：${preset.label}`}
                onClick={() => onStyle({ background: preset.background, color: preset.color })}
              >
                <span className={s.popStyleBadge} style={{ background: preset.background, color: preset.color }}>
                  A
                </span>
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {popover === 'font' && (
        <div ref={popoverRef} className={`${s.pop} ${s.popWide}`} style={{ left: popLeft }}>
          <div className={s.popTitle}>字号</div>
          <div className={s.popChips}>
            {FONT_SIZES.map((value) => (
              <button
                key={value}
                type="button"
                className={`${s.popChip} ${fontSize === value ? s.popPressed : ''}`}
                aria-label={`字号 ${value}`}
                data-tip={`字号 ${value}px`}
                aria-pressed={fontSize === value}
                onClick={() => onStyle({ fontSize: value })}
              >
                {value}
              </button>
            ))}
          </div>
          <div className={s.popTitle}>字体</div>
          <div className={s.popFontList}>
            {FONT_OPTIONS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`${s.popFontBtn} ${fontFamily === item.key ? s.popPressed : ''}`}
                style={{ fontFamily: item.stack }}
                data-tip={`字体：${item.label}`}
                aria-pressed={fontFamily === item.key}
                onClick={() => onStyle({ fontFamily: item.key })}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
