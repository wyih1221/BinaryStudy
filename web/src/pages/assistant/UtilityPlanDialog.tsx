import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { focusApi, type FocusSession } from '../../api/focus'
import { fortuneApi, type FortuneDraw } from '../../api/fortune'
import { Modal } from '../../components/Modal'
import { mmss } from '../../lib/time'
import { toast } from '../../lib/toast'
import { useFocusTimer } from '../focus/FocusTimerProvider'
import styles from './AssistantPage.module.css'

export interface UtilityPlan {
  action: 'start_timer' | 'pause_timer' | 'resume_timer' | 'end_timer' | 'delete_fortune' | 'delete_focus'
  mode?: 'focus' | 'break'
  minutes?: number
  label?: string
  id?: number
  keyword?: string
}

const ACTION_TITLES: Record<UtilityPlan['action'], string> = {
  start_timer: '专注计时器 · 开始',
  pause_timer: '专注计时器 · 暂停',
  resume_timer: '专注计时器 · 继续',
  end_timer: '专注计时器 · 提前结束',
  delete_fortune: '每日一签 · 删除记录',
  delete_focus: '专注计时 · 删除记录',
}

export function UtilityPlanDialog({
  plan,
  owner,
  report,
  close,
}: {
  plan: UtilityPlan
  owner: number
  report?: (status: 'success' | 'failed' | 'download') => void
  close: () => void
}) {
  const client = useQueryClient()
  const { mode, label, left, timerActive, saving, endTimer } = useFocusTimer()
  const [fortunes, setFortunes] = useState<FortuneDraw[]>([])
  const [sessions, setSessions] = useState<FocusSession[]>([])
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [loading, setLoading] = useState(plan.action !== 'end_timer')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      if (plan.action === 'end_timer') {
        setLoading(false)
        return
      }
      setFortunes([])
      setSessions([])
      setSelectedIds([])
      setLoading(true)
      setError('')
      try {
        if (plan.action === 'delete_fortune') {
          const res = await fortuneApi.list({ level: '', keyword: plan.keyword ?? '' }, 1, 20)
          if (!active) return
          const list = plan.id != null ? res.items.filter((item) => item.id === plan.id) : res.items
          if (plan.id != null && !list.length) throw new Error('当前列表找不到指定记录，请前往记录页核对后重试')
          setFortunes(list)
          setSelectedIds(list.length === 1 ? [list[0].id] : [])
        } else if (plan.action === 'delete_focus') {
          const res = await focusApi.list({ range: 'all', keyword: plan.keyword ?? '' }, 1, 20)
          if (!active) return
          const list = plan.id != null ? res.items.filter((item) => item.id === plan.id) : res.items
          if (plan.id != null && !list.length) throw new Error('当前列表找不到指定记录，请前往记录页核对后重试')
          setSessions(list)
          setSelectedIds(list.length === 1 ? [list[0].id] : [])
        }
      } catch (err) {
        report?.('failed')
        if (active) setError(err instanceof Error ? err.message : '加载记录失败')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [plan])

  function toggleId(id: number) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      if (plan.action === 'end_timer') {
        if (!timerActive || saving) throw new Error('没有可结束的计时')
        await endTimer()
        report?.('success')
        close()
        return
      }
      if (plan.action === 'delete_fortune') {
        for (const id of selectedIds) {
          await fortuneApi.remove(id)
        }
        await client.invalidateQueries({ queryKey: ['fortune', owner] })
        toast(selectedIds.length > 1 ? `已删除 ${selectedIds.length} 条抽签记录` : '已删除抽签记录', 'ok')
        report?.('success')
        close()
        return
      }
      if (plan.action === 'delete_focus') {
        for (const id of selectedIds) {
          await focusApi.remove(id)
        }
        await client.invalidateQueries({ queryKey: ['focus', owner] })
        toast(selectedIds.length > 1 ? `已删除 ${selectedIds.length} 条专注记录` : '已删除专注记录', 'ok')
        report?.('success')
        close()
      }
    } catch (err) {
      report?.('failed')
      setError(err instanceof Error ? err.message : '操作失败，请稍后重试')
    } finally {
      setBusy(false)
    }
  }

  const canConfirm = plan.action === 'end_timer' ? timerActive : selectedIds.length > 0

  return (
    <Modal
      open
      title={ACTION_TITLES[plan.action]}
      onClose={busy ? () => {} : close}
      footer={(
        <>
          {plan.action === 'delete_fortune' && (
            <Link to="/fortune" className="bh-btn bh-btn-ghost" onClick={close}>前往抽签页</Link>
          )}
          {(plan.action === 'delete_focus' || plan.action === 'end_timer') && (
            <Link to="/focus" className="bh-btn bh-btn-ghost" onClick={close}>前往专注页</Link>
          )}
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={close}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy || loading || !canConfirm} onClick={() => void confirm()}>
            {busy ? '处理中…' : plan.action === 'end_timer' ? '确认结束' : '确认删除'}
          </button>
        </>
      )}
    >
      {error && <p className="bh-hint" style={{ color: 'var(--bad)' }}>{error}</p>}
      {loading && <p className="bh-modal-text">正在加载记录…</p>}

      {!loading && plan.action === 'end_timer' && (
        <div className={styles.editCard}>
          {timerActive ? (
            <>
              <p className="bh-modal-text">
                当前正在{mode === 'focus' ? '专注' : '休息'}{label.trim() ? `（${label.trim()}）` : ''}，剩余时间 <strong>{mmss(left)}</strong>。
              </p>
              <p className="bh-hint">提前结束专注时，已满 1 分钟的记录会自动保存到专注历史。</p>
            </>
          ) : (
            <p className="bh-modal-text">当前没有正在进行的计时器。</p>
          )}
        </div>
      )}

      {!loading && plan.action === 'delete_fortune' && (
        <div className={styles.editCard}>
          {fortunes.length === 0 ? (
            <p className="bh-modal-text">未找到匹配的抽签记录。</p>
          ) : (
            fortunes.map((item) => (
              <label key={item.id} className="flex items-center gap-2 text-[13px]" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={selectedIds.includes(item.id)}
                  onChange={() => toggleId(item.id)}
                />
                <span className="min-w-0 flex-1 break-words font-bold">
                  [{item.level}] {item.title} · {item.subject}
                </span>
                <span className="bh-hint shrink-0">{item.wish}</span>
              </label>
            ))
          )}
        </div>
      )}

      {!loading && plan.action === 'delete_focus' && (
        <div className={styles.editCard}>
          {sessions.length === 0 ? (
            <p className="bh-modal-text">未找到匹配的专注记录。</p>
          ) : (
            sessions.map((item) => (
              <label key={item.id} className="flex items-center gap-2 text-[13px]" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={selectedIds.includes(item.id)}
                  onChange={() => toggleId(item.id)}
                />
                <span className="min-w-0 flex-1 break-words font-bold">
                  {item.label || '未命名专注'}
                </span>
                <span className="bh-hint shrink-0">
                  {Math.max(1, Math.round(item.actualSeconds / 60))} 分钟 · {item.status === 'completed' ? '已完成' : '提前结束'}
                </span>
              </label>
            ))
          )}
        </div>
      )}
    </Modal>
  )
}
