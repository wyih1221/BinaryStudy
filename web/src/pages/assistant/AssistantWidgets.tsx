import { useId } from 'react'
import type { ChatImage, ChatReference } from './assistantApi'
import styles from './AssistantPage.module.css'

export interface ToolStep {
  id: string
  tool?: string
  label: string
  status: 'running' | 'done'
  startedAt: number
  durationMs?: number
}

export function formatElapsed(ms: number) {
  if (ms < 1000) {
    return `${Math.max(0.1, Math.floor(ms / 100) / 10).toFixed(1)}s`
  }
  const totalSec = Math.floor(ms / 1000)
  if (totalSec < 60) {
    return `${totalSec}s`
  }
  if (totalSec < 3600) {
    const m = Math.floor(totalSec / 60)
    const s = totalSec % 60
    return s > 0 ? `${m}m ${s}s` : `${m}m`
  }
  if (totalSec < 86400) {
    const h = Math.floor(totalSec / 3600)
    const m = Math.floor((totalSec % 3600) / 60)
    return m > 0 ? `${h}h ${m}m` : `${h}h`
  }
  const d = Math.floor(totalSec / 86400)
  const h = Math.floor((totalSec % 86400) / 3600)
  return h > 0 ? `${d}d ${h}h` : `${d}d`
}

export function AssistantAvatarHeader({
  name,
  badge,
}: {
  name: string
  badge?: string
}) {
  const gradId = `bh-avatar-sparkle-${useId().replace(/:/g, '')}`
  return (
    <div className={styles.assistantHeader}>
      <span className={styles.assistantAvatar} aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 36 36" fill="none">
          <defs>
            <linearGradient id={gradId} x1="4" y1="4" x2="32" y2="32" gradientUnits="userSpaceOnUse">
              <stop stopColor="var(--grape)" />
              <stop offset="1" stopColor="var(--sky)" />
            </linearGradient>
          </defs>
          <path
            d="M15.5 4.5c.35 4.55 3.45 7.65 8 8-4.55.35-7.65 3.45-8 8-.35-4.55-3.45-7.65-8-8 4.55-.35 7.65-3.45 8-8Z"
            fill={`url(#${gradId})`}
          />
          <path
            d="M27.5 18.5c.22 2.65 1.85 4.28 4.5 4.5-2.65.22-4.28 1.85-4.5 4.5-.22-2.65-1.85-4.28-4.5-4.5 2.65-.22 4.28-1.85 4.5-4.5Z"
            fill={`url(#${gradId})`}
            opacity="0.82"
          />
        </svg>
      </span>
      <span className={styles.assistantIdentity}>{name}</span>
      {badge && <span className={styles.stoppedBadge}>{badge}</span>}
    </div>
  )
}

export function ThinkingIndicator({
  status,
  elapsedMs,
}: {
  status: string
  elapsedMs: number
}) {
  return (
    <div className={styles.thinkingBar} role="status" aria-live="polite">
      <span className={styles.thinkingText}>{status || '正在思考…'}</span>
      <span className={styles.thinkingTimer}>· {formatElapsed(elapsedMs)}</span>
    </div>
  )
}

