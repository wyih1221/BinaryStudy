import { useLayoutEffect, useState } from 'react'
import type { ChatImage, ChatReference } from './assistantApi'
import { AttachmentPreview } from './AttachmentControls'
import { isReadyFile } from './fileAttachment'
import attachmentStyles from './AttachmentControls.module.css'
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
  kind: 'reasoning' | 'tool' | 'phase'
  thinking?: string
  tool?: string
  label?: string
  status?: 'running' | 'done' | 'warning' | 'blocked' | 'skipped'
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
  return (
    <div className={styles.assistantHeader}>
      <img className={styles.assistantAvatar} src="/brand-logo.png" width="24" height="24" alt="" />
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
  waitingStatus,
  expanded,
  onToggle,
}: {
  entries: ProcessEntry[]
  fallbackTotalMs?: number
  streaming?: boolean
  waitingStatus?: string
  expanded: boolean
  onToggle: () => void
}) {
  let runningTool: ProcessEntry | undefined
  let firstReasoningStart: number | undefined
  let reasoningInProgress = false
  const hasTimeline = entries.some(entry => entry.kind !== 'phase')
  const hasStages = entries.some(entry => entry.kind === 'phase' && entry.tool === 'plan')
  let toolCount = 0
  let entriesMs = 0
  for (const entry of entries) {
    if (entry.kind === 'reasoning' && entry.startedAt != null) {
      firstReasoningStart ??= entry.startedAt
      reasoningInProgress ||= entry.durationMs == null
    } else if (entry.kind !== 'reasoning') {
      if (entry.kind === 'phase' && (hasTimeline || hasStages)) continue
      if (entry.status === 'running') runningTool = entry
      toolCount += 1
    }
    if (entry.durationMs && entry.durationMs > 0) {
      entriesMs += entry.durationMs
    }
  }
  const reasoningStart = reasoningInProgress ? firstReasoningStart : undefined
  const [timer, setTimer] = useState<{ start: number; seconds: number }>()
  useLayoutEffect(() => {
    if (reasoningStart == null) return
    const start = reasoningStart
    const tick = () => {
      const seconds = Math.floor(Math.max(0, performance.now() - start) / 1000)
      setTimer(previous => previous?.start === start && previous.seconds === seconds ? previous : { start, seconds })
    }
    tick()
    const id = window.setInterval(tick, 100)
    return () => window.clearInterval(id)
  }, [reasoningStart])
  if (entries.length === 0) return null

  const hasTools = toolCount > 0
  const totalMs = entriesMs > 0 ? entriesMs : (!hasStages && fallbackTotalMs && fallbackTotalMs > 0 ? fallbackTotalMs : 0)
  const isActive = Boolean(runningTool || reasoningStart != null || streaming)
  const summaryText = runningTool
    ? stripEllipsis(runningTool.label ?? '')
    : reasoningStart != null
      ? `正在思考 ${timer?.start === reasoningStart ? timer.seconds : 0} 秒`
      : streaming
        ? stripEllipsis(waitingStatus || '正在生成回复')
        : totalMs > 0
          ? `用时 ${formatElapsed(totalMs)}`
          : hasTools
            ? `已执行 ${toolCount} 步`
            : hasStages ? '任务进度' : '已思考'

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
          {entries.filter(entry => !hasTimeline || entry.kind !== 'phase' || entry.tool === 'plan' ||
            entry.status === 'blocked' || entry.status === 'warning' || entry.status === 'skipped').map((entry) =>
            entry.kind === 'reasoning' ? (
              <div key={entry.id} className={styles.processReasoning}>{entry.thinking}</div>
            ) : (
              <div key={entry.id} className={styles.toolStepItem} data-status={entry.status ?? 'done'}>
                <span className={styles.toolStepDot} aria-hidden="true" style={{
                  background: entry.status === 'blocked' ? 'var(--state-error)'
                    : entry.status === 'warning' ? 'var(--state-warning)'
                    : entry.status === 'skipped' ? 'var(--ink-faint)' : undefined,
                }} />
                <span className={styles.toolStepLabel}>{stripEllipsis(entry.label ?? '')}</span>
                {entry.durationMs != null && (entry.kind === 'tool' || (!hasTimeline && !hasStages)) && (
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

function ReferenceKindIcon({ kind, title, size }: { kind: ChatReference['kind']; title: string; size: number }) {
  const isSheet = kind === 'file' && /\.(xlsx|xls|csv)$/i.test(title)
  if (isSheet) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M3 9h18M3 15h18M9 3v18" />
      </svg>
    )
  }
  if (kind === 'mindmap') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="6" height="6" rx="1" />
        <rect x="15" y="4" width="6" height="5" rx="1" />
        <rect x="15" y="15" width="6" height="5" rx="1" />
        <path d="M9 6h6M9 6c3 0 3 11.5 6 11.5" />
      </svg>
    )
  }
  if (kind === 'mistake') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v4m0 4h.01" />
      </svg>
    )
  }
  if (kind === 'note') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4" />
        <path d="M2 6h4" />
        <path d="M2 10h4" />
        <path d="M2 14h4" />
        <path d="M2 18h4" />
        <path d="M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z" />
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 13h8M8 17h5" />
    </svg>
  )
}

export function ReferenceChips({
  items,
  onRemove,
  onRestore,
}: {
  items: ChatReference[]
  onRemove?: (kind: ChatReference['kind'], id: string) => void
  onRestore?: (ref: ChatReference, content: string) => void
}) {
  const [preview, setPreview] = useState<ChatReference>()
  if (items.length === 0) return null
  return (
    <>
      {preview && <AttachmentPreview item={preview} onClose={() => setPreview(undefined)} onRestore={onRestore} />}
      {items.map((item) => {
        const isSheet = item.kind === 'file' && /\.(xlsx|xls|csv)$/i.test(item.title)
        const accent = isSheet ? 'sheet' : item.kind
        return (
          <div
            key={`${item.kind}-${item.id}`}
            className={styles.refCard}
            title={`${referenceKindLabel[item.kind]} · ${item.title}`}
          >
            <div className={styles.refCardPreview} aria-hidden="true">
              <ReferenceKindIcon kind={item.kind} title={item.title} size={22} />
            </div>
            <div className={styles.refCardFoot}>
              <span className={styles.refCardDot} data-kind={accent} aria-hidden="true">
                <ReferenceKindIcon kind={item.kind} title={item.title} size={12} />
              </span>
              <span className={styles.refCardTitle}>{item.title}</span>
            </div>
            {isReadyFile(item) && (
              <button type="button" className={attachmentStyles.preview}
                aria-label={`预览原文 ${item.title}`} title={`预览原文 · ${item.title} · ${item.chars} 字符`}
                onClick={() => setPreview(item)} />
            )}
            {onRemove && (
              <button
                type="button"
                className={styles.imageThumbRemove}
                aria-label={`移除引用 ${item.title}`}
                onClick={() => onRemove(item.kind, item.id)}
              >
                ×
              </button>
            )}
          </div>
        )
      })}
    </>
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
    <>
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
    </>
  )
}
