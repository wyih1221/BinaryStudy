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
  return `${Math.max(0.1, ms / 1000).toFixed(1)}s`
}

export function AssistantAvatarHeader({
  name,
  badge,
}: {
  name: string
  badge?: string
}) {
  return (
    <div className={styles.assistantHeader}>
      <span className={styles.assistantAvatar} aria-hidden="true">✦</span>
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
      <span className={styles.thinkingDots} aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className={styles.thinkingText}>{status || '正在思考…'}</span>
      <span className={styles.thinkingTimer}>{formatElapsed(elapsedMs)}</span>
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
  const timerText = elapsedMs && elapsedMs > 0 ? ` · ${formatElapsed(elapsedMs)}` : ''
  const title = streaming ? `深度思考中${timerText}` : `已深度思考${timerText}`

  return (
    <div className={styles.reasoningCard} data-streaming={streaming ? 'true' : undefined}>
      <button
        type="button"
        className={styles.reasoningToggle}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className={styles.reasoningBadge} aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2a7 7 0 0 0-4 12.74V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.26A7 7 0 0 0 12 2Z" />
            <path d="M9 21h6" />
          </svg>
        </span>
        <span className={styles.reasoningTitle}>{title}</span>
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
