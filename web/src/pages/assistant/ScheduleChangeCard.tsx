import type { ScheduleChangePlan, TitleRenameAction } from './assistantApi'
import styles from './AssistantPage.module.css'

export function ScheduleChangeCard({ plan, disabled, onAction }: {
  plan: ScheduleChangePlan
  disabled: boolean
  onAction: (action: TitleRenameAction, revision: number) => void
}) {
  const retry = plan.retry
  const visible = retry ?? plan.items
  const pending = plan.status === 'pending' || Boolean(retry)
  const canConfirm = visible.some(item => !item.status)
  const canRetry = plan.status === 'applied' && !retry && plan.items.some(item => item.status === 'failed')
  const submit = (action: TitleRenameAction) => onAction(action, plan.revision)

  return (
    <section className={styles.editCard} aria-label="课表修改">
      <div className={styles.editHeader}>
        <strong className={styles.editTitle}>{retry ? '课表失败项重新预览' : pending ? '课表修改预览' : '课表修改结果'}</strong>
        <span className={styles.statusBadge} data-status={pending ? 'pending' : plan.status}>
          {pending ? '待确认' : plan.status === 'cancelled' ? '已取消' : '已核对'}
        </span>
      </div>
      <ul className={styles.editChanges} aria-label="课表改动明细">
        {visible.map(item => (
          <li key={item.index}>
            <strong>{item.label}</strong>
            {item.before && <div>修改前　{item.before}</div>}
            {item.after && <div>修改后　{item.after}</div>}
            {item.status === 'succeeded' && <div>成功，已回读核对</div>}
            {item.reason && <div>{item.status === 'failed' && '失败　'}{item.reason}</div>}
          </li>
        ))}
      </ul>
      {(pending || canRetry) && (
        <div className={styles.editActions}>
          {pending && (
            <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={() => submit('cancel')}>
              {retry ? '取消重试' : '取消'}
            </button>
          )}
          {pending && visible.length > 0 && (
            <button type="button" className="bh-btn bh-btn-grape" disabled={disabled} onClick={() => submit('confirm')}>
              {!canConfirm ? '保存核对结果' : retry ? '确认重试课表失败项' : '确认修改课表'}
            </button>
          )}
          {canRetry && (
            <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={() => submit('retry')}>
              重新预览课表失败项
            </button>
          )}
        </div>
      )}
    </section>
  )
}
