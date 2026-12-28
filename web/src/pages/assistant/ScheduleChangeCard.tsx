import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { ScheduleChangeAction, ScheduleChangePlan } from './assistantApi'
import styles from './AssistantPage.module.css'

type Item = ScheduleChangePlan['items'][number]

function compressWeeks(list: string) {
  const nums = list.trim().split(/\s+/).map(Number).filter(Number.isFinite).sort((a, b) => a - b)
  if (!nums.length) return list
  const ranges: string[] = []
  let start = nums[0]
  let end = nums[0]
  for (let i = 1; i < nums.length; i++) {
    if (nums[i] === end + 1) {
      end = nums[i]
    } else {
      ranges.push(start === end ? `${start}` : `${start}–${end}`)
      start = end = nums[i]
    }
  }
  ranges.push(start === end ? `${start}` : `${start}–${end}`)
  return ranges.join('、')
}

function formatMeta(text: string) {
  const cleaned = text.replace(/\(第\[([0-9\s]+)\]周\)/g, (_, nums: string) => `· 第 ${compressWeeks(nums)} 周`)
  const colorMatch = cleaned.match(/#[0-9a-fA-F]{6}/)
  if (!colorMatch) return cleaned.replace(/，\s*·/g, ' ·')
  const [hex] = colorMatch
  const rest = cleaned.replace(new RegExp(`,?\\s*${hex}`, 'i'), '').replace(/^[，,\s]+/, '').replace(/，\s*·/g, ' ·')
  return (
    <>
      <span className={styles.resultColorDot} style={{ background: hex }} aria-hidden="true" />
      {rest}
    </>
  )
}

function ItemIcon({ item }: { item: Item }) {
  const label = item.label
  if (label.includes('导图')) {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="6" height="6" rx="1" />
        <rect x="15" y="4" width="6" height="5" rx="1" />
        <rect x="15" y="15" width="6" height="5" rx="1" />
        <path d="M9 6h6M9 6c3 0 3 11.5 6 11.5" />
      </svg>
    )
  }
  if (label.includes('课程') || label.includes('课表') || item.request?.operation) {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </svg>
    )
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 13h8M8 17h5" />
    </svg>
  )
}

function StatusIcon({ status }: { status: 'ok' | 'pending' | 'err' | 'cancelled' }) {
  if (status === 'pending') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v4m0 4h.01" />
      </svg>
    )
  }
  if (status === 'err') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="m15 9-6 6m0-6 6 6" />
      </svg>
    )
  }
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12 4.5 4.5L19 7" />
    </svg>
  )
}

function CopyIcon({ copied }: { copied: boolean }) {
  return copied ? (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  ) : (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  )
}

function splitLabel(label: string) {
  const parts = label.split(/\s*·\s*/)
  if (parts.length >= 2) {
    return { tag: parts[0], title: parts.slice(1).join(' · ') }
  }
  return { tag: '', title: label }
}

