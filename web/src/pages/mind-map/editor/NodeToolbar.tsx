import { useEffect, useRef, useState } from 'react'
import { Icon } from './icons'
import { NODE_COLORS, type MindNode, type NodeStyle } from './model'
import s from './MindCanvas.module.css'

type PopoverKey = 'bg' | 'fg' | 'radius' | 'variant' | 'preset' | null

export interface NodeToolbarProps {
  node: MindNode
  depth: number
  left: number
  top: number
  below?: boolean
  readOnly: boolean
  onStyle: (patch: Partial<NodeStyle>) => void
  onAddChild: () => void
  onDuplicate: () => void
  onRemove: () => void
  onNote: () => void
  onLink: () => void
  onImage: () => void
}

export function NodeToolbar({ node, depth, left, top, below, readOnly, onStyle, onAddChild, onDuplicate, onRemove, onNote, onLink, onImage }: NodeToolbarProps) {
  const [popover, setPopover] = useState<PopoverKey>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setPopover(null)
  }, [node.id])

  useEffect(() => {
    if (!popover) return
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setPopover(null)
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
  const radius = style.radius ?? 'pill'
  const variant = style.variant ?? (depth === 0 ? 'solid' : 'outline')
  const align = style.align ?? 'left'
  const bullet = style.bullet ?? 'none'
  const fontSize = style.fontSize ?? (depth === 0 ? 17 : 14)

  function toggle(next: Exclude<PopoverKey, null>) {
    setPopover((current) => (current === next ? null : next))
  }

  return (
    <div
      ref={rootRef}
      className={`${s.bar} ${s.barMulti}`}
      data-below={below || undefined}
      style={{ left, top }}
      role="toolbar"
      aria-label="节点样式"
    >
      <div className={s.barRow}>
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className={s.barBtn}
            aria-label="背景"
            aria-pressed={popover === 'bg'}
            disabled={readOnly}
            onClick={() => toggle('bg')}
          >
            <span className={s.swatch} style={{ background: style.background ?? (depth === 0 ? '#0b0c0e' : '#ffffff') }} />
          </button>
          {popover === 'bg' && (
            <div className={s.popover} style={{ left: 0 }}>
              <div className={s.popGrid}>
                {NODE_COLORS.map((color) => (
                  <button
                    key={color.label}
                    type="button"
                    className={s.colorDot}
                    title={color.label}
                    aria-label={`背景：${color.label}`}
                    aria-pressed={(style.background ?? (depth === 0 ? '#0b0c0e' : '#ffffff')) === color.bg}
                    style={{ background: color.bg }}
                    onClick={() => {
                      onStyle({ background: color.bg, color: color.fg })
                      setPopover(null)
                    }}
                  />
                ))}
              </div>
              <label className={s.colorPickerWrap} title="自定义背景">
                <span className={s.swatchRainbow} />
                <input
                  type="color"
                  aria-label="自定义背景色"
                  value={style.background ?? '#ffffff'}
                  onChange={(event) => onStyle({ background: event.target.value })}
                />
              </label>
            </div>
          )}
        </div>

        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className={s.barBtn}
            aria-label="文字颜色"
            aria-pressed={popover === 'fg'}
            disabled={readOnly}
            onClick={() => toggle('fg')}
          >
            <span className={s.barBtnText} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
              A
              <span style={{ display: 'block', width: 13, height: 3.5, borderRadius: 999, background: style.color ?? '#0b0c0e', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.25)' }} />
            </span>
          </button>
          {popover === 'fg' && (
            <div className={s.popover} style={{ left: 0 }}>
              <div className={s.popGrid}>
                {NODE_COLORS.map((color) => (
                  <button
                    key={color.label}
                    type="button"
                    className={s.colorDot}
                    title={color.label}
                    aria-label={`文字颜色：${color.label}`}
                    aria-pressed={(style.color ?? '') === color.fg}
                    style={{ background: color.fg }}
                    onClick={() => {
                      onStyle({ color: color.fg })
                      setPopover(null)
                    }}
                  />
                ))}
              </div>
              <label className={s.colorPickerWrap} title="自定义文字颜色">
                <span className={s.swatchRainbow} />
                <input
                  type="color"
                  aria-label="自定义文字颜色"
                  value={style.color ?? '#0b0c0e'}
                  onChange={(event) => onStyle({ color: event.target.value })}
                />
              </label>
            </div>
          )}
        </div>

        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className={s.barBtn}
            aria-label="圆角"
            aria-pressed={popover === 'radius'}
            disabled={readOnly}
            onClick={() => toggle('radius')}
          >
            <Icon name="circle" />
          </button>
          {popover === 'radius' && (
            <div className={s.popover} style={{ left: 0 }}>
              {([
                ['sharp', '直角'],
                ['round', '圆角'],
                ['pill', '胶囊'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={s.optionText}
                  aria-pressed={radius === value}
                  style={{ minWidth: 40 }}
                  onClick={() => {
                    onStyle({ radius: value })
                    setPopover(null)
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className={s.barBtn}
            aria-label="形状"
            aria-pressed={popover === 'variant'}
            disabled={readOnly}
            onClick={() => toggle('variant')}
          >
            <Icon name="sticker" />
          </button>
          {popover === 'variant' && (
            <div className={s.popover} style={{ left: 0 }}>
              {([
                ['outline', '描边'],
                ['solid', '实心'],
                ['ghost', '无底'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={s.optionText}
                  aria-pressed={variant === value}
                  style={{ minWidth: 40 }}
                  onClick={() => {
                    onStyle({ variant: value })
                    setPopover(null)
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className={s.barBtn}
            aria-label="样式"
            aria-pressed={popover === 'preset'}
            disabled={readOnly}
            onClick={() => toggle('preset')}
          >
            <Icon name="shapes" />
          </button>
          {popover === 'preset' && (
            <div className={s.popover} style={{ left: 0 }}>
              <div className={s.popGrid}>
                {NODE_COLORS.map((color) => (
                  <button
                    key={color.label}
                    type="button"
                    className={s.colorDot}
                    title={color.label}
                    aria-label={`样式：${color.label}`}
                    style={{ background: color.bg }}
                    onClick={() => {
                      onStyle({ background: color.bg, color: color.fg, variant: 'solid' })
                      setPopover(null)
                    }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        <span className={s.barSep} aria-hidden="true" />

        <button
          type="button"
          className={s.barBtn}
          aria-label="加粗"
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
            disabled={readOnly || fontSize <= 10}
            onClick={() => onStyle({ fontSize: Math.max(10, fontSize - 1) })}
          >
            −
          </button>
          <span className={s.stepperValue}>{fontSize}</span>
          <button
            type="button"
            className={s.stepperBtn}
            aria-label="增大字号"
            disabled={readOnly || fontSize >= 40}
            onClick={() => onStyle({ fontSize: Math.min(40, fontSize + 1) })}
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
            aria-pressed={align === value}
            disabled={readOnly}
            onClick={() => onStyle({ align: value })}
          >
            <Icon name={icon} />
          </button>
        ))}
      </div>

      <div className={s.barRow}>
        <button
          type="button"
          className={s.barBtn}
          aria-label="项目符号"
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
          aria-pressed={bullet === 'decimal'}
          disabled={readOnly}
          onClick={() => onStyle({ bullet: bullet === 'decimal' ? 'none' : 'decimal' })}
        >
          <Icon name="listOrdered" />
        </button>

        <span className={s.barSep} aria-hidden="true" />

        <button type="button" className={s.barBtn} aria-label="备注" aria-pressed={Boolean(node.note)} disabled={readOnly} onClick={onNote}>
          <Icon name="note" />
        </button>
        <button type="button" className={s.barBtn} aria-label="链接" aria-pressed={Boolean(node.hyperLink)} disabled={readOnly} onClick={onLink}>
          <Icon name="link" />
        </button>
        <button type="button" className={s.barBtn} aria-label="添加图片" aria-pressed={Boolean(node.image)} disabled={readOnly} onClick={onImage}>
          <Icon name="image" />
        </button>

        <button type="button" className={s.barBtn} aria-label="添加子节点" disabled={readOnly} onClick={onAddChild}>
          <Icon name="child" />
        </button>
        <button type="button" className={s.barBtn} aria-label="复制节点" disabled={readOnly} onClick={onDuplicate}>
          <Icon name="copy" />
        </button>
        <button type="button" className={s.barBtn} aria-label="删除节点" disabled={readOnly || depth === 0} onClick={onRemove}>
          <Icon name="trash" />
        </button>
      </div>
    </div>
  )
}
