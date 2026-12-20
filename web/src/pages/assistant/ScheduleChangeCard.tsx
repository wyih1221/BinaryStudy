import type { ScheduleChangeAction, ScheduleChangePlan } from './assistantApi'
import { Link } from 'react-router-dom'
import styles from './AssistantPage.module.css'

export function ScheduleChangeCard({ plan, disabled, onAction }: {
  plan: ScheduleChangePlan
  disabled: boolean
  onAction: (action: ScheduleChangeAction, revision: number) => void
}) {
  const retry = plan.retry
  const visible = retry ?? plan.items
  const pending = plan.status === 'pending' || Boolean(retry)
  const canConfirm = visible.some(item => !item.status)
  const canRetry = plan.status === 'applied' && !retry && plan.items.some(item => item.status === 'failed' &&
    (!plan.creation || item.request?.operation))
  const canReduceTags = plan.creation && plan.status !== 'cancelled' && !retry && plan.items.some(item => item.status === 'deferred')
  const noteRetry = retry?.some(item => !item.request?.operation)
  const subject = plan.creation ? '批量创建' : '课表修改'
  const submit = (action: ScheduleChangeAction) => onAction(action, plan.revision)

  return (
    <section className={styles.editCard} aria-label={subject}>
      <div className={styles.editHeader}>
        <strong className={styles.editTitle}>{retry ? (noteRetry ? '补建笔记预览' : '课表失败项重新预览') : pending ? subject + '预览' : subject + '结果'}</strong>
        <span className={styles.statusBadge} data-status={pending ? 'pending' : plan.status}>
          {pending ? '待确认' : plan.status === 'cancelled' ? '已取消' : '已核对'}
        </span>
      </div>
      <ul className={styles.editChanges} aria-label={subject + '明细'}>
        {visible.map(item => (
          <li key={item.index}>
            <strong>{item.label}</strong>
            {item.before && <div>修改前　{item.before}</div>}
            {item.after && <div>{item.status === 'deferred' ? '缩减候选　' : !plan.creation ? '修改后　' : ''}{item.after}</div>}
            {item.detail && <details><summary>查看内容</summary><div className={styles.editBodyPane}>{item.detail}</div></details>}
            {item.status === 'succeeded' && <div>成功，已回读核对</div>}
            {item.url && <Link to={item.url}>打开核对</Link>}
            {item.reason && <div>{item.status === 'failed' && '失败　'}{item.reason}</div>}
          </li>
        ))}
      </ul>
      {(pending || canRetry || canReduceTags) && (
        <div className={styles.editActions}>
          {pending && (
            <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={() => submit('cancel')}>
              {retry ? '取消重试' : '取消'}
            </button>
          )}
          {pending && visible.length > 0 && (
            <button type="button" className="bh-btn bh-btn-grape" disabled={disabled} onClick={() => submit('confirm')}>
              {!canConfirm ? '保存核对结果' : noteRetry ? '确认补建笔记' : retry ? '确认重试课表失败项' : plan.creation ? '确认批量创建' : '确认修改课表'}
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
    </section>
  )
}
