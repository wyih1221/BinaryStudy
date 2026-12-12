import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { LevelTag } from '../../components/LevelTag'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { request } from '../../api/http'
import { practicePapersApi, practicePapersKey, saveDemoPracticeAnswer } from '../../api/practicePapers'
import type { PracticeAttempt } from '../../api/practicePapers'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { summarize, usePracticeStore, useQuestionsWithHistory } from '../../stores/practice'
import { useAuth } from '../../stores/auth'
import type { AnswerRecord, Question } from '../../data/types'
import { PracticeOverview } from './PracticeOverview'

const ANSWER_CARD_PAGE_SIZE = 30

function ExamFigures({ figures }: { figures?: string[] }) {
  return figures?.map((svg, index) => (
    <img key={index} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
      alt={`题目附图 ${index + 1}`} style={{ display: 'block', maxWidth: '100%', height: 'auto', marginBlock: 8 }} />
  ))
}

interface AnswerSheetProps {
  items: Question[]
  answers: Record<string, AnswerRecord>
  cur: number
  page: number
  pageCount: number
  stats: { done: number; ok: number; total: number; rate: number }
  officialNumbers: boolean
  submitted: boolean
  busy: boolean
  onSelect: (index: number) => void
  onPage: (page: number) => void
  onSubmit: () => void
}

function AnswerSheet({ items, answers, cur, page, pageCount, stats, officialNumbers, submitted, busy, onSelect, onPage, onSubmit }: AnswerSheetProps) {
  const start = (page - 1) * ANSWER_CARD_PAGE_SIZE
  return (
    <div className="bh-sheet">
      <div className="bh-sheet-head">
        <b>答题卡</b>
        <span>{stats.done} / {stats.total} 已答</span>
      </div>

      <div className="bh-sheet-legend">
        <span><i className="is-cur" />当前</span>
        <span><i className="is-done" />答对</span>
        <span><i className="is-wrong" />答错</span>
        <span><i />未做</span>
      </div>

      <div className="bh-sheet-grid">
        {items.slice(start, start + ANSWER_CARD_PAGE_SIZE).map((item, index) => {
          const i = start + index
          const number = officialNumbers ? item.number ?? i + 1 : i + 1
          const record = answers[item.id]
          const state = record ? (record.ok ? ' is-done' : ' is-wrong') : ''
          return (
            <button
              key={item.id}
              type="button"
              className={`bh-sheet-num${state}${i === cur ? ' is-cur' : ''}`}
              aria-current={i === cur ? 'true' : undefined}
              aria-label={`第 ${number} 题${record ? (record.ok ? '（答对）' : '（答错）') : '（未做）'}`}
              disabled={busy}
              onClick={() => onSelect(i)}
            >
              {number}
            </button>
          )
        })}
      </div>

      {pageCount > 1 && (
        <div className="bh-sheet-pager">
          <button type="button" aria-label="上一组题目" disabled={page === 1} onClick={() => onPage(page - 1)}>‹</button>
          <label>
            <select aria-label="答题卡页码" value={page} onChange={(event) => onPage(Number(event.target.value))}>
              {Array.from({ length: pageCount }, (_, index) => (
                <option key={index} value={index + 1}>
                  {index * ANSWER_CARD_PAGE_SIZE + 1}–{Math.min((index + 1) * ANSWER_CARD_PAGE_SIZE, items.length)} 题
                </option>
              ))}
            </select>
            <span>/ {pageCount} 组</span>
          </label>
          <button type="button" aria-label="下一组题目" disabled={page === pageCount} onClick={() => onPage(page + 1)}>›</button>
        </div>
      )}

      <div className="bh-sheet-stats">
        <div><b>{stats.done}</b><span>已答</span></div>
        <div><b>{stats.ok}</b><span>答对</span></div>
        <div><b>{stats.done ? `${stats.rate}%` : '—'}</b><span>正确率</span></div>
      </div>

      <button type="button" className="bh-btn bh-btn-grape bh-btn-block" disabled={busy} onClick={onSubmit}>
        {submitted ? '查看本轮结果' : '交卷看结果'}
      </button>
    </div>
  )
}

export function PracticePage() {
  const [params] = useSearchParams()
  const attemptID = params.get('attempt')
  if (attemptID) return <PracticeAttemptPage key={attemptID} id={attemptID} />
  if (params.has('q') || params.get('mode') === 'redo-all') return <PracticeQuestions />
  return <PracticeOverview section={params.get('tab')} />
}

