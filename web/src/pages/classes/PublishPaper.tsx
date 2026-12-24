import { DropdownSelect } from '../../components/DropdownSelect'
import { SearchInput } from '../../components/SearchInput'
import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { customQuestionApi, customSubjects } from '../../api/customQuestions'
import { request } from '../../api/http'
import type { Paper, PaperPick, PaperStrategy } from '../../api/study'
import { studyApi } from '../../api/study'
import type { Question } from '../../data/types'
import { useAuth } from '../../stores/auth'
import { Modal } from '../../components/Modal'
import styles from './Study.module.css'

type Pick = PaperPick & { label: string; key: string; stem?: string; figures?: string[] }

const strategyOptions: { value: PaperStrategy; label: string }[] = [
  { value: 'coverage', label: '知识点覆盖' },
  { value: 'difficulty', label: '难度梯度' },
  { value: 'weak', label: '薄弱点优先' },
]
const publishSteps = ['任务信息', '选择题目', '发布规则'] as const

export function PublishPaper({ classId, onClose, onPublish }: {
  classId: number; onClose: () => void; onPublish: (paper: Paper) => void
}) {
  const userId = useAuth(s => s.user?.id)
  const [draft, setDraft] = useState({
    title: '', kind: 'homework' as Paper['kind'], due: '', duration: 60, attempts: 1,
    release: 'after_due' as Paper['releaseMode'], showAnalysis: false, totalOnly: false,
  })
  const [mode, setMode] = useState<'random' | 'manual'>('random')
  const [random, setRandom] = useState({ subject: '', topic: '', count: 5, points: 2 })
  const [strategies, setStrategies] = useState<PaperStrategy[]>([])
  const [source, setSource] = useState<'official' | 'custom'>('official')
  const [keyword, setKeyword] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [picks, setPicks] = useState<Pick[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [step, setStep] = useState(0)
  const available = useQuery({
    queryKey: ['study', userId, 'paper-picker', classId, source, search, page],
    enabled: step === 1 && mode === 'manual',
    queryFn: async () => {
      if (source === 'custom') {
        const result = await customQuestionApi.list({
          keyword: search, subject: '', type: '', difficulty: '', topic: '', sort: 'newest',
        }, page)
        return { items: result.items.map((q): Pick => ({ key: 'custom-' + q.id, customId: q.id, label: q.stem, points: 2 })), hasMore: result.hasMore }
      }
      const result = await request<{ items: Question[]; hasMore: boolean }>('GET', '/api/questions?' +
        new URLSearchParams({ keyword: search, page: String(page), pageSize: '8' }))
      return { items: result.items.filter((q) => q.year).map((q): Pick => ({
        key: q.id, officialId: q.id, label: q.year + ' 年第 ' + q.number + ' 题', stem: q.stem, figures: q.figures, points: 2,
      })), hasMore: result.hasMore }
    },
  })

  function validateDetails() {
    if (!draft.title.trim()) return '请填写任务标题'
    const time = Date.parse(draft.due)
    if (!Number.isFinite(time) || time <= Date.now()) return '请选择未来的截止时间'
  }

  function submitStep() {
    if (busy) return
    const detailError = step !== 1 ? validateDetails() : undefined
    if (detailError) { setStep(0); setError(detailError); return }
    if (step !== 0 && mode === 'manual' && !picks.length) { setError('请至少选择一道题'); return }
    setError('')
    if (step < 2) setStep(step + 1)
    else void publish()
  }

  async function publish() {
    setBusy(true)
    try {
      const paper = await studyApi.publish({
        classId, title: draft.title.trim(), kind: draft.kind, dueAt: new Date(draft.due).toISOString(),
        durationMinutes: draft.kind === 'exam' ? draft.duration : 0, attemptLimit: draft.attempts,
        releaseMode: draft.release, showAnalysis: draft.showAnalysis, totalOnly: draft.totalOnly,
        ...(mode === 'manual'
          ? { questions: picks.map(({ officialId, customId, points }) => ({ officialId, customId, points })) }
          : { random: { ...random, strategies: strategies.length ? strategies : undefined } }),
      })
      onPublish(paper)
    } catch (error) {
      setError(error instanceof Error ? error.message : '发布失败')
      setBusy(false)
    }
  }

  return <Modal open wide disablePointerDismissal title="布置作业或考试" onClose={() => { if (!busy) onClose() }}
    footer={<>
      <button className="bh-btn bh-btn-ghost" type="button" disabled={busy} onClick={onClose}>取消</button>
      {step > 0 && <button className="bh-btn bh-btn-ghost" type="button" disabled={busy} onClick={() => { setError(''); setStep(step - 1) }}>上一步</button>}
      <button className="bh-btn bh-btn-grape" type="submit" disabled={busy} form="publish-paper">
        {step < 2 ? '下一步' : busy ? '发布中…' : '发布任务'}
      </button>
    </>}>
    <form id="publish-paper" className={styles.stack} onSubmit={(event) => { event.preventDefault(); submitStep() }}>
      <ol className={styles.publishSteps} aria-label="发布步骤">
        {publishSteps.map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined}>{label}</li>)}
      </ol>
      {step === 0 && <>
      <label className={styles.field}>任务标题<input className="bh-input" required maxLength={100} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
      <div className={styles.grid}>
        <label className={styles.field}>任务类型<DropdownSelect label="任务类型" className="w-full" value={draft.kind}
          items={[{ value: "homework", label: "作业" }, { value: "exam", label: "考试" }]}
          onValueChange={(nextValue) => setDraft({ ...draft, kind: nextValue as Paper['kind'] })} /></label>
        <label className={styles.field}>截止时间<input className="bh-input" type="datetime-local" required value={draft.due} onChange={e => setDraft({ ...draft, due: e.target.value })} /></label>
        {draft.kind === 'exam' && <label className={styles.field}>限时（分钟）<input className="bh-input" type="number" min="1" max="480" required value={draft.duration} onChange={e => setDraft({ ...draft, duration: Number(e.target.value) })} /></label>}
        <label className={styles.field}>提交次数<input className="bh-input" type="number" min="1" max="10" required value={draft.attempts} onChange={e => setDraft({ ...draft, attempts: Number(e.target.value) })} /></label>
      </div>
      </>}
      {step === 1 && <>
      <label className={styles.field}>组题方式<DropdownSelect label="组题方式" className="w-full" value={mode}
        items={[{ value: "random", label: "随机组题" }, { value: "manual", label: "手动选题" }]}
        onValueChange={(nextValue) => setMode(nextValue === 'manual' ? 'manual' : 'random')} /></label>
      {mode === 'random' ? <>
        <div className={styles.grid}>
          <label className={styles.field}>随机科目<DropdownSelect label="随机科目" className="w-full" value={random.subject}
            items={[{ value: "", label: "全部科目" }, ...customSubjects.map(s => ({ value: s, label: `${s}` }))]}
            onValueChange={(nextValue) => setRandom({ ...random, subject: nextValue })} /></label>
          <label className={styles.field}>知识点<input className="bh-input" placeholder="例如 栈" value={random.topic} onChange={e => setRandom({ ...random, topic: e.target.value })} /></label>
          <label className={styles.field}>题量<input className="bh-input" type="number" min="1" max="60" required value={random.count} onChange={e => setRandom({ ...random, count: Number(e.target.value) })} /></label>
          <label className={styles.field}>每题分值<input className="bh-input" type="number" min="1" max="100" required value={random.points} onChange={e => setRandom({ ...random, points: Number(e.target.value) })} /></label>
        </div>
        <fieldset className={styles.strategyField} disabled={busy}>
          <legend>组卷策略</legend>
          <div className={styles.strategyOptions}>
            {strategyOptions.map(({ value, label }) => (
              <label key={value}>
                <input type="checkbox" checked={strategies.includes(value)} onChange={(event) => {
                  setStrategies(event.target.checked ? [...strategies, value] : strategies.filter((strategy) => strategy !== value))
                }} />
                {label}
              </label>
            ))}
          </div>
          <p>可多选。留空时随机抽题。</p>
        </fieldset>
      </> : <div className={styles.stack}>
        <div className={styles.grid}>
          <label className={styles.field}>题目来源<DropdownSelect label="题目来源" className="w-full" value={source}
            items={[{ value: "official", label: "官方真题" }, { value: "custom", label: "我的题库" }]}
            onValueChange={(nextValue) => { setSource(nextValue === 'custom' ? 'custom' : 'official'); setPage(1) }} /></label>
          <label className={styles.field}>搜题<SearchInput maxLength={100} value={keyword} onChange={e => setKeyword(e.target.value)} /></label>
        </div>
        <button type="button" className="bh-btn bh-btn-ghost" onClick={() => { setSearch(keyword.trim()); setPage(1) }}>搜索题目</button>
        {available.isError && <p role="alert">{available.error.message}</p>}
        {available.data?.items.length === 0 && <p>没有匹配的题目。</p>}
        {available.data?.items.map(item => <label key={item.key} className={styles.pick}>
          <input type="checkbox" checked={picks.some(p => p.key === item.key)} disabled={picks.length >= 60 && !picks.some(p => p.key === item.key)}
            onChange={e => setPicks(e.target.checked ? [...picks, item] : picks.filter(p => p.key !== item.key))} />
          <div className={styles.pickText}>{item.label}{item.stem && <QuestionMarkdown text={item.stem} figures={item.figures} compact />}</div>
        </label>)}
        <div className={styles.actions}>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
          <span>第 {page} 页</span>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={!available.data?.hasMore} onClick={() => setPage(page + 1)}>下一页</button>
        </div>
        <strong>已选 {picks.length} 题</strong>
        {picks.map((p, index) => <label className={styles.pick} key={p.key}>
          <input className="bh-input" type="number" min="1" max="100" required aria-label={'第 ' + (index + 1) + ' 题分值'} value={p.points}
            onChange={e => setPicks(picks.map(x => x.key === p.key ? { ...x, points: Number(e.target.value) } : x))} />
          <div className={styles.pickText}>{p.label}{p.stem && <QuestionMarkdown text={p.stem} figures={p.figures} compact />}</div>
          <button type="button" className={styles.textButton} aria-label={'移除第 ' + (index + 1) + ' 题'} onClick={() => setPicks(picks.filter(x => x.key !== p.key))}>移除</button>
        </label>)}
      </div>}
      </>}
      {step === 2 && <>
        <div className={styles.row}>
          <strong>{draft.title.trim()}</strong>
          <span>{draft.kind === 'exam' ? '考试' : '作业'} · {mode === 'manual' ? picks.length : random.count} 题</span>
        </div>
        <label className={styles.field}>出分时间<DropdownSelect label="出分时间" className="w-full" value={draft.release}
          items={[{ value: "after_due", label: "截止后" }, { value: "immediate", label: "交卷后" }]}
          onValueChange={(nextValue) => setDraft({ ...draft, release: nextValue as Paper['releaseMode'] })} /></label>
        <div className={styles.actions}>
          <label><input type="checkbox" checked={draft.showAnalysis} disabled={draft.totalOnly} onChange={e => setDraft({ ...draft, showAnalysis: e.target.checked })} /> 显示解析</label>
          <label><input type="checkbox" checked={draft.totalOnly} onChange={e => setDraft({ ...draft, totalOnly: e.target.checked, showAnalysis: e.target.checked ? false : draft.showAnalysis })} /> 仅显示总分</label>
        </div>
      </>}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </form>
  </Modal>
}
