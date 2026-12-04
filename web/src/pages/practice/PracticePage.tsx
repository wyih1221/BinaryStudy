import { Pagination } from '../../components/Pagination'
import { QuestionTags } from '../../components/QuestionTags'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { summarize, usePracticeStore, useQuestionsWithHistory } from '../../stores/practice'

const ANSWER_CARD_PAGE_SIZE = 30

function ExamFigures({ figures }: { figures?: string[] }) {
  return figures?.map((svg, index) => (
    <img key={index} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
      alt={`题目附图 ${index + 1}`} style={{ display: 'block', maxWidth: '100%', height: 'auto', marginBlock: 8 }} />
  ))
}

export function PracticePage() {
  const catalog = usePracticeStore((state) => state.questions)
  const historicalQuestions = useQuestionsWithHistory()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const redoAll = searchParams.get('mode') === 'redo-all'
  const questionId = searchParams.get('q')
  const legacyQuestion = catalog.some((question) => question.id === questionId)
    ? undefined
    : historicalQuestions.find((question) => question.id === questionId)
  const questions = useMemo(() => legacyQuestion ? [...catalog, legacyQuestion] : catalog, [catalog, legacyQuestion])
  const subjects = ['全部', ...new Set(questions.map((question) => question.subject))]
  const contentRef = useReveal<HTMLDivElement>()

  const savedAnswers = usePracticeStore((s) => s.answers)
  const round = usePracticeStore((s) => s.round)
  const answers = redoAll ? round?.answers ?? {} : savedAnswers
  const favorites = usePracticeStore((s) => s.favorites)
  const answerQuestion = usePracticeStore((s) => s.answerQuestion)
  const wrong = usePracticeStore((s) => s.wrong)
  const addWrong = usePracticeStore((s) => s.addWrong)
  const toggleFavorite = usePracticeStore((s) => s.toggleFavorite)

  const [subject, setSubject] = useState(() => searchParams.get('subject') ?? '全部')
  const [cur, setCur] = useState(() => {
    if (!redoAll || !round) return 0
    const next = questions.findIndex((question) => !round.answers[question.id])
    return next === -1 ? 0 : next
  })
  const [redoId, setRedoId] = useState<string | null>(null)
  const [savingAnswer, setSavingAnswer] = useState(false)
  const [savingFavorite, setSavingFavorite] = useState(false)
  const [savingWrong, setSavingWrong] = useState(false)
  const [submitOpen, setSubmitOpen] = useState(false)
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

  const list = useMemo(
    () => (subject === '全部' ? questions : questions.filter((q) => q.subject === subject)),
    [questions, subject],
  )

  // 换科目后把当前题号收进范围内
  useEffect(() => {
    setCur((prev) => Math.min(prev, Math.max(0, list.length - 1)))
  }, [list.length])

  const [cardPage, setCardPage] = useState(() => Math.floor(cur / ANSWER_CARD_PAGE_SIZE) + 1)
  const cardPageCount = Math.max(1, Math.ceil(list.length / ANSWER_CARD_PAGE_SIZE))
  const visibleCardPage = Math.min(cardPage, cardPageCount)
  const cardOffset = (visibleCardPage - 1) * ANSWER_CARD_PAGE_SIZE

  useEffect(() => {
    setCardPage(Math.floor(cur / ANSWER_CARD_PAGE_SIZE) + 1)
  }, [cur, subject])

  const question = list[cur]
  const record = question && redoId !== question.id ? answers[question.id] : undefined
  const isFavorite = question ? favorites.includes(question.id) : false

  // 切题时清掉 AI 讲题内容
  useEffect(() => {
    setAiFor(null)
    setAiTyped('')
  }, [question?.id])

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
    if (!question || record || savingAnswer) return
    setSavingAnswer(true)
    try {
      const result = await answerQuestion(question, key, redoAll ? round?.id : undefined)
      setRedoId(null)
      if (result.removedFromWrong) toast('已从错题本移除这道题', 'ok')
      toast(result.ok ? '答对了' : result.addedToWrong ? '答错了，已加入错题本' : '答错了', result.ok ? 'ok' : 'error')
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
    if (cur > 0) setCur(cur - 1)
    else toast('已经是第一题')
  }

  function goNext() {
    if (cur < list.length - 1) setCur(cur + 1)
    else toast('已经是最后一题')
  }

  const answerOption = question?.options.find((o) => o.key === question.answer)
  const pickedOption = record && question ? question.options.find((o) => o.key === record.pick) : undefined
  const showingAi = question !== undefined && aiFor === question.id

  if (redoAll && !round) return <Navigate to="/library" replace />

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content">
        <div className="v3-page-head">
          <div>
            <div className="flex items-center gap-2">
              <PageTitleIcon route="/practice" />
              <h1 className="v41-page-title">刷题</h1>
            </div>
          </div>
          <Link
            className="v41-btn-grape inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-bold"
            to="/mistakes"
          >
            看我积累的错题 →
          </Link>
        </div>

        <div className="bh-chips mt-3">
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

        <div className="bh-prac mt-4">
          <section className="bh-q-card">
            <div className="bh-q-top">
              <span className="bh-q-idx">
                {question ? `第 ${cur + 1} 题 / 共 ${list.length}` : ''}
              </span>
              <span className="bh-q-tag">{question?.type ?? ''}</span>
              <span className="bh-q-tag">{question?.level ?? ''}</span>
              <span className="bh-q-sub">
                {question ? `${question.subject} · ${question.chapter}` : ''}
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
                  fill="none"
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

            {question && <QuestionTags year={question.year} topics={question.topics} />}
            <p className="bh-q-stem" style={{ whiteSpace: 'pre-line' }}>{question ? question.stem : '这个科目下暂时没有题目'}</p>
            <ExamFigures figures={question?.figures} />

            <div className="bh-q-opts">
              {question?.options.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  className={choiceClass(o.key)}
                  disabled={Boolean(record) || savingAnswer}
                  onClick={() => handlePick(o.key)}
                >
                  <span className="bh-opt-k">{o.key}</span>
                  <span style={{ whiteSpace: 'pre-line' }}>{o.text}<ExamFigures figures={o.figures} /></span>
                </button>
              ))}
            </div>

            {question && (record || showingAi) ? (
              <div className="bh-q-ana">
                {showingAi ? (
                  <>
                    <b>AI 讲题</b>
                    <br />
                    <span>{aiTyped}</span>
                  </>
                ) : record ? (
                  <>
                    <b>{record.ok ? '答对了。' : `答错了，正确答案是 ${question.answer}。`}</b>
                    {pickedOption && !record.ok ? ` ${pickedOption.analysis}` : ''}
                    <br />
                    <b>解析：</b>
                    {answerOption?.analysis ?? ''}
                    {question.year && question.ai && <p style={{ whiteSpace: 'pre-line' }}>{question.ai}</p>}
                    {!record.ok && !wrong.some((item) => item.id === question.id) && (
                      <button type="button" className="bh-btn bh-btn-ghost" disabled={savingWrong} onClick={handleAddWrong}>加入错题本</button>
                    )}
                  </>
                ) : null}
              </div>
            ) : (
              <div className="bh-q-ana" hidden />
            )}

            <div className="bh-q-foot">
              {question && record && (
                <button type="button" className="bh-btn bh-btn-ghost" onClick={() => {
                  setRedoId(question.id)
                  setAiFor(null)
                }}>重做这题</button>
              )}
              <button type="button" className="bh-btn bh-btn-ghost" onClick={goPrev}>
                ← 上一题
              </button>
              <button
                type="button"
                className="bh-btn bh-btn-ghost"
                onClick={() => question && setAiFor(question.id)}
              >
                AI 讲讲这道题
              </button>
              <button type="button" className="bh-btn bh-btn-grape" onClick={goNext}>
                下一题 →
              </button>
            </div>
          </section>

          <aside className="bh-q-side">
            <div className="bh-side-card">
              <div className="bh-side-head">答题卡</div>
              <div className="bh-side-grid">
                {list.slice(cardOffset, cardOffset + ANSWER_CARD_PAGE_SIZE).map((item, index) => {
                  const i = cardOffset + index
                  const r = answers[item.id]
                  const cls = [
                    'bh-side-num',
                    r ? (r.ok ? 'is-done' : 'is-wrong') : '',
                    i === cur ? 'is-cur' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')
                  return (
                    <button key={item.id} type="button" className={cls} aria-current={i === cur ? 'true' : undefined} onClick={() => setCur(i)}>
                      {i + 1}
                    </button>
                  )
                })}
              </div>
              <Pagination page={visibleCardPage} pageCount={cardPageCount} label="答题卡分页"
                onChange={setCardPage} compact />
              <div className="bh-side-stat">
                已答 {stats.done} / {stats.total} · 正确 {stats.ok}
              </div>
              <button
                type="button"
                className="bh-btn bh-btn-grape bh-btn-block"
                onClick={() => setSubmitOpen(true)}
              >
                交卷看结果
              </button>
            </div>
          </aside>
        </div>
      </div>

      <Modal
        open={submitOpen}
        title="交卷结果"
        onClose={() => setSubmitOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="bh-btn bh-btn-ghost"
              onClick={() => setSubmitOpen(false)}
            >
              继续练习
            </button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={() => navigate('/mistakes')}>
              看看错题
            </button>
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
