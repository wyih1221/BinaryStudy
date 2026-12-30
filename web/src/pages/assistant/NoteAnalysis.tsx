import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { Pagination, useListPagination } from '../../components/Pagination'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { controlAnalysis, coverage, estimateCost, forceAnalysis, getAnalysis, getReport, previewAnalysis,
  type Action, type AnalysisConfig, type Job, type Limits, type Report } from './analysis'
import panel from '../dashboard/DashboardPage.module.css'
import styles from './NoteAnalysis.module.css'

function BudgetFields({ limits, change, priced }: {
  limits: Limits
  change: (limits: Limits) => void
  priced: boolean
}) {
  return (
    <div className={styles.pair}>
      <label>Token 上限
        <input className="bh-input" type="number" min="0" step="1" placeholder="不限" value={limits.tokenBudget || ''}
          onChange={e => change({ ...limits, tokenBudget: Number(e.target.value) })} />
      </label>
      {priced && <label>费用上限（元）
        <input className="bh-input" type="number" min="0" step="any" placeholder="不限" value={limits.costBudget || ''}
          onChange={e => change({ ...limits, costBudget: Number(e.target.value) })} />
      </label>}
    </div>
  )
}

export function AnalysisDialog({ owner, initial, model, start, close, hasExtras }: {
  owner: number
  initial: string
  model: { id: string; name: string }
  start: (config: AnalysisConfig) => Promise<void>
  close: () => void
  hasExtras: boolean
}) {
  const [goal, setGoal] = useState(initial)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [force, setForce] = useState(forceAnalysis(initial))
  const [limits, setLimits] = useState<Limits>({ tokenBudget: 0, costBudget: 0 })
  const [inputPrice, setInputPrice] = useState('')
  const [outputPrice, setOutputPrice] = useState('')
  const [stableGoal, setStableGoal] = useState(initial)
  useEffect(() => {
    const timer = window.setTimeout(() => setStableGoal(goal), 320)
    return () => window.clearTimeout(timer)
  }, [goal])
  const scope = { goal, model: model.id, force, from: from || undefined, to: to || undefined }
  const length = Array.from(goal).length
  const invalid = !goal.trim() ? '请填写分析目标' : length > 500 ? '分析目标最多 500 个字符' :
    from && to && from > to ? '开始日期不能晚于结束日期' : ''
  const quote = useQuery({
    queryKey: ['analysis-preview', owner, scope],
    queryFn: ({ signal }) => previewAnalysis(scope, signal),
    enabled: !invalid && stableGoal === goal, retry: false, gcTime: 0,
  })
  const create = useMutation({ mutationFn: start, retry: false })
  const priced = !!inputPrice && !!outputPrice
  const priceMissing = (!priced && (!!inputPrice || !!outputPrice)) ||
    (limits.costBudget > 0 && (Number(inputPrice) <= 0 || Number(outputPrice) <= 0))
  const ready = !invalid && !priceMissing && quote.isSuccess && quote.data.total > 0 && stableGoal === goal && !quote.isFetching
  const estimate = quote.data
  return (
    <Modal open wide title="全量分析笔记" disablePointerDismissal onClose={() => { if (!create.isPending) close() }}
      footer={<>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={create.isPending} onClick={close}>取消</button>
        <button type="submit" form="analysis-create" className="bh-btn bh-btn-grape" disabled={!ready || create.isPending}>
          {create.isPending ? '正在创建…' : '确认并开始'}
        </button>
      </>}>
      <form id="analysis-create" onSubmit={event => {
        event.preventDefault()
        if (ready && !create.isPending) create.mutate({ ...scope, ...limits, inputPrice: Number(inputPrice), outputPrice: Number(outputPrice) })
      }}>
        <fieldset className={styles.fields} disabled={create.isPending}>
          <label>分析目标 · {length}/500
            <textarea className="bh-textarea" rows={2} value={goal} onChange={event => {
              setGoal(event.target.value)
              if (forceAnalysis(event.target.value)) setForce(true)
            }} />
          </label>
          <div className={styles.pair}>
            <label>开始日期<input className="bh-input" type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
            <label>结束日期<input className="bh-input" type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
          </div>
          <label className={styles.check}>
            <input type="checkbox" checked={force} disabled={forceAnalysis(goal)} onChange={e => setForce(e.target.checked)} />
            重新阅读全文，跳过缓存
          </label>
          <div className={styles.scope} role="status">
            <strong>{from || to ? '日期范围内的正式笔记' : '全部正式笔记'} · {model.name}</strong>
            {invalid ? <p>{invalid}</p> : quote.isError ? <p role="alert">{quote.error.message}</p> :
              !estimate || stableGoal !== goal || quote.isFetching ? <p>正在估算…</p> :
                !estimate.total ? <p>没有符合条件的笔记</p> : <>
                  <p>共 {estimate.total} 篇 · {force ? '不使用缓存' : '预计复用缓存 ' + estimate.cached + ' 篇'}</p>
                  <p>预计 {estimate.estimatedTokens.toLocaleString()} Token（输入 {estimate.estimatedInput.toLocaleString()}，输出 {estimate.estimatedOutput.toLocaleString()}）</p>
                  {priced && <p>预计费用 {estimateCost(estimate, Number(inputPrice), Number(outputPrice)).toFixed(4)} 元</p>}
                </>}
          </div>
          <BudgetFields limits={limits} change={setLimits} priced />
          <details open={!!limits.costBudget || !!inputPrice || !!outputPrice}>
            <summary>模型单价（元 / 百万 Token）</summary>
            <div className={styles.pair}>
              <label>输入单价<input className="bh-input" type="number" step="any" min="0" value={inputPrice} onChange={e => setInputPrice(e.target.value)} /></label>
              <label>输出单价<input className="bh-input" type="number" step="any" min="0" value={outputPrice} onChange={e => setOutputPrice(e.target.value)} /></label>
            </div>
          </details>
          {priceMissing && <p role="alert">请填写两项单价。设置费用上限时，单价须大于 0。</p>}
          <p className="bh-hint">仅分析未删除的正式笔记。确认后会将笔记分批发送给所选模型，可能产生费用。预算留空或填 0 表示不限。</p>
          {hasExtras && <p role="alert">本次分析不包含附件、引用或本机草稿。</p>}
          {create.error && <p role="alert">{create.error.message}</p>}
        </fieldset>
      </form>
    </Modal>
  )
}

