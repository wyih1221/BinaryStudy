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
