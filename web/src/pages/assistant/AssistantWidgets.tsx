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

export interface ProcessEntry {
  id: string
  kind: 'reasoning' | 'tool'
  content?: string
  tool?: string
  label?: string
  status?: 'running' | 'done'
  startedAt?: number
  durationMs?: number
}

export function formatElapsed(ms: number) {
  if (ms < 1000) {
    return `${Math.max(0.1, Math.floor(ms / 100) / 10).toFixed(1)} 秒`
  }
  const totalSec = Math.floor(ms / 1000)
  if (totalSec < 60) {
    return `${totalSec} 秒`
  }
  if (totalSec < 3600) {
    const m = Math.floor(totalSec / 60)
    const s = totalSec % 60
    return s > 0 ? `${m} 分钟 ${s} 秒` : `${m} 分钟`
  }
  if (totalSec < 86400) {
    const h = Math.floor(totalSec / 3600)
    const m = Math.floor((totalSec % 3600) / 60)
    return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`
  }
  const d = Math.floor(totalSec / 86400)
  const h = Math.floor((totalSec % 86400) / 3600)
  return h > 0 ? `${d} 天 ${h} 小时` : `${d} 天`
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
        <svg width="24" height="24" viewBox="0 0 36 36" fill="none">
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

function stripEllipsis(text: string) {
  return text.replace(/[….]+$/, '')
}

export function ThinkingIndicator({
  status,
}: {
  status: string
  elapsedMs?: number
}) {
  return (
    <div className={styles.thinkingBar} role="status" aria-live="polite">
      <span className={styles.thinkingText}>{stripEllipsis(status) || '正在思考'}</span>
    </div>
  )
}

export function ThinkingProcess({
  entries,
  fallbackTotalMs,
  streaming,
  expanded,
  onToggle,
}: {
  entries: ProcessEntry[]
  fallbackTotalMs?: number
  streaming?: boolean
  expanded: boolean
  onToggle: () => void
}) {
  if (entries.length === 0) return null

  let runningTool: ProcessEntry | undefined
  let toolCount = 0
  let entriesMs = 0
  for (const entry of entries) {
    if (entry.kind === 'tool') {
      toolCount += 1
      if (entry.status === 'running') runningTool = entry
    }
    if (entry.durationMs && entry.durationMs > 0) {
      entriesMs += entry.durationMs
    }
  }
  const hasTools = toolCount > 0
  const totalMs = entriesMs > 0 ? entriesMs : (fallbackTotalMs && fallbackTotalMs > 0 ? fallbackTotalMs : 0)
  const isActive = Boolean(runningTool || streaming)
  const summaryText = runningTool
    ? stripEllipsis(runningTool.label ?? '')
    : streaming
      ? `正在思考${totalMs > 0 ? ` · ${formatElapsed(totalMs)}` : ''}`
      : totalMs > 0
        ? `用时 ${formatElapsed(totalMs)}`
        : hasTools
          ? `已执行 ${toolCount} 步`
          : '已思考'

  return (
    <div className={styles.processBlock} data-active={isActive ? 'true' : undefined}>
      <button
        type="button"
        className={styles.processToggle}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className={styles.processSummary}>{summaryText}</span>
        <svg
          className={styles.processChevron}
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
        <div className={styles.processBody}>
          {entries.map((entry) =>
            entry.kind === 'reasoning' ? (
              <div key={entry.id} className={styles.processReasoning}>{entry.content}</div>
            ) : (
              <div key={entry.id} className={styles.toolStepItem} data-status={entry.status ?? 'done'}>
                <span className={styles.toolStepDot} aria-hidden="true" />
                <span className={styles.toolStepLabel}>{stripEllipsis(entry.label ?? '')}</span>
                {entry.durationMs != null && (
                  <span className={styles.toolStepTime}>{formatElapsed(entry.durationMs)}</span>
                )}
              </div>
            ),
          )}
        </div>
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

const referenceKindLabel: Record<ChatReference['kind'], string> = {
  note: '笔记',
  mistake: '错题',
  mindmap: '导图',
  file: '文件',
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
  onReference,
  referenceDisabled,
}: {
  images: ChatImage[]
  onRemove?: (index: number) => void
  onPreview?: (image: ChatImage) => void
  onReference?: (image: ChatImage, index: number) => void
  referenceDisabled?: boolean
}) {
  if (images.length === 0) return null
  return (
    <div className={styles.imageStrip} aria-label="附带图片">
      {images.map((img, idx) => (
        <div key={`${img.name ?? 'img'}-${idx}`} className={onReference ? styles.imageWithReference : undefined}>
          <div className={styles.imageThumb}>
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
          {onReference && (
            <button
              type="button"
              className={styles.textAction}
              aria-label={`引用图片 ${img.name || idx + 1}`}
              disabled={referenceDisabled}
              onClick={() => onReference(img, idx)}
            >
              引用
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