const stage = { running: '逐篇分析中', summarizing: '正在汇总', paused: '已暂停', cancelled: '已取消', partial: '部分完成', completed: '已完成' }
const state = { processed: '已分析', cached: '复用缓存', failed: '失败', pending: '待完成' }
const kind = { knowledge: '知识点', question: '原文疑问', resolved: '已解决', error: '错误', inference: '模型推断' }

function active(job: Job) {
  return job.status === 'running' || job.status === 'summarizing'
}

function Progress({ job }: { job: Job }) {
  const { complete, left, percent } = coverage(job)
  if (percent === null) return <p>没有符合条件的笔记</p>
  return (
    <div className={styles.progress}>
      <div className={styles.heading}>
        <strong>{stage[job.status]} · {complete}/{job.total} 篇</strong>
        <span>覆盖率 {percent}%</span>
      </div>
      <progress value={complete} max={job.total} aria-label="已覆盖笔记" />
      <p>本次分析 {job.processed} · 缓存 {job.cached} · 失败 {job.failed} · 未覆盖 {left}</p>
      <p>{job.estimated ? '估算用量' : '实际用量'} · 输入 {job.inputTokens.toLocaleString()} / 输出 {job.outputTokens.toLocaleString()} Token
        {job.reasoningTokens > 0 && ' · 推理 ' + job.reasoningTokens.toLocaleString()}
        {(job.inputPrice > 0 || job.outputPrice > 0) && ' · 约 ' + job.cost.toFixed(4) + ' 元'}
      </p>
      {active(job) && <p>{job.etaSeconds < 0 ? '正在估算剩余时间' : '预计剩余 ' + (job.etaSeconds < 60 ? job.etaSeconds + ' 秒' : Math.ceil(job.etaSeconds / 60) + ' 分钟')}</p>}
      {job.reason && <p role="status">{job.reason}</p>}
    </div>
  )
}

function ReportBody({ report }: { report: Report }) {
  const [tab, setTab] = useState('报告')
  const [subject, setSubject] = useState<string>()
  const selected = report.groups.find(group => group.subject === subject)
  const ids = selected && new Set(selected.noteIds)
  const notes = tab === '失败' ? report.notes.filter(note => note.status === 'failed')
    : ids ? report.notes.filter(note => ids.has(note.id)) : report.notes
  const page = useListPagination(notes, tab + subject, 15)
  return (
    <>
      <SegmentedSlider variant="gray" className={styles.tabs} aria-label="分析详情">
        {['报告', '来源', '失败'].map(label => (
          <button type="button" key={label} aria-pressed={label === tab} onClick={() => { setTab(label); setSubject(undefined) }}>{label}</button>
        ))}
      </SegmentedSlider>
      {tab === '报告' ? <>
        {report.job.status !== 'completed' && <strong>部分报告 · 尚未完成全部分析与汇总</strong>}
        {report.summary ? <p className={styles.text}>{report.summary}</p> : <p>暂未生成汇总，可在来源中查看逐篇进度。</p>}
        {report.groups.map(group => (
          <section key={group.subject} className={styles.scope}>
            <strong>{group.subject}</strong>
            <p className={styles.text}>{group.summary}</p>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => { setSubject(group.subject); setTab('来源') }}>
              查看 {group.noteIds.length} 篇来源
            </button>
          </section>
        ))}
      </> : <>
        {selected && <div className={styles.heading}><strong>{selected.subject}</strong>
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setSubject(undefined)}>全部来源</button>
        </div>}
        {!notes.length && <p>{tab === '失败' ? '暂无失败记录' : '没有符合条件的笔记'}</p>}
        <Pagination compact label="分析来源" page={page.page} pageCount={page.pageCount} onChange={page.setPage} />
        {page.items.map(note => (
          <details key={note.id} className={styles.note}>
            <summary>#{note.id} · {note.title || '无标题笔记'} · {state[note.status]} · {note.done}/{note.chunks} 块
              {note.error && <span role="alert"> · {note.error}</span>}
            </summary>
            <p>{note.changed && '原文已变更 · '}版本 <span title={note.version}>{note.version.slice(0, 12)}</span></p>
            {note.available && <Link to={'/notes/' + note.id} target="_blank" rel="noopener noreferrer">打开原文 ↗</Link>}
            {note.findings.map((finding, index) => (
              <section key={index} className={styles.scope}>
                <strong>{finding.subject} · {kind[finding.kind]}</strong>
                <p>{finding.summary}</p>
                <p className={styles.text}>第 {finding.start + 1}–{finding.end} 字符 · 「{finding.quote}」</p>
              </section>
            ))}
          </details>
        ))}
      </>}
    </>
  )
}