export function ScheduleChangeCard({ plan, disabled, onAction }: {
  plan: ScheduleChangePlan
  disabled: boolean
  onAction: (action: ScheduleChangeAction, revision: number) => void
}) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null)
  const retry = plan.retry
  const visible = retry ?? plan.items
  const pending = plan.status === 'pending' || Boolean(retry)
  const canConfirm = visible.some(item => !item.status)
  const failedCount = visible.filter(item => item.status === 'failed').length
  const succeededCount = visible.filter(item => item.status === 'succeeded').length
  const canRetry = !plan.writeKind && plan.status === 'applied' && !retry && plan.items.some(item => item.status === 'failed' &&
    (!plan.creation || item.request?.operation))
  const canReduceTags = plan.creation && plan.status !== 'cancelled' && !retry && plan.items.some(item => item.status === 'deferred')
  const noteRetry = retry?.some(item => !item.request?.operation)
  const subject = plan.writeKind === 'notes' ? '笔记改动' : plan.writeKind === 'papers' ? '练习组卷' : plan.creation ? '创建' : '课表修改'
  const groupLabel = plan.creation ? '批量创建' : subject
  const submit = (action: ScheduleChangeAction) => onAction(action, plan.revision)

  const headerState: 'ok' | 'pending' | 'err' | 'cancelled' = pending
    ? 'pending'
    : plan.status === 'cancelled'
      ? 'cancelled'
      : failedCount > 0
        ? 'err'
        : 'ok'

  const headerText = retry
    ? (noteRetry ? `待确认补建笔记（${visible.length} 项）` : `待确认重试（${visible.length} 项）`)
    : pending
      ? `待确认 ${visible.filter(item => !item.status).length} 项${subject}`
      : plan.status === 'cancelled'
        ? `已取消 ${visible.length} 项${subject}`
        : failedCount > 0
          ? `完成 ${succeededCount} 项，${failedCount} 项失败`
          : `已完成 ${succeededCount || visible.length} 项${subject}`

  const badgeText = pending ? '待确认' : plan.status === 'cancelled' ? '已取消' : failedCount > 0 ? '部分失败' : '已完成'

  async function copyLink(item: Item) {
    if (!item.url) return
    const fullUrl = item.url.startsWith('http') ? item.url : `${window.location.origin}${item.url}`
    await navigator.clipboard.writeText(fullUrl)
    setCopiedIndex(item.index)
    window.setTimeout(() => setCopiedIndex(current => (current === item.index ? null : current)), 1800)
  }

  return (
    <details className={styles.resultCard} open aria-label={groupLabel}>
      <summary className={styles.resultSummary}>
        <span className={styles.resultSummaryLeft}>
          <span className={styles.resultStatusIcon} data-state={headerState}>
            <StatusIcon status={headerState} />
          </span>
          <span className={styles.resultSummaryTitle}>{headerText}</span>
        </span>
        <span className={styles.resultSummaryRight}>
          <span className={styles.statusBadge} data-status={failedCount > 0 && !pending ? 'failed' : pending ? 'pending' : plan.status}>
            {badgeText}
          </span>
          <svg className={styles.resultChev} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </summary>

      <ul className={styles.resultList} aria-label={groupLabel + '明细'}>
        {visible.map(item => {
          const { tag, title } = splitLabel(item.label)
          const showBefore = item.before && item.before !== '无' && !plan.creation
          const metaParts: React.ReactNode[] = []
          if (tag) metaParts.push(tag)
          if (item.after) {
            metaParts.push(
              item.status === 'deferred'
                ? `缩减候选 · ${item.after}`
                : !plan.creation
                  ? `修改后 ${item.after}`
                  : formatMeta(item.after),
            )
          }
          return (
            <li key={item.index} className={styles.resultRow}>
              <span className={styles.resultItemIcon} aria-hidden="true">
                <ItemIcon item={item} />
              </span>
              <div className={styles.resultRowMain}>
                <div className={styles.resultRowTitle}>{title}</div>
                {(metaParts.length > 0 || showBefore) && (
                  <div className={styles.resultRowSub}>
                    {showBefore && <span>修改前 {item.before}</span>}
                    {metaParts.map((part, idx) => (
                      <span key={idx} className={styles.resultMetaPart}>
                        {(idx > 0 || showBefore) && <span aria-hidden="true">·</span>}
                        {part}
                      </span>
                    ))}
                  </div>
                )}
                {item.reason && item.status !== 'succeeded' && (
                  <div className={item.status === 'failed' ? styles.resultReasonErr : styles.resultRowSub}>
                    {item.status === 'failed' ? `失败：${item.reason}` : item.reason}
                  </div>
                )}
                {(plan.writeKind || plan.creation) && item.detail && (
                  <details className={styles.resultRowSub}>
                    <summary>查看改动内容</summary>
                    <span className={styles.resultDetailText}>{item.detail}</span>
                  </details>
                )}
              </div>
              <div className={styles.resultRowActions}>
                {plan.creation && pending && !retry && !item.status && visible.length > 1 && (
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={() => submit(`skip:${item.index}`)}>取消此项</button>
                )}
                {item.status === 'failed' && (
                  <span className={styles.resultStatusIcon} data-state="err" aria-label="失败">
                    <StatusIcon status="err" />
                  </span>
                )}
                {item.url && (
                  <>
                    <button
                      type="button"
                      className={styles.iconActionBtn}
                      aria-label={copiedIndex === item.index ? '已复制链接' : '复制链接'}
                      title={copiedIndex === item.index ? '已复制链接' : '复制链接'}
                      data-copied={copiedIndex === item.index ? 'true' : undefined}
                      onClick={() => void copyLink(item)}
                    >
                      <CopyIcon copied={copiedIndex === item.index} />
                    </button>
                    <Link
                      className={styles.iconActionBtn}
                      to={item.url}
                      aria-label={`打开${title}`}
                      title="打开"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M5 12h14" />
                        <path d="m12 5 7 7-7 7" />
                      </svg>
                    </Link>
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {(pending || canRetry || canReduceTags) && (
        <div className={styles.resultFoot}>
          {pending && (
            <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={() => submit('cancel')}>
              {retry ? '取消重试' : '取消'}
            </button>
          )}
          {pending && visible.length > 0 && (
            <button type="button" className="bh-btn bh-btn-grape" disabled={disabled} onClick={() => submit('confirm')}>
              {!canConfirm ? '保存核对结果' : plan.writeKind ? `确认${subject}` : noteRetry ? '确认补建笔记' : retry ? '确认重试课表失败项' : plan.creation ? '确认批量创建' : '确认修改课表'}
            </button>
          )}
          {canRetry && (
            <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={() => submit('retry')}>
              重新预览课表失败项
            </button>
          )}
          {canReduceTags && (
            <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={() => submit('reduce-note-tags')}>
              减少标签并预览笔记
            </button>
          )}
        </div>
      )}
    </details>
  )
}
