import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { studyApi, type Paper, type Submission } from '../../api/study'
import { Modal } from '../../components/Modal'
import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { toast } from '../../lib/toast'
import { UnsubmittedAnswer, useAnswerDraft } from '../../lib/useAnswerDraft'
import { classAttemptPath, classPaperPath, classSectionPath, withSearch } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'
import { loadPracticeSnapshot, usePracticeStore } from '../../stores/practice'
import styles from './Study.module.css'

export const studyDate = (value: string) => new Date(value).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' })

function toLocalDatetimeInput(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const statusLabel: Record<string, string> = {
  in_progress: '作答中',
  expired: '已到时',
  submitted: '待评分',
  graded: '已评分',
  returned: '已打回',
}

function refreshWrongBook(student: number) {
  if (useAuth.getState().user?.id !== student || !usePracticeStore.getState().loadedToken) return
  void loadPracticeSnapshot().catch(() => {
    if (useAuth.getState().user?.id === student) usePracticeStore.setState({ loadedToken: null })
  })
}

export function PaperWorkspace({ classId, paperId, manager }: { classId: number; paperId: number; manager: boolean }) {
  const userId = useAuth((s) => s.user?.id)
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { attemptId } = useParams()
  const id = Number(attemptId) || null
  const client = useQueryClient()
  const [managerTab, setManagerTab] = useState<'roster' | 'analytics'>('roster')
  const [rosterPage, setRosterPage] = useState(1)
  const [starting, setStarting] = useState(false)
  const [editing, setEditing] = useState<Paper>()
  const [editTitle, setEditTitle] = useState('')
  const [editDue, setEditDue] = useState('')
  const [editLimit, setEditLimit] = useState('1')
  const [editBusy, setEditBusy] = useState(false)
  const limit = Number(editLimit)
  const originalDue = editing && toLocalDatetimeInput(editing.dueAt)
  const shortened = Boolean(originalDue && editDue && editDue < originalDue)
  const canEdit = editTitle.trim() !== '' && Number.isFinite(Date.parse(editDue)) && !shortened &&
    Number.isInteger(limit) && limit >= 1 && limit <= 10
  const [reminding, setReminding] = useState(false)
  const [exporting, setExporting] = useState(false)

  const paper = useQuery({ queryKey: ['study', userId, 'paper', paperId], queryFn: () => studyApi.paper(paperId) })
  const attempts = useQuery({ queryKey: ['study', userId, 'attempts', paperId], queryFn: () => studyApi.attempts(paperId), enabled: !manager })
  const roster = useQuery({ queryKey: ['study', userId, 'roster', paperId, rosterPage], queryFn: () => studyApi.roster(paperId, rosterPage), enabled: manager })
  const analytics = useQuery({
    queryKey: ['study', userId, 'analytics', paperId],
    queryFn: () => studyApi.paperAnalytics(paperId),
    enabled: manager && managerTab === 'analytics',
  })
  const submission = useQuery({ queryKey: ['study', userId, 'submission', id], queryFn: () => studyApi.submission(id!), enabled: id !== null, staleTime: 0 })

  function openAttempt(value: number) {
    navigate(withSearch(classAttemptPath(classId, paperId, value), params))
  }

  function update(row: Submission, savedAnswer = false) {
    client.setQueryData(['study', userId, 'submission', row.id], row)
    if (savedAnswer) return
    if (!manager && row.submittedAt) {
      refreshWrongBook(row.userId)
      void client.invalidateQueries({ queryKey: ['study', userId, 'class-notices'] })
    }
    void client.invalidateQueries({ queryKey: ['study', userId, 'attempts', paperId] })
    void client.invalidateQueries({ queryKey: ['study', userId, 'roster', paperId] })
    void client.invalidateQueries({ queryKey: ['study', userId, 'analytics', paperId] })
  }

  async function start() {
    if (starting) return
    setStarting(true)
    try {
      const row = await studyApi.start(paperId)
      update(row)
      openAttempt(row.id)
    } catch (error) {
      toast(error instanceof Error ? error.message : '无法开始作答', 'error')
    } finally { setStarting(false) }
  }

  function openEdit(p: Paper) {
    setEditTitle(p.title)
    setEditDue(toLocalDatetimeInput(p.dueAt))
    setEditLimit(String(p.attemptLimit))
    setEditing(p)
  }

  async function saveEdit() {
    if (editBusy || !canEdit || !editing || editing.id !== paperId) return
    setEditBusy(true)
    try {
      await studyApi.updatePaper(paperId, {
        title: editTitle.trim() === editing.title ? undefined : editTitle.trim(),
        dueAt: editDue === originalDue ? undefined : new Date(editDue).toISOString(),
        attemptLimit: limit === editing.attemptLimit ? undefined : limit,
      })
      toast('任务已更新', 'ok')
      setEditing(undefined)
      void client.invalidateQueries({ queryKey: ['study', userId, 'paper', paperId] })
      void client.invalidateQueries({ queryKey: ['study', userId, 'papers', classId] })
      void client.invalidateQueries({ queryKey: ['study', userId, 'roster', paperId] })
      void client.invalidateQueries({ queryKey: ['study', userId, 'analytics', paperId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '更新失败', 'error')
    } finally { setEditBusy(false) }
  }

  async function remindUnsubmitted(userIds?: number[]) {
    if (reminding) return
    setReminding(true)
    try {
      const { remindedCount } = await studyApi.remindPaper(paperId, userIds ? { userIds } : {})
      toast(remindedCount > 0 ? `已向 ${remindedCount} 位未交成员发送提醒` : '所有成员都已提交', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '催交失败', 'error')
    } finally { setReminding(false) }
  }

  async function exportCSV(title: string) {
    if (exporting) return
    setExporting(true)
    let rows
    try {
      const result = await studyApi.exportRoster(paperId)
      if (result.hasMore) throw new Error('答卷名单不完整，请刷新后重试')
      rows = result.items
    } catch (error) {
      toast(error instanceof Error ? error.message : '导出失败，请重试', 'error')
      return
    } finally {
      setExporting(false)
    }
    if (!rows.length) {
      toast('目前还没有答卷')
      return
    }
    const header = ['用户名', '轮次', '状态', '得分', '提交时间', '打回原因']
    const lines = [header, ...rows.map((r) => [
      r.username,
      String(r.attempt),
      statusLabel[r.status] ?? r.status,
      r.score != null ? String(r.score) : '',
      r.submittedAt ? studyDate(r.submittedAt) : '',
      r.returnReason ?? '',
    ])]
    const csv = '\ufeff' + lines.map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${title}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (paper.isError) return <p className={styles.error} role="alert">{paper.error.message}</p>
  if (!paper.data) return null
  const data = paper.data
  if (data.classId !== classId) return <p className={styles.error} role="alert">这份试卷不属于当前班级。</p>
  const unfinished = attempts.data?.find((a) => !a.submittedAt)
  const hasReturned = Boolean(attempts.data?.[0]?.returnedAt)
  const validAttempts = (attempts.data ?? []).filter((a) => !a.returnedAt).length
  const canStart = !manager && !attempts.isPending && !attempts.isError &&
    (Boolean(unfinished) || ((Date.parse(data.dueAt) > Date.now() || hasReturned) && validAttempts < data.attemptLimit))

  const maxBucket = Math.max(1, ...(analytics.data?.scoreBuckets.map((b) => b.count) ?? [1]))

  return (
    <section className={`v3-card ${styles.card}`} aria-label="任务详情">
      <div className={styles.sectionHead}>
        <div className={styles.heroInfo}>
          <h2>{data.title}</h2>
          <span className={styles.metaText}>
            {data.kind === 'exam' ? '考试' : '作业'} · {data.questions?.length ?? 0} 题 · 满分 {data.totalPoints} · 截止 {studyDate(data.dueAt)}
            {data.kind === 'exam' ? ` · 限时 ${data.durationMinutes} 分钟` : ''}
          </span>
        </div>
        <div className={styles.actions}>
          {manager && (
            <>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => openEdit(data)}>编辑 / 延期</button>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={exporting} onClick={() => void exportCSV(data.title)}>{exporting ? '正在导出…' : '导出成绩 CSV'}</button>
            </>
          )}
          {id !== null && (
            <button type="button" className="bh-btn bh-btn-ghost"
              onClick={() => navigate(withSearch(classPaperPath(classId, paperId), params))}>返回任务</button>
          )}
        </div>
      </div>

      {canStart && id !== unfinished?.id && (
        <div className={styles.actions}>
          <button type="button" className="bh-btn bh-btn-grape" disabled={starting} onClick={() => void start()}>
            {unfinished ? '继续作答' : hasReturned ? '重新作答' : '开始作答'}
          </button>
        </div>
      )}

      {!manager && (
        <div className={styles.stackTight}>
          <h3>我的答卷</h3>
          {attempts.isError && <p className={styles.error} role="alert">{attempts.error.message}</p>}
          {attempts.data?.length === 0 && <div className={styles.empty}>还没有答卷</div>}
          {attempts.data?.map((item) => (
            <div className={styles.row} key={item.id}>
              <div className={styles.rowMain}>
                <div className={styles.badges}>
                  <span className={styles.rowTitle}>第 {item.attempt} 次</span>
                  <span className={`${styles.badge} ${item.returnedAt ? styles.badgeDanger : item.submittedAt ? styles.badgeOk : styles.badgeWarn}`}>
                    {item.returnedAt ? '已打回' : item.submittedAt ? '已提交' : '作答中'}
                  </span>
                </div>
                {item.returnReason && <span className={styles.smallMeta}>打回原因：{item.returnReason}</span>}
              </div>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={id === item.id} onClick={() => openAttempt(item.id)}>
                {id === item.id ? '查看中' : item.submittedAt ? '查看详情' : '打开答卷'}
              </button>
            </div>
          ))}
        </div>
      )}

      {manager && (
        <div className={styles.stack}>
          <div className={styles.toolbar}>
            <SegmentedSlider variant="gray">
              <button type="button" aria-pressed={managerTab === 'roster'} onClick={() => setManagerTab('roster')}>提交与批改</button>
              <button type="button" aria-pressed={managerTab === 'analytics'} onClick={() => setManagerTab('analytics')}>学情与讲评</button>
            </SegmentedSlider>
            <button type="button" className="bh-btn bh-btn-ghost" disabled={reminding} onClick={() => void remindUnsubmitted()}>
              一键催交未交成员
            </button>
          </div>

          {managerTab === 'roster' ? (
            <div className={styles.stackTight}>
              {roster.isError && <p className={styles.error} role="alert">{roster.error.message}</p>}
              {roster.data?.items.length === 0 && <div className={styles.empty}>目前还没有答卷</div>}
              {roster.data?.items.map((item) => (
                <div className={styles.row} key={item.id}>
                  <div className={styles.rowMain}>
                    <div className={styles.badges}>
                      <span className={styles.rowTitle}>{item.username}</span>
                      <span className={`${styles.badge} ${item.status === 'returned' ? styles.badgeDanger : item.status === 'graded' ? styles.badgeOk : styles.badgeWarn}`}>
                        {statusLabel[item.status] ?? item.status}
                      </span>
                      <span className={styles.smallMeta}>第 {item.attempt} 次</span>
                    </div>
                    {item.score != null && <span className={styles.smallMeta}>得分：{item.score} / {data.totalPoints}</span>}
                  </div>
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={item.status === 'in_progress'} onClick={() => openAttempt(item.id)}>
                    {item.status === 'submitted' ? '去批改' : '查看答卷'}
                  </button>
                </div>
              ))}
              {(rosterPage > 1 || roster.data?.hasMore) && (
                <div className={styles.actions}>
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={rosterPage === 1} onClick={() => setRosterPage(rosterPage - 1)}>上一页</button>
                  <span className={styles.smallMeta}>第 {rosterPage} 页</span>
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={!roster.data?.hasMore} onClick={() => setRosterPage(rosterPage + 1)}>下一页</button>
                </div>
              )}
            </div>
          ) : (
            <div className={styles.stack}>
              {analytics.isError && <p className={styles.error}>{analytics.error.message}</p>}
              {analytics.data && (
                <>
                  <div className={styles.kpiGrid}>
                    <div className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>提交率</span>
                      <span className={styles.kpiValue}>
                        {analytics.data.submittedCount}/{analytics.data.memberCount}
                      </span>
                    </div>
                    <div className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>平均分</span>
                      <span className={styles.kpiValue}>{analytics.data.avgScore ?? '—'}</span>
                    </div>
                    <div className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>最高分</span>
                      <span className={styles.kpiValue}>{analytics.data.maxScore ?? '—'}</span>
                    </div>
                    <div className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>最低分</span>
                      <span className={styles.kpiValue}>{analytics.data.minScore ?? '—'}</span>
                    </div>
                  </div>

                  <div className={styles.grid2}>
                    <div className={styles.subCard}>
                      <h3>分数分布</h3>
                      {analytics.data.scoreBuckets.map((b) => (
                        <div key={b.label} className={styles.barRow}>
                          <span>{b.label}</span>
                          <div className={styles.barTrack}>
                            <div className={styles.barFill} style={{ width: `${Math.round((b.count / maxBucket) * 100)}%` }} />
                          </div>
                          <span>{b.count} 人</span>
                        </div>
                      ))}
                    </div>

                    <div className={styles.subCard}>
                      <div className={styles.sectionHead}>
                        <h3>未交名单（{analytics.data.unsubmitted.length}）</h3>
                      </div>
                      {analytics.data.unsubmitted.length === 0 ? (
                        <p className={styles.metaText} style={{ margin: 0 }}>全员已提交</p>
                      ) : (
                        <div className={styles.badges}>
                          {analytics.data.unsubmitted.map((u) => (
                            <span key={u.userId} className={`${styles.badge} ${styles.badgeWarn}`}>{u.username}</span>
                          ))}
                        </div>
                      )}
                      {analytics.data.weakTopics.length > 0 && (
                        <>
                          <h3>薄弱知识点</h3>
                          <div className={styles.badges}>
                            {analytics.data.weakTopics.slice(0, 8).map((t, idx) => (
                              <span key={idx} className={`${styles.badge} ${styles.badgeDanger}`}>
                                {t.topic || t.subject} · 错误率 {t.errorRate}%
                              </span>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <div className={styles.subCard}>
                    <h3>高频错题讲评</h3>
                    <div className={styles.stackTight}>
                      {[...analytics.data.questionStats].sort((a, b) => b.errorRate - a.errorRate).map((q) => (
                        <details key={q.number} className={styles.subCard}>
                          <summary className={styles.sectionHead} style={{ cursor: 'pointer' }}>
                            <span className={styles.rowTitle}>第 {q.number} 题 · {q.subject || '综合'} ({q.points}分)</span>
                            <span className={`${styles.badge} ${q.errorRate >= 50 ? styles.badgeDanger : styles.badgeNeutral}`}>
                              错误率 {q.errorRate}% ({q.wrongCount}/{q.gradedCount})
                            </span>
                          </summary>
                          <QuestionMarkdown text={q.stem} />
                          {q.answer && <p className={styles.smallMeta}>参考答案：{q.answer}</p>}
                          {q.analysis && <QuestionMarkdown text={q.analysis} />}
                        </details>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {id !== null && submission.isError && <p className={styles.error} role="alert">{submission.error.message}</p>}
      {submission.data && submission.data.paperId !== paperId && <p className={styles.error} role="alert">这份答卷不属于当前任务。</p>}
      {submission.data?.paperId === paperId && (
        <AnswerWorkspace key={submission.data.id} classId={classId} paper={data} value={submission.data} manager={manager} onUpdate={update} />
      )}

      <Modal open={editing?.id === paperId} title="编辑任务 / 延期" onClose={() => { if (!editBusy) setEditing(undefined) }}
        footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={editBusy} onClick={() => setEditing(undefined)}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={editBusy || !canEdit} onClick={() => void saveEdit()}>保存</button>
        </>}>
        <div className={styles.stackTight}>
          <label className={styles.field}>标题
            <input className="bh-input" maxLength={100} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
          </label>
          <label className={styles.field}>截止时间
            <input className="bh-input" type="datetime-local" required min={originalDue} aria-invalid={shortened} value={editDue} onChange={(e) => setEditDue(e.target.value)} />
            {shortened && <span className={styles.error} role="alert">已发布任务的截止时间只能延后</span>}
          </label>
          <label className={styles.field}>允许提交次数
            <input className="bh-input" type="number" required min={1} max={10} aria-invalid={!Number.isInteger(limit) || limit < 1 || limit > 10} value={editLimit} onChange={(e) => setEditLimit(e.target.value)} />
          </label>
        </div>
      </Modal>
    </section>
  )
}

function AnswerWorkspace({ classId, paper, value, manager, onUpdate }: {
  classId: number; paper: Paper; value: Submission; manager: boolean; onUpdate: (value: Submission, savedAnswer?: boolean) => void
}) {
  const questions = paper.questions ?? []
  const [index, setIndex] = useState(0)
  const [finishError, setFinishError] = useState('')
  const lastCheck = useRef<number>()
  const [busy, setBusy] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [confirm, setConfirm] = useState(false)
  const [returnOpen, setReturnOpen] = useState(false)
  const [returnReason, setReturnReason] = useState('')
  const [grade, setGrade] = useState(String(value.grades?.['1'] ?? ''))
  const [comment, setComment] = useState(value.feedbacks?.['1']?.comment ?? '')
  const [error, setError] = useState('')

  const deadline = Date.parse(value.expiresAt)
  const left = Math.max(0, Math.ceil((deadline - now) / 1000))
  const submitted = Boolean(value.submittedAt)
  const active = !manager && !submitted
  const number = index + 1
  const question = questions[index]
  const answer = value.answers[number] ?? ''
  const { parts, change, dirty, error: saveError, flush, trySave, leaveDialog, conflictPanel } = useAnswerDraft(
    active ? `class.${value.id}.${number}` : undefined,
    [answer], deadline,
    async ([text], base) => {
      const saved = await studyApi.answer(value.id, number, text, base)
      onUpdate(saved, true)
      return [saved.answers[number] ?? '']
    },
  )
  const draft = parts ? parts[0] : answer
  const analysis = value.analysis?.[number]
  const fb = value.feedbacks?.[number]

  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])

  useEffect(() => {
    if (!active || left > 0 || busy || finishError || lastCheck.current === now) return
    lastCheck.current = now
    setBusy(true)
    setConfirm(false)
    setError('')
    // Even a failed save must not prevent the server from settling a timed-out attempt.
    void trySave().then(() => studyApi.submission(value.id)).then((row) => onUpdate(row))
      .catch((err: unknown) => setFinishError(err instanceof Error ? err.message : '未能更新交卷状态'))
      .finally(() => setBusy(false))
  }, [active, left, busy, finishError, now, value.id, onUpdate, trySave])

  async function perform(action: () => Promise<Submission>, msg?: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      onUpdate(await action())
      if (msg) toast(msg, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请重试')
    } finally { setBusy(false) }
  }

  async function move(next: number) {
    if (busy || next === index || (active && !left)) return
    if (active && dirty) {
      setBusy(true)
      try {
        await flush()
      } catch {
        return
      } finally {
        setBusy(false)
      }
    }
    setIndex(next)
    setGrade(String(value.grades?.[next + 1] ?? ''))
    setComment(value.feedbacks?.[next + 1]?.comment ?? '')
    setError('')
  }

  async function runAIGrade() {
    if (aiBusy) return
    setAiBusy(true)
    setError('')
    try {
      const updated = await studyApi.aiGrade(value.id, number)
      onUpdate(updated)
      toast('AI 辅助判分完成', 'ok')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'AI 判分失败', 'error')
    } finally { setAiBusy(false) }
  }

  async function syncWrong() {
    try {
      const { eligible, added } = await studyApi.syncWrongBook(value.id)
      refreshWrongBook(value.userId)
      if (eligible === 0) toast('没有可同步的错题，仅支持官方单选题', 'ok')
      else if (added === 0) toast('可同步的错题均已在错题本中', 'ok')
      else toast(`已同步 ${added} 道错题到错题本`, 'ok')
    } catch (err) {
      toast(err instanceof Error ? err.message : '同步失败', 'error')
    }
  }

  if (!question) return null
  return (
    <div className={styles.answer} aria-label="答卷">
      <div className={styles.sectionHead}>
        <div className={styles.badges}>
          <h3>{submitted ? '答卷结果' : '第 ' + value.attempt + ' 次作答'}</h3>
          {value.returnedAt && <span className={`${styles.badge} ${styles.badgeDanger}`}>已打回</span>}
        </div>
        <div className={styles.actions}>
          {active && <span className={styles.badge} aria-label="剩余时间">剩余 {Math.floor(left / 60)} 分 {left % 60} 秒</span>}
          {submitted && <strong>{value.score != null ? value.score + ' / ' + value.totalPoints + ' 分' : '已交卷，等待出分'}</strong>}
          {manager && submitted && !value.returnedAt && (
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setReturnOpen(true)}>打回重做</button>
          )}
          {!manager && submitted && !value.returnedAt && value.grades != null && (
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void syncWrong()}>错题同步到错题本</button>
          )}
        </div>
      </div>

      {value.returnReason && (
        <div className={styles.subCard}>
          <span className={styles.error}>打回原因：{value.returnReason}</span>
        </div>
      )}

      {questions.length > 1 && (
        <div className={styles.pillStrip}>
          {questions.map((q, i) => {
            const num = i + 1
            const g = value.grades?.[num]
            const cls = [styles.qPill]
            if (i === index) cls.push(styles.qPillActive)
            else if (submitted && g != null) cls.push(g >= q.points ? styles.qPillRight : styles.qPillWrong)
            else if (value.answers[num]) cls.push(styles.qPillSaved)
            return (
              <button key={num} type="button" className={cls.join(' ')} disabled={busy || (active && !left)} onClick={() => void move(i)}>{num}</button>
            )
          })}
        </div>
      )}

      <div className={styles.sectionHead}>
        <p className={styles.stem}>第 {number} 题（{question.points} 分）</p>
        <Link to={`${classSectionPath(classId, 'discussions')}?paperId=${paper.id}&questionNo=${number}`} className="bh-btn bh-btn-ghost">
          去答疑区问这题
        </Link>
      </div>

      <QuestionMarkdown text={question.stem} figures={question.figures} />

      {question.type === 'comprehensive' ? (
        <textarea aria-label="综合题答案" className="bh-input" maxLength={8000} rows={5}
          readOnly={!active || left === 0 || busy} value={active ? draft : answer} onChange={(e) => change([e.target.value], deadline - Date.now() < 3000)} />
      ) : (
        (question.options ?? [{ key: 'true', text: '正确' }, { key: 'false', text: '错误' }]).map((option) => (
          <label key={option.key} className={styles.pick}>
            <input type="radio" name={'study-answer-' + value.id} disabled={!active || left === 0 || busy}
              checked={(active ? draft : answer) === option.key} onChange={() => change([option.key], true)} />
            <div className={styles.pickText}>
              {question.type === 'choice' && <b>{option.key}.</b>}
              <QuestionMarkdown text={option.text} figures={'figures' in option ? option.figures : undefined} />
            </div>
          </label>
        ))
      )}

      {value.grades?.[number] !== undefined && (
        <p className={styles.stem}>本题得分：{value.grades[number]} / {question.points}</p>
      )}

      {fb?.comment && (
        <div className={styles.analysisBox}>
          <strong>教师评语</strong>
          <p style={{ margin: 0 }}>{fb.comment}</p>
        </div>
      )}

      {manager && fb?.aiFeedback && (
        <div className={styles.aiBox}>
          <div className={styles.sectionHead}>
            <strong>AI 建议（{fb.aiModel || '默认模型'}）{fb.aiScore != null ? `：${fb.aiScore} / ${question.points} 分` : ''}</strong>
            {fb.aiScore != null && (
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setGrade(String(fb.aiScore))}>采纳建议分</button>
            )}
          </div>
          <p style={{ margin: 0 }}>{fb.aiFeedback}</p>
        </div>
      )}

      {analysis && (
        <div className={styles.analysisBox}>
          {analysis.answer && <p style={{ margin: 0 }}><strong>正确答案：</strong>{analysis.answer === 'true' ? '正确' : analysis.answer === 'false' ? '错误' : analysis.answer}</p>}
          {analysis.referenceAnswer && <p style={{ margin: 0 }}><strong>参考答案：</strong>{analysis.referenceAnswer}</p>}
          {analysis.analysis && <QuestionMarkdown text={analysis.analysis} />}
          {analysis.scorePoints?.map((point, i) => <p key={i} style={{ margin: 0 }}>{i + 1}. {point}</p>)}
        </div>
      )}

      {manager && submitted && !value.returnedAt && question.type === 'comprehensive' && answer && (
        <form className={styles.subCard} onSubmit={(e) => {
          e.preventDefault()
          void perform(() => studyApi.grade(value.id, { [number]: Number(grade) }, { [number]: comment.trim() }), '已保存评分与评语')
        }}>
          <div className={styles.sectionHead}>
            <h3>批改本题</h3>
            <button type="button" className="bh-btn bh-btn-ghost" disabled={aiBusy} onClick={() => void runAIGrade()}>
              {aiBusy ? 'AI 判分中…' : 'AI 辅助判分'}
            </button>
          </div>
          <div className={styles.grid2}>
            <label className={styles.field}>得分（0-{question.points}）
              <input className="bh-input" type="number" required min={0} max={question.points} value={grade} onChange={(e) => setGrade(e.target.value)} />
            </label>
            <label className={styles.field}>评语（可选）
              <input className="bh-input" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
            </label>
          </div>
          <div className={styles.actions}>
            <button type="submit" className="bh-btn bh-btn-grape" disabled={busy}>保存评分与评语</button>
          </div>
        </form>
      )}

      {error && <p className={styles.error} role="alert">{error}</p>}
      {active && saveError && <p className={styles.error} role="alert">答案未保存，{saveError}</p>}
      {active && left > 0 && conflictPanel}
      {finishError && <div className={styles.actions}>
        <span className={styles.error} role="alert">交卷状态未确认，{finishError}</span>
        <button type="button" className="bh-btn bh-btn-ghost" onClick={() => {
          lastCheck.current = undefined
          setFinishError('')
        }}>重试确认交卷</button>
      </div>}
      {submitted && !manager && questions.map((_, i) => <UnsubmittedAnswer key={i}
        scope={`class.${value.id}.${i + 1}`} number={i + 1} saved={[value.answers[i + 1] ?? '']} />)}
      {leaveDialog}

      {questions.length > 1 && (
        <div className={styles.questionNav}>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || index === 0} onClick={() => move(index - 1)}>上一题</button>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || index >= questions.length - 1} onClick={() => move(index + 1)}>下一题</button>
        </div>
      )}

      {active && (
        <div className={styles.actions}>
          {!saveError && (parts || answer) && <span className={styles.smallMeta} role="status">{dirty ? '正在保存…' : '本题已保存'}</span>}
          <button type="button" className="bh-btn bh-btn-ghost" disabled={!dirty || !left || busy || Boolean(conflictPanel)} onClick={() => void trySave()}>{saveError ? '重试保存' : '保存本题'}</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy || !left} onClick={() => setConfirm(true)}>交卷</button>
        </div>
      )}

      {confirm && (
        <Modal open title="确认交卷" onClose={() => { if (!busy) setConfirm(false) }} footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setConfirm(false)}>继续作答</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void perform(async () => {
            await flush()
            const row = await studyApi.submit(value.id)
            setConfirm(false)
            return row
          })}>确认交卷</button>
        </>}>
          <p className={styles.metaText}>交卷后本次答案无法修改。</p>
          {error && <p className={styles.error} role="alert">{error}</p>}
        </Modal>
      )}

      <Modal open={returnOpen} title="打回重做" onClose={() => { if (!busy) setReturnOpen(false) }} footer={<>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setReturnOpen(false)}>取消</button>
        <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void perform(async () => {
          const row = await studyApi.returnSubmission(value.id, returnReason.trim())
          setReturnOpen(false)
          setReturnReason('')
          return row
        }, '已打回该答卷，成员可重新作答')}>确认打回</button>
      </>}>
        <label className={styles.field}>打回原因（可选）
          <textarea className="bh-input" maxLength={300} rows={3} placeholder="说明需要修正的地方" value={returnReason} onChange={(e) => setReturnReason(e.target.value)} />
        </label>
      </Modal>
    </div>
  )
}