export function AnalysisCard({ id, owner }: { id: number; owner: number }) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [cancel, setCancel] = useState(false)
  const [limits, setLimits] = useState<Limits>()
  const key = ['note-analysis', owner, id]
  const result = useQuery({
    queryKey: key, queryFn: ({ signal }) => getAnalysis(id, signal),
    refetchInterval: query => query.state.data && active(query.state.data) ? 3000 : false,
    retry: false,
  })
  const report = useQuery({
    queryKey: [...key, 'report'], enabled: open, retry: false, staleTime: 0,
    queryFn: async ({ signal }) => {
      const data = await getReport(id, signal)
      if (!signal.aborted) client.setQueryData(key, data.job)
      return data
    },
    refetchInterval: query => query.state.data && active(query.state.data.job) ? 5000 : false,
  })
  const update = useMutation({
    mutationFn: (action: Action) => controlAnalysis(id, action, action === 'retry' || action === 'resume' ? limits : undefined),
    onSuccess: async job => {
      setCancel(false)
      setLimits(undefined)
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, job)
      await client.invalidateQueries({ queryKey: [...key, 'report'] })
    },
    retry: false,
  })
  const job = result.data
  const detail = report.data?.job
  const busy = update.isPending
  function close() {
    setOpen(false)
    setCancel(false)
    setLimits(undefined)
    update.reset()
    client.removeQueries({ queryKey: [...key, 'report'] })
  }
  if (result.isError) return <p role="alert">{result.error.message} <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void result.refetch()}>刷新任务</button></p>
  if (!job) return <p role="status">读取任务进度…</p>
  return (
    <section className={'v3-card ' + panel.panelCard}>
      <Progress job={job} />
      <div className={styles.heading}>
        <strong>全量分析笔记</strong>
        <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setOpen(true)}>查看详情</button>
      </div>
      {open && <Modal open wide title="笔记分析详情" onClose={close}>
        <div className={styles.fields}>
          {report.isError ? <p role="alert">{report.error.message}</p> : !detail || !report.data ? <p>正在读取报告…</p> : <>
            <strong>{detail.goal}</strong>
            <Progress job={detail} />
            <p>{detail.from || detail.to ? (detail.from || '不限') + ' 至 ' + (detail.to || '不限') : '全部正式笔记'} · {detail.force ? '跳过缓存' : '允许复用缓存'}</p>
            {(detail.status === 'paused' || detail.status === 'partial') &&
              <BudgetFields limits={limits ?? { tokenBudget: detail.tokenBudget, costBudget: detail.costBudget }}
                change={setLimits} priced={detail.inputPrice > 0 && detail.outputPrice > 0} />}
            {cancel ? <>
              <p>取消后不再派发新请求，已发出的请求仍可能产生费用。</p>
              <div className={styles.actions}>
                <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setCancel(false)}>返回</button>
                <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => update.mutate('cancel')}>确认取消</button>
              </div>
            </> : <div className={styles.actions}>
              {active(detail) && <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => update.mutate('pause')}>暂停</button>}
              {detail.status === 'paused' && <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => update.mutate('resume')}>继续分析</button>}
              {(active(detail) || detail.status === 'paused') && <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setCancel(true)}>取消任务</button>}
              {detail.status === 'partial' && <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => update.mutate('retry')}>重试失败项</button>}
            </div>}
            {update.error && <p role="alert">{update.error.message}</p>}
            <ReportBody report={report.data} />
          </>}
        </div>
      </Modal>}
    </section>
  )
}