export function ToolStepsBar({
  steps,
  expanded,
  onToggle,
}: {
  steps: ToolStep[]
  expanded: boolean
  onToggle: () => void
}) {
  if (steps.length === 0) return null
  const runningStep = steps.find((step) => step.status === 'running')
  const totalMs = steps.reduce((sum, step) => sum + (step.durationMs ?? 0), 0)
  const summaryText = runningStep
    ? runningStep.label
    : `已调用 ${steps.length} 个工具步骤${totalMs > 0 ? ` · ${formatElapsed(totalMs)}` : ''}`

  return (
    <div className={styles.toolSteps}>
      <button
        type="button"
        className={styles.toolStepsToggle}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className={styles.toolStepsState} data-running={runningStep ? 'true' : 'false'} aria-hidden="true">
          {runningStep ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M21 12a9 9 0 1 1-6.219-8.56" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
        </span>
        <span className={styles.toolStepsSummary}>{summaryText}</span>
        <svg
          className={styles.toolStepsChevron}
          data-expanded={expanded ? 'true' : 'false'}
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {expanded && (
        <ul className={styles.toolStepsList} aria-label="工具调用步骤">
          {steps.map((step) => (
            <li key={step.id} className={styles.toolStepItem} data-status={step.status}>
              <span className={styles.toolStepDot} aria-hidden="true" />
              <span className={styles.toolStepLabel}>{step.label}</span>
              {step.durationMs != null && (
                <span className={styles.toolStepTime}>{formatElapsed(step.durationMs)}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function ErrorReplyCard({
  message,
  disabled,
  onRetry,
  onDismiss,
}: {
  message: string
  disabled?: boolean
  onRetry: () => void
  onDismiss: () => void
}) {
  return (
    <div className={styles.errorCard} role="alert">
      <div className={styles.errorCardHead}>
        <span className={styles.errorCardIcon} aria-hidden="true">!</span>
        <span className={styles.errorCardTitle}>请求未能完成</span>
      </div>
      <p className={styles.errorCardBody}>{message}</p>
      <div className={styles.errorCardActions}>
        <button type="button" className="bh-btn bh-btn-grape" disabled={disabled} onClick={onRetry}>
          一键重试
        </button>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={onDismiss}>
          关闭
        </button>
      </div>
    </div>
  )
}

export function ReasoningCard({
  content,
  streaming,
  elapsedMs,
  expanded,
  onToggle,
}: {
  content: string
  streaming?: boolean
  elapsedMs?: number
  expanded: boolean
  onToggle: () => void
}) {
  if (!content) return null
  const timerText = elapsedMs && elapsedMs > 0 ? formatElapsed(elapsedMs) : ''
  const title = streaming
    ? `正在思考${timerText ? ` · ${timerText}` : ''}`
    : timerText
      ? `已思考 ${timerText}`
      : '已思考'

  return (
    <div className={styles.reasoningCard} data-streaming={streaming ? 'true' : undefined}>
      <button
        type="button"
        className={styles.reasoningToggle}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className={styles.reasoningTitle}>{title}</span>
        <svg
          className={styles.reasoningChevron}
          data-expanded={expanded ? 'true' : 'false'}
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="9 6 15 12 9 18" />
        </svg>
      </button>
      {expanded && (
        <div className={styles.reasoningBody}>{content}</div>
      )}
    </div>
  )
}

const referenceKindLabel: Record<ChatReference['kind'], string> = {
  note: '笔记',
  mistake: '错题',
  mindmap: '导图',
}

export function ReferenceChips({
  items,
  onRemove,
}: {
  items: ChatReference[]
  onRemove?: (kind: ChatReference['kind'], id: string) => void
}) {
  if (items.length === 0) return null
  return (
    <div className={styles.refChipsRow} aria-label="已引用资料">
      {items.map((item) => (
        <span key={`${item.kind}-${item.id}`} className={styles.refChip}>
          <span className={styles.refChipKind}>{referenceKindLabel[item.kind]}</span>
          <span className={styles.refChipTitle} title={item.title}>{item.title}</span>
          {onRemove && (
            <button
              type="button"
              className={styles.refChipRemove}
              aria-label={`移除引用 ${item.title}`}
              onClick={() => onRemove(item.kind, item.id)}
            >
              ×
            </button>
          )}
        </span>
      ))}
    </div>
  )
}

export function FollowUpSuggestions({
  items,
  disabled,
  onPick,
}: {
  items: string[]
  disabled?: boolean
  onPick: (prompt: string) => void
}) {
  if (items.length === 0) return null
  return (
    <div className={styles.followUpWrap} aria-label="追问建议">
      {items.map((item) => (
        <button
          key={item}
          type="button"
          className={styles.followUpChip}
          disabled={disabled}
          onClick={() => onPick(item)}
        >
          <span>{item}</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12h14" />
            <path d="m12 5 7 7-7 7" />
          </svg>
        </button>
      ))}
    </div>
  )
}

export async function compressImageFile(file: File): Promise<ChatImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('仅支持上传图片文件')
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('单张图片不能超过 12MB')
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('读取图片失败'))
    }
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片格式无法解析'))
    img.src = dataUrl
  })
  const maxSide = 1600
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth || 1, image.naturalHeight || 1))
  const width = Math.max(1, Math.round((image.naturalWidth || 1) * scale))
  const height = Math.max(1, Math.round((image.naturalHeight || 1) * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return { name: file.name, dataUrl }
  ctx.drawImage(image, 0, 0, width, height)
  const compressed = canvas.toDataURL('image/jpeg', 0.85)
  return { name: file.name, dataUrl: compressed.length < dataUrl.length ? compressed : dataUrl }
}

export function ImageAttachments({
  images,
  onRemove,
  onPreview,
}: {
  images: ChatImage[]
  onRemove?: (index: number) => void
  onPreview?: (image: ChatImage) => void
}) {
  if (images.length === 0) return null
  return (
    <div className={styles.imageStrip} aria-label="附带图片">
      {images.map((img, idx) => (
        <div key={`${img.name ?? 'img'}-${idx}`} className={styles.imageThumb}>
          <button
            type="button"
            className={styles.imageThumbBtn}
            title={img.name || '查看大图'}
            onClick={() => onPreview?.(img)}
          >
            <img src={img.dataUrl} alt={img.name || `图片 ${idx + 1}`} />
          </button>
          {onRemove && (
            <button
              type="button"
              className={styles.imageThumbRemove}
              aria-label={`移除图片 ${img.name || idx + 1}`}
              onClick={() => onRemove(idx)}
            >
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
