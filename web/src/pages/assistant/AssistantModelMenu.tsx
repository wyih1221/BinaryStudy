import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import { Link } from 'react-router-dom'
import type { AIModelConfig } from '../../api/types'
import {
  ASSISTANT_THINKING_EFFORTS,
  DEFAULT_ASSISTANT_MODEL_CONFIG,
  type AssistantModelId,
  type AssistantThinkingEffort,
} from '../../stores/assistant'
import styles from './AssistantPage.module.css'

interface AssistantModelMenuProps {
  containerRef: RefObject<HTMLDivElement>
  models: AIModelConfig[]
  model: AssistantModelId
  thinkingEffort: AssistantThinkingEffort
  open: boolean
  disabled: boolean
  onToggle: () => void
  onSelectModel: (model: AssistantModelId) => void
  onSelectThinkingEffort: (effort: AssistantThinkingEffort) => void
}

const DOT_POSITIONS = ['13px', '50%', 'calc(100% - 13px)'] as const

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function AssistantModelMenu({
  containerRef,
  models,
  model,
  thinkingEffort,
  open,
  disabled,
  onToggle,
  onSelectModel,
  onSelectThinkingEffort,
}: AssistantModelMenuProps) {
  const [view, setView] = useState<'card' | 'models'>('card')
  const [dragProgress, setDragProgress] = useState<number | null>(null)
  const trackRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      setView('card')
      setDragProgress(null)
    }
  }, [open])

  const availableModels = models.length > 0 ? models : [DEFAULT_ASSISTANT_MODEL_CONFIG]
  const currentModelMeta =
    availableModels.find((m) => m.id === model) ??
    availableModels.find((m) => m.isDefault) ??
    availableModels[0]
  const supportsThinking = Boolean(currentModelMeta.supportsThinking)
  const rawEffortIndex = ASSISTANT_THINKING_EFFORTS.findIndex((e) => e.id === thinkingEffort)
  const effortIndex = rawEffortIndex >= 0 ? rawEffortIndex : 1
  const currentEffortMeta = ASSISTANT_THINKING_EFFORTS[effortIndex]
  const displayProgress = dragProgress ?? effortIndex / 2
  const reachedEffort: AssistantThinkingEffort =
    dragProgress === null
      ? currentEffortMeta.id
      : dragProgress >= 0.94
        ? 'high'
        : dragProgress >= 0.48
          ? 'medium'
          : 'low'

  function getRatioFromClientX(clientX: number) {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect) return null
    return clamp((clientX - rect.left - 13) / Math.max(1, rect.width - 26), 0, 1)
  }

  function updateFromClientX(clientX: number) {
    const ratio = getRatioFromClientX(clientX)
    if (ratio === null) return
    setDragProgress(ratio)
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    event.preventDefault()
    event.currentTarget.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
    updateFromClientX(event.clientX)
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragProgress === null) return
    updateFromClientX(event.clientX)
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const finalRatio = dragProgress ?? getRatioFromClientX(event.clientX)
    if (finalRatio !== null) {
      const nextEffort = ASSISTANT_THINKING_EFFORTS[Math.round(finalRatio * 2)].id
      if (nextEffort !== thinkingEffort) {
        onSelectThinkingEffort(nextEffort)
      }
    }
    setDragProgress(null)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    let nextIndex = effortIndex
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      nextIndex = Math.max(0, effortIndex - 1)
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      nextIndex = Math.min(ASSISTANT_THINKING_EFFORTS.length - 1, effortIndex + 1)
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = ASSISTANT_THINKING_EFFORTS.length - 1
    } else {
      return
    }
    event.preventDefault()
    const nextEffort = ASSISTANT_THINKING_EFFORTS[nextIndex].id
    if (nextEffort !== thinkingEffort) {
      onSelectThinkingEffort(nextEffort)
    }
  }

  const trackStyle = { '--effort-progress': String(displayProgress) } as CSSProperties

  return (
    <div ref={containerRef} className={styles.modelMenuWrap}>
      <button
        type="button"
        className={styles.modelTrigger}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          supportsThinking
            ? `选择模型与思考强度，当前 ${currentModelMeta.name}，思考强度${currentEffortMeta.label}`
            : `选择模型，当前 ${currentModelMeta.name}`
        }
        title={
          supportsThinking
            ? `${currentModelMeta.name} · 思考强度：${currentEffortMeta.label}`
            : `${currentModelMeta.name} · 不支持思考强度调节`
        }
        disabled={disabled}
        onClick={onToggle}
      >
        <span className={styles.modelDot} aria-hidden="true" />
        <span className={styles.modelTriggerLabel}>{currentModelMeta.name}</span>
        {supportsThinking && <span className={styles.modelTriggerTier}>{currentEffortMeta.label}</span>}
        <svg className={styles.modelChevron} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          className={styles.modelMenu}
          data-view={view}
          role="dialog"
          aria-label="模型与思考强度"
        >
          {view === 'card' ? (
            <>
              <div className={styles.modelCardHeader}>
                <div className={styles.modelEffortValue} aria-live="polite">
                  {supportsThinking ? currentEffortMeta.label : '标准'}
                </div>
                <button
                  type="button"
                  className={styles.modelSwitchBtn}
                  onClick={() => setView('models')}
                  aria-label={`切换模型，当前 ${currentModelMeta.name}`}
                >
                  <span className={styles.modelSwitchLabel}>{currentModelMeta.name}</span>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </button>
              </div>
              {supportsThinking ? (
                <div
                  className={styles.effortSlider}
                  role="slider"
                  tabIndex={0}
                  aria-label="思考强度"
                  aria-valuemin={0}
                  aria-valuemax={2}
                  aria-valuenow={effortIndex}
                  aria-valuetext={currentEffortMeta.label}
                  data-effort={reachedEffort}
                  data-dragging={dragProgress !== null ? 'true' : undefined}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerEnd}
                  onPointerCancel={handlePointerEnd}
                  onKeyDown={handleKeyDown}
                >
                  <div ref={trackRef} className={styles.effortTrack} style={trackStyle}>
                    <span className={styles.effortFill} aria-hidden="true" />
                    {ASSISTANT_THINKING_EFFORTS.map((item, index) => (
                      <span
                        key={item.id}
                        className={styles.effortDot}
                        style={{ left: DOT_POSITIONS[index] }}
                        data-passed={index < effortIndex ? 'true' : undefined}
                        data-active={index === effortIndex ? 'true' : undefined}
                        aria-hidden="true"
                      />
                    ))}
                    <span className={styles.effortThumb} aria-hidden="true" />
                  </div>
                </div>
              ) : (
                <div className={styles.modelDowngradeNote}>
                  当前模型不支持思考强度调节
                </div>
              )}
            </>
          ) : (
            <>
              <div className={styles.modelListHeader}>
                <button
                  type="button"
                  className={styles.modelBackBtn}
                  onClick={() => setView('card')}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                  <span>选择模型</span>
                </button>
              </div>
              <div className={styles.modelListItems}>
                {availableModels.map((item) => {
                  const selected = item.id === currentModelMeta.id
                  const caps = [
                    item.isDefault ? '默认' : item.modelId,
                    !item.supportsThinking ? '无思考调节' : '',
                    !item.supportsVision ? '纯文本' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={selected}
                      className={styles.modelMenuItem}
                      data-selected={selected ? 'true' : undefined}
                      onClick={() => {
                        onSelectModel(item.id)
                        setView('card')
                      }}
                    >
                      <span className={styles.composerMenuText}>
                        <span className={styles.composerMenuTitle}>{item.name}</span>
                        <span className={styles.composerMenuDesc}>{caps}</span>
                      </span>
                      {selected && (
                        <svg className={styles.modelCheck} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </button>
                  )
                })}
              </div>
              <div className={styles.modelManageFooter}>
                <Link to="/settings#ai-models" className={styles.modelManageLink} onClick={onToggle}>
                  管理模型配置
                </Link>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
