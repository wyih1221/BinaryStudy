import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { studyApi } from '../../api/study'
import type { Paper, Submission } from '../../api/study'
import { Modal } from '../../components/Modal'
import { Skeleton, SkeletonBlock } from '../../components/Skeleton/Skeleton'
import { useAuth } from '../../stores/auth'
import { toast } from '../../lib/toast'
import styles from './Study.module.css'

export const studyDate = (value: string) => new Date(value).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' })

export function PaperWorkspace({ paperId, manager }: { paperId: number; manager: boolean }) {
  const userId = useAuth(s => s.user?.id)
  const [params, setParams] = useSearchParams()
  const id = Number(params.get('attempt')) || null
  const client = useQueryClient()
  const [rosterPage, setRosterPage] = useState(1)
  const [starting, setStarting] = useState(false)
  const paper = useQuery({ queryKey: ['study', userId, 'paper', paperId], queryFn: () => studyApi.paper(paperId) })
  const attempts = useQuery({ queryKey: ['study', userId, 'attempts', paperId], queryFn: () => studyApi.attempts(paperId), enabled: !manager })
  const roster = useQuery({ queryKey: ['study', userId, 'roster', paperId, rosterPage], queryFn: () => studyApi.roster(paperId, rosterPage), enabled: manager })
  const submission = useQuery({ queryKey: ['study', userId, 'submission', id], queryFn: () => studyApi.submission(id!), enabled: id !== null, staleTime: 0 })

  function openAttempt(value: number | null) {
    const next = new URLSearchParams(params)
    if (value) next.set('attempt', String(value))
    else next.delete('attempt')
    setParams(next)
  }

  function update(row: Submission) {
    client.setQueryData(['study', userId, 'submission', row.id], row)
    void client.invalidateQueries({ queryKey: ['study', userId, 'attempts', paperId] })
    void client.invalidateQueries({ queryKey: ['study', userId, 'roster', paperId] })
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

  return <Skeleton pending={paper.isPending} label="正在读取卷面" placeholder={
    <section className={styles.card}><div className={styles.rowCopy}><SkeletonBlock width={168} height={24} /><SkeletonBlock width={216} /></div></section>
  }>
    {paper.isError ? <p role="alert">{paper.error.message}</p> : paper.data && renderPaper(paper.data)}
  </Skeleton>

  function renderPaper(data: Paper) {
  const unfinished = attempts.data?.find(a => !a.submittedAt)
  const canStart = !manager && !attempts.isPending && !attempts.isError &&
    (Boolean(unfinished) || (Date.parse(data.dueAt) > Date.now() && (attempts.data?.length ?? 0) < data.attemptLimit))

  return <section className={styles.card} aria-label="任务详情">
    <div className={styles.sectionHead}><div>
      <h2>{data.title}</h2>
      <p>{data.kind === 'exam' ? '考试' : '作业'} · {data.questions?.length ?? 0} 题 · 满分 {data.totalPoints} · 截止 {studyDate(data.dueAt)}</p>
      {data.kind === 'exam' && <p>限时 {data.durationMinutes} 分钟</p>}
    </div></div>
    {canStart && id !== unfinished?.id && <button type="button" className="bh-btn bh-btn-grape" disabled={starting} onClick={() => void start()}>
      {unfinished ? '继续作答' : '开始作答'}
    </button>}
    {!manager && <div className={styles.stack}>
      <h3>我的答卷</h3>
      {attempts.isError && <p role="alert">{attempts.error.message}</p>}
      {attempts.data?.length === 0 && <p>还没有答卷。</p>}
      {attempts.data?.map(item => <div className={styles.row} key={item.id}>
        <span>第 {item.attempt} 次 · {item.submittedAt ? '已提交' : '作答中'}</span>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={id === item.id} onClick={() => openAttempt(item.id)}>
          {id === item.id ? '查看中' : item.submittedAt ? '查看成绩' : '打开答卷'}
        </button>
      </div>)}
    </div>}
    {manager && <div className={styles.stack}>
      <h3>提交名单</h3>
      {roster.isError && <p role="alert">{roster.error.message}</p>}
      {roster.data?.items.length === 0 && <p>目前还没有答卷。</p>}
      {roster.data?.items.map(item => <div className={styles.row} key={item.id}>
        <span>{item.username} · 第 {item.attempt} 次 · {item.score != null ? item.score + ' 分' : item.status === 'in_progress' ? '作答中' : item.status === 'expired' ? '已到时' : '待评分'}</span>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={item.status === 'in_progress'} onClick={() => openAttempt(item.id)}>查看答卷</button>
      </div>)}
      {(rosterPage > 1 || roster.data?.hasMore) && <div className={styles.actions}>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={rosterPage === 1} onClick={() => setRosterPage(rosterPage - 1)}>上一页</button>
        <span>第 {rosterPage} 页</span>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={!roster.data?.hasMore} onClick={() => setRosterPage(rosterPage + 1)}>下一页</button>
      </div>}
    </div>}
    {id !== null && <Skeleton pending={submission.isPending} label="正在读取答卷" placeholder={
      <section className={styles.answer}><SkeletonBlock width={124} height={20} /><SkeletonBlock width="72%" /></section>
    }>
    {submission.isError && <p role="alert">{submission.error.message}</p>}
    {submission.data && submission.data.paperId !== paperId && <p role="alert">这份答卷不属于当前任务。</p>}
    {submission.data?.paperId === paperId && <AnswerWorkspace key={submission.data.id} paper={data} value={submission.data} manager={manager} onUpdate={update} />}
    </Skeleton>}
  </section>
  }
}

function AnswerWorkspace({ paper, value, manager, onUpdate }: {
  paper: Paper; value: Submission; manager: boolean; onUpdate: (value: Submission) => void
}) {
  const questions = paper.questions ?? []
  const [index, setIndex] = useState(0)
  const [draft, setDraft] = useState(value.answers['1'] ?? '')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [confirm, setConfirm] = useState(false)
  const [grade, setGrade] = useState(String(value.grades?.['1'] ?? ''))
  const [error, setError] = useState('')
  const deadline = Date.parse(value.expiresAt)
  const left = Math.max(0, Math.ceil((deadline - now) / 1000))
  const submitted = Boolean(value.submittedAt)
  const active = !manager && !submitted
  const number = index + 1
  const question = questions[index]
  const answer = value.answers[number] ?? ''
  const dirty = draft !== answer
  const analysis = value.analysis?.[number]

  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])

  useEffect(() => {
    if (!active || left > 0 || busy || error) return
    setBusy(true)
    studyApi.submission(value.id).then(row => {
      onUpdate(row)
      setConfirm(false)
    }).catch((error: unknown) => setError(error instanceof Error ? error.message : '未能更新交卷状态'))
      .finally(() => setBusy(false))
  }, [active, left, busy, error, value.id, onUpdate])

  async function perform(action: () => Promise<Submission>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { onUpdate(await action()) }
    catch (error) { setError(error instanceof Error ? error.message : '操作失败，请重试') }
    finally { setBusy(false) }
  }

  function move(next: number) {
    if (active && dirty) {
      setError('请先保存当前题的答案。')
      return
    }
    setIndex(next)
    setDraft(value.answers[next + 1] ?? '')
    setGrade(String(value.grades?.[next + 1] ?? ''))
    setError('')
  }

  if (!question) return null
  return <div className={styles.answer} aria-label="答卷">
    <div className={styles.sectionHead}>
      <h3>{submitted ? '答卷结果' : '第 ' + value.attempt + ' 次作答'}</h3>
      {active && <span aria-label="剩余时间">剩余 {Math.floor(left / 60)} 分 {left % 60} 秒</span>}
      {submitted && <strong>{value.score != null ? value.score + ' / ' + value.totalPoints + ' 分' : '已交卷，等待出分'}</strong>}
    </div>
    {questions.length > 1 && <div className={styles.questionNav}>
      <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || index === 0} onClick={() => move(index - 1)}>上一题</button>
      <select aria-label="选择题号" className="bh-input" disabled={busy} value={index} onChange={e => move(Number(e.target.value))}>
        {questions.map((_, i) => <option key={i} value={i}>第 {i + 1} 题{value.answers[i + 1] ? ' · 已保存' : ''}</option>)}
      </select>
      <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || index >= questions.length - 1} onClick={() => move(index + 1)}>下一题</button>
    </div>}
    <p className={styles.stem}>{number}. {question.stem}（{question.points} 分）</p>
    <Figures figures={question.figures} />
    {question.type === 'comprehensive' ? <textarea aria-label="综合题答案" className="bh-input" maxLength={8000}
      rows={4} readOnly={!active || left === 0 || busy} value={active ? draft : answer} onChange={e => setDraft(e.target.value)} />
      : (question.options ?? [{ key: 'true', text: '正确' }, { key: 'false', text: '错误' }]).map(option =>
        <label key={option.key} className={styles.pick}>
          <input type="radio" name={'study-answer-' + value.id} disabled={!active || left === 0 || busy}
            checked={(active ? draft : answer) === option.key} onChange={() => setDraft(option.key)} />
          <span>{question.type === 'choice' ? option.key + '. ' : ''}{option.text}{'figures' in option && <Figures figures={option.figures} />}</span>
        </label>)}
    {value.grades?.[number] !== undefined && <p>本题得分 {value.grades[number]} / {question.points}</p>}
    {analysis && <div className={styles.analysis}>
      {analysis.answer && <p>正确答案 {analysis.answer === 'true' ? '正确' : analysis.answer === 'false' ? '错误' : analysis.answer}</p>}
      {analysis.referenceAnswer && <p>参考答案 {analysis.referenceAnswer}</p>}
      {analysis.analysis && <p>{analysis.analysis}</p>}
      {analysis.scorePoints?.map((point, i) => <p key={i}>{i + 1}. {point}</p>)}
    </div>}
    {manager && submitted && Date.now() >= Date.parse(paper.dueAt) && question.type === 'comprehensive' && answer && <form className={styles.actions} onSubmit={e => {
      e.preventDefault()
      void perform(() => studyApi.grade(value.id, { [number]: Number(grade) }))
    }}>
      <label>评分<input className="bh-input" type="number" required min="0" max={question.points} value={grade} onChange={e => setGrade(e.target.value)} /></label>
      <button type="submit" className="bh-btn bh-btn-grape" disabled={busy}>保存评分</button>
    </form>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {active && <div className={styles.actions}>
      {!dirty && answer && <span role="status">本题已保存</span>}
      <button type="button" className="bh-btn bh-btn-ghost" disabled={!dirty || !left || busy} onClick={() => void perform(() => studyApi.answer(value.id, number, draft))}>保存本题</button>
      <button type="button" className="bh-btn bh-btn-grape" disabled={busy || !left} onClick={() => setConfirm(true)}>交卷</button>
    </div>}
    {confirm && <Modal open title="确认交卷" onClose={() => { if (!busy) setConfirm(false) }} footer={<>
      <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setConfirm(false)}>继续作答</button>
      <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void perform(async () => {
        if (dirty) await studyApi.answer(value.id, number, draft)
        const row = await studyApi.submit(value.id)
        setConfirm(false)
        return row
      })}>确认交卷</button>
    </>}>
      <p>交卷后本次答案无法修改。</p>{error && <p role="alert">{error}</p>}
    </Modal>}
  </div>
}

function Figures({ figures }: { figures?: string[] }) {
  return figures?.map((figure, index) => <img key={index} className={styles.figure}
    src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(figure)} alt={'题目附图 ' + (index + 1)} />)
}