function PracticeAttemptPage({ id }: { id: string }) {
  const userId = useAuth((state) => state.user?.id)
  const catalog = usePracticeStore((state) => state.questions)
  const client = useQueryClient()
  const key = ['practice-attempt', userId, id]
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const attempt = await practicePapersApi.get(id)
      const byID = new Map(catalog.map((question) => [question.id, question]))
      const questions = await Promise.all(attempt.questionIds.map((questionID) =>
        byID.get(questionID) ?? request<Question>('GET', '/api/questions/' + encodeURIComponent(questionID))))
      return { ...attempt, questions }
    },
  })
  if (!query.data) {
    return <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main">
      <div className="app-page-content">
        <div className="bh-empty" role={query.isError ? 'alert' : 'status'}>
          {query.isError ? query.error.message : '正在加载本轮练习…'}
          {query.isError && <Link className="bh-btn bh-btn-ghost" to="/practice">返回练习</Link>}
        </div>
      </div>
    </main>
  }
  return <PracticeQuestions attempt={query.data} updateAttempt={(changes) => {
    client.setQueryData<typeof query.data>(key, (previous) => previous && ({ ...previous, ...changes }))
    void client.invalidateQueries({ queryKey: practicePapersKey })
  }} />
}

function PracticeQuestions({ attempt, updateAttempt }: {
  attempt?: PracticeAttempt & { questions: Question[] }
  updateAttempt?: (changes: Partial<PracticeAttempt>) => void
}) {
  const catalog = usePracticeStore((state) => state.questions)
  const historicalQuestions = useQuestionsWithHistory()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const redoAll = searchParams.get('mode') === 'redo-all'
  const questionId = searchParams.get('q')
  const legacyQuestion = catalog.some((question) => question.id === questionId)
    ? undefined
    : historicalQuestions.find((question) => question.id === questionId)
  const questions = useMemo(() => attempt?.questions ?? (legacyQuestion ? [...catalog, legacyQuestion] : catalog),
    [attempt?.questions, catalog, legacyQuestion])
  const subjects = ['全部', ...new Set(questions.map((question) => question.subject))]
  const contentRef = useReveal<HTMLDivElement>()
  const questionRef = useRef<HTMLElement>(null)

  const savedAnswers = usePracticeStore((s) => s.answers)
  const round = usePracticeStore((s) => s.round)
  const answers = attempt?.answers ?? (redoAll ? round?.answers ?? {} : savedAnswers)
  const favorites = usePracticeStore((s) => s.favorites)
  const answerQuestion = usePracticeStore((s) => s.answerQuestion)
  const wrong = usePracticeStore((s) => s.wrong)
  const addWrong = usePracticeStore((s) => s.addWrong)
  const toggleFavorite = usePracticeStore((s) => s.toggleFavorite)

  const [subject, setSubject] = useState(() => searchParams.get('subject') ?? '全部')
  const [cur, setCur] = useState(() => {
    if (attempt) return attempt.position
    if (!redoAll || !round) return 0
    const next = questions.findIndex((question) => !round.answers[question.id])
    return next === -1 ? 0 : next
  })
  const [redoId, setRedoId] = useState<string | null>(null)
  const [savingAnswer, setSavingAnswer] = useState(false)
  const [savingPosition, setSavingPosition] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [savingFavorite, setSavingFavorite] = useState(false)
  const [savingWrong, setSavingWrong] = useState(false)
  const [submitOpen, setSubmitOpen] = useState(Boolean(attempt?.submitted))
  const [aiFor, setAiFor] = useState<string | null>(null)
  const [aiTyped, setAiTyped] = useState('')

  // 支持从题库页带 ?q=<id> 直接跳到指定题
  useEffect(() => {
    const id = searchParams.get('q')
    if (!id) return
    const index = questions.findIndex((q) => q.id === id)
    if (index >= 0) {
      setSubject('全部')
      setCur(index)
      setRedoId(searchParams.get('redo') === '1' ? id : null)
    }
  }, [questions, searchParams])

  const list = useMemo(() => (attempt || subject === '全部' ? questions : questions.filter((q) => q.subject === subject)),
    [attempt, questions, subject])

  // 换科目后把当前题号收进范围内
  useEffect(() => {
    setCur((prev) => Math.min(prev, Math.max(0, list.length - 1)))
  }, [list.length])

  const [cardPage, setCardPage] = useState(() => Math.floor(cur / ANSWER_CARD_PAGE_SIZE) + 1)
  const cardPageCount = Math.max(1, Math.ceil(list.length / ANSWER_CARD_PAGE_SIZE))

  useEffect(() => {
    setCardPage(Math.floor(cur / ANSWER_CARD_PAGE_SIZE) + 1)
  }, [cur, subject])

  const question = list[cur]
  const officialNumbers = Boolean(attempt?.paper.key.startsWith('year-'))
  const number = officialNumbers ? question?.number ?? cur + 1 : cur + 1
  const busy = savingAnswer || savingPosition || submitting
  const practiceHome = attempt?.paper.key.startsWith('mine-') ? '/practice?tab=mine'
    : officialNumbers ? '/practice?tab=years' : '/practice'
  const record = question && redoId !== question.id ? answers[question.id] : undefined
  const isFavorite = question ? favorites.includes(question.id) : false

  // 切题时清掉 AI 讲题内容
  useEffect(() => {
    setAiFor(null)
    setAiTyped('')
  }, [question?.id])

  const aiText = (aiFor && questions.find((q) => q.id === aiFor)?.ai)
    || '这道题的关键是抓住定义之间的数量关系。'

  // AI 讲题：模拟打字机，2 字 / 22ms，与旧站节奏一致
  useEffect(() => {
    if (!aiFor) return
    const target = questions.find((q) => q.id === aiFor)
    const text = target?.ai ?? '这道题的关键是抓住定义之间的数量关系。'
    let i = 0
    setAiTyped('')
    const timer = window.setInterval(() => {
      i += 2
      setAiTyped(text.slice(0, i))
      if (i >= text.length) window.clearInterval(timer)
    }, 22)
    return () => window.clearInterval(timer)
  }, [questions, aiFor])

  const stats = summarize(list, answers)

  function choiceClass(key: string): string {
    let cls = 'bh-opt'
    if (record && question) {
      if (key === question.answer) cls += ' is-right'
      else if (key === record.pick) cls += ' is-wrong'
    }
    return cls
  }

  async function handlePick(key: string) {
    if (!question || record || busy || attempt?.submitted) return
    setSavingAnswer(true)
    try {
      const result = await answerQuestion(question, key, attempt?.id ?? (redoAll ? round?.id : undefined))
      if (attempt) {
        const answer = { pick: key, ok: result.ok, at: Date.now() }
        saveDemoPracticeAnswer(attempt.id, question.id, answer)
        updateAttempt?.({ answers: { ...answers, [question.id]: answer } })
      }
      setRedoId(null)
      if (result.removedFromWrong) toast('已从错题本移除这道题', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '提交失败，请重试', 'error')
    } finally {
      setSavingAnswer(false)
    }
  }

  async function handleFavorite() {
    if (!question || savingFavorite) return
    setSavingFavorite(true)
    try {
      const nowFavorite = await toggleFavorite(question.id)
      toast(nowFavorite ? '已收藏' : '已取消收藏')
    } catch (error) {
      toast(error instanceof Error ? error.message : '收藏更新失败，请重试', 'error')
    } finally {
      setSavingFavorite(false)
    }
  }

  async function handleAddWrong() {
    if (!question || !record || savingWrong) return
    setSavingWrong(true)
    try {
      await addWrong(question.id, record.pick)
      toast('已加入错题本', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '收录失败，请重试', 'error')
    } finally {
      setSavingWrong(false)
    }
  }

  function goPrev() {
    if (cur > 0) void selectQuestion(cur - 1)
    else toast('已经是第一题')
  }

  function goNext() {
    if (cur < list.length - 1) void selectQuestion(cur + 1)
    else toast('已经是最后一题')
  }

  async function selectQuestion(index: number, scroll = false) {
    if (busy || index === cur) return
    if (attempt && !attempt.submitted) {
      setSavingPosition(true)
      try {
        await practicePapersApi.move(attempt.id, index)
        updateAttempt?.({ position: index })
      } catch (error) {
        toast(error instanceof Error ? error.message : '进度保存失败，请重试', 'error')
        return
      } finally {
        setSavingPosition(false)
      }
    }
    setCur(index)
    if (scroll) questionRef.current?.scrollIntoView({ block: 'start' })
  }

  async function submitAttempt() {
    if (!attempt || busy || attempt.submitted) return
    setSubmitting(true)
    try {
      await practicePapersApi.submit(attempt.id)
      updateAttempt?.({ submitted: true })
    } catch (error) {
      toast(error instanceof Error ? error.message : '交卷失败，请重试', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const answerOption = question?.options.find((o) => o.key === question.answer)
  const pickedOption = record && question ? question.options.find((o) => o.key === record.pick) : undefined
  const showingAi = question !== undefined && aiFor === question.id
  const inWrong = question ? wrong.some((item) => item.id === question.id) : false

  if (redoAll && !round) return <Navigate to="/library" replace />

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content">
        <div className="v3-page-head">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 v41-page-title">
              <PageTitleIcon route="/practice" />
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{attempt?.paper.title ?? '练习'}</span>
            </h1>
            <p className="bh-prac-sub">
              {attempt ? (attempt.submitted ? `本轮已交卷 · 答对 ${stats.ok} / ${stats.done} 题` : '本轮练习 · 选中即判分')
                : redoAll ? '本轮重做 · 交卷后统一看结果' : '按科目专项突破，选中即判分，答错自动进错题本'}
            </p>
          </div>
          <Link className="bh-btn bh-btn-ghost" to={attempt ? practiceHome : '/mistakes'}>
            {attempt ? '返回练习' : '错题本 →'}
          </Link>
        </div>

        {!attempt && <div className="bh-prac-bar">
          <div className="bh-chips bh-prac-subjects">
            {subjects.map((s) => (
              <button
                key={s}
                type="button"
                className={`bh-chip${s === subject ? ' is-on' : ''}`}
                onClick={() => {
                  setSubject(s)
                  setCur(0)
                }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>}

        <div className="bh-prac">
          <section className="bh-q-card" ref={questionRef} style={{ scrollMarginTop: 76 }}>
            <div className="bh-q-top">
              <span className="bh-q-idx">
                第 <b>{number}</b> 题<em> / 共 {list.length}</em>
              </span>
              <span className="bh-q-tag is-type">{question?.type ?? ''}</span>
              {question && <LevelTag level={question.level} />}
              <span className="bh-q-sub">
                {question ? `${question.subject} · ${question.chapter}` : ''}
                {question?.year !== undefined ? ` · ${question.year} 年` : ''}
              </span>
              <button
                type="button"
                className={`bh-q-fav${isFavorite ? ' is-on' : ''}`}
                aria-label="收藏本题"
                title={isFavorite ? '取消收藏' : '收藏本题'}
                onClick={handleFavorite}
                disabled={savingFavorite}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill={isFavorite ? 'currentColor' : 'none'}
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 17.3 6.2 21l1.6-6.6L2.5 9.6l6.8-.6L12 2.7l2.7 6.3 6.8.6-5.3 4.8L17.8 21z" />
                </svg>
              </button>
            </div>

            <p className="bh-q-stem" style={{ whiteSpace: 'pre-line' }}>
              {question ? question.stem : '这个科目下暂时没有题目'}
            </p>
            <ExamFigures figures={question?.figures} />

            <div className="bh-q-opts">
              {question?.options.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  className={choiceClass(o.key)}
                  disabled={Boolean(record) || busy || attempt?.submitted}
                  onClick={() => handlePick(o.key)}
                >
                  <span className="bh-opt-k">{o.key}</span>
                  <span style={{ whiteSpace: 'pre-line' }}>{o.text}<ExamFigures figures={o.figures} /></span>
                </button>
              ))}
            </div>

            {showingAi ? (
              <div className="bh-q-result is-ai">
                <div className="bh-q-result-head">
                  <span className="bh-q-result-badge">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"
                      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M11 2.8a1 1 0 0 1 1.97 0l1.05 5.56a2 2 0 0 0 1.6 1.59l5.55 1.05a1 1 0 0 1 0 1.97l-5.56 1.05a2 2 0 0 0-1.59 1.59L13 21.17a1 1 0 0 1-1.97 0l-1.05-5.56a2 2 0 0 0-1.59-1.59L2.83 13a1 1 0 0 1 0-1.97l5.56-1.05a2 2 0 0 0 1.59-1.59z" />
                    </svg>
                    AI 讲题
                  </span>
                  <span className="bh-q-result-actions">
                    <button type="button" onClick={() => setAiFor(null)}>收起</button>
                  </span>
                </div>
                <p className="bh-q-result-text">
                  {aiTyped}
                  {aiTyped.length < aiText.length && <span className="bh-q-caret" aria-hidden="true" />}
                </p>
              </div>
            ) : record ? (
              <div className={`bh-q-result${record.ok ? ' is-ok' : ' is-bad'}`}>
                <div className="bh-q-result-head">
                  <span className="bh-q-result-badge">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"
                      strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {record.ok ? <path d="m4.5 12.5 5 5 10-11" /> : <><path d="m6 6 12 12" /><path d="M18 6 6 18" /></>}
                    </svg>
                    <b>{record.ok ? '回答正确' : '回答错误'}</b>
                    {!record.ok && <span>正确答案 {question?.answer}</span>}
                  </span>
                  <span className="bh-q-result-actions">
                    {!record.ok && question && (
                      inWrong
                        ? <span className="bh-q-result-flag">已在错题本</span>
                        : savedAnswers[question.id]?.ok === false &&
                          <button type="button" disabled={savingWrong} onClick={handleAddWrong}>加入错题本</button>
                    )}
                    {!attempt && <button type="button" onClick={() => {
                      if (!question) return
                      setRedoId(question.id)
                      setAiFor(null)
                    }}>重做</button>}
                  </span>
                </div>

                {!record.ok && pickedOption?.analysis && (
                  <p className="bh-q-result-note">你选了 {record.pick}：{pickedOption.analysis}</p>
                )}
                {answerOption?.analysis ? (
                  <p className="bh-q-result-text">
                    <b>解析</b>
                    {answerOption.analysis}
                  </p>
                ) : null}
                {question?.ai ? (
                  answerOption?.analysis ? (
                    <p className="bh-q-result-text is-ai"><b>AI 讲题</b>{question.ai}</p>
                  ) : (
                    <p className="bh-q-result-text"><b>解析</b>{question.ai}</p>
                  )
                ) : !answerOption?.analysis ? (
                  <p className="bh-q-result-text">暂无解析</p>
                ) : null}
              </div>
            ) : null}

            <div className="bh-q-foot">
              <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || cur === 0} onClick={goPrev}>← 上一题</button>
              <div className="bh-q-foot-main">
                {!attempt && <button
                  type="button"
                  className="bh-btn bh-btn-ghost"
                  onClick={() => question && setAiFor(question.id)}
                >
                  AI 讲题
                </button>}
                <button type="button" className="bh-btn bh-btn-grape" disabled={busy || cur >= list.length - 1} onClick={goNext}>下一题 →</button>
              </div>
            </div>
          </section>

          <aside className="bh-q-side">
            <AnswerSheet
              items={list}
              answers={answers}
              cur={cur}
              page={Math.min(cardPage, cardPageCount)}
              pageCount={cardPageCount}
              stats={stats}
              officialNumbers={officialNumbers}
              submitted={Boolean(attempt?.submitted)}
              busy={busy}
              onSelect={(index) => void selectQuestion(index, true)}
              onPage={setCardPage}
              onSubmit={() => setSubmitOpen(true)}
            />
          </aside>
        </div>
      </div>

      <Modal
        open={submitOpen}
        title={attempt && !attempt.submitted ? '确认交卷' : '交卷结果'}
        onClose={() => !submitting && setSubmitOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="bh-btn bh-btn-ghost"
              disabled={submitting} onClick={() => setSubmitOpen(false)}
            >
              {attempt?.submitted ? '回看答题' : '继续练习'}
            </button>
            {attempt && !attempt.submitted ? <button type="button" className="bh-btn bh-btn-grape"
              disabled={submitting} onClick={() => void submitAttempt()}>{submitting ? '正在交卷…' : '确认交卷'}</button>
              : <button type="button" className="bh-btn bh-btn-grape" onClick={() => navigate(attempt ? practiceHome : '/mistakes')}>
                {attempt ? '返回练习' : '看看错题'}
              </button>}
          </>
        }
      >
        <div className="bh-result">
          <div className="bh-result-num">
            {stats.rate}
            <em>%</em>
          </div>
          <p>
            共 {stats.total} 题，已答 {stats.done} 题，答对 {stats.ok} 题
          </p>
          <p className="bh-hint">
            {stats.done < stats.total
              ? `还有 ${stats.total - stats.done} 题没做，未答题目不计入正确率。`
              : '全部完成，继续保持。'}
          </p>
        </div>
      </Modal>
    </main>
  )
}
