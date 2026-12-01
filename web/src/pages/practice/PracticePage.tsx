import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { questions, subjects } from '../../data/questions'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { summarize, usePracticeStore } from '../../stores/practice'

export function PracticePage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const contentRef = useReveal<HTMLDivElement>()

  const answers = usePracticeStore((s) => s.answers)
  const favorites = usePracticeStore((s) => s.favorites)
  const answerQuestion = usePracticeStore((s) => s.answerQuestion)
  const toggleFavorite = usePracticeStore((s) => s.toggleFavorite)

  const [subject, setSubject] = useState(() => searchParams.get('subject') ?? '全部')
  const [cur, setCur] = useState(0)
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
    }
  }, [searchParams])

  const list = useMemo(
    () => (subject === '全部' ? questions : questions.filter((q) => q.subject === subject)),
    [subject],
  )

  // 换科目后把当前题号收进范围内
  useEffect(() => {
    setCur((prev) => Math.min(prev, Math.max(0, list.length - 1)))
  }, [list.length])

  const question = list[cur]
  const record = question ? answers[question.id] : undefined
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
  }, [aiFor])

  const stats = summarize(list, answers)

  function choiceClass(key: string): string {
    let cls = 'bh-opt'
    if (record && question) {
      if (key === question.answer) cls += ' is-right'
      else if (key === record.pick) cls += ' is-wrong'
    }
    return cls
  }

  function handlePick(key: string) {
    if (!question || record) return
    const result = answerQuestion(question, key)
    if (result.removedFromWrong) toast('已从错题本移除这道题', 'ok')
    toast(result.ok ? '答对了' : '答错了，已加入错题本', result.ok ? 'ok' : 'error')
  }

  function handleFavorite() {
    if (!question) return
    const nowFavorite = toggleFavorite(question.id)
    toast(nowFavorite ? '已收藏' : '已取消收藏')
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

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="px-6 py-3 md:px-10 md:py-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-6"
                style={{ color: 'var(--grape)' }}
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <circle cx="12" cy="12" r="6" />
                <circle cx="12" cy="12" r="2" />
              </svg>
              <h1 className="v41-page-title">专项练习</h1>
            </div>
            <p className="mt-1 text-xs text-ink-soft md:text-sm">
              按科目专项突破，选中即判分，答错自动进错题本
            </p>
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

            <p className="bh-q-stem">{question ? question.stem : '这个科目下暂时没有题目'}</p>

            <div className="bh-q-opts">
              {question?.options.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  className={choiceClass(o.key)}
                  disabled={Boolean(record)}
                  onClick={() => handlePick(o.key)}
                >
                  <span className="bh-opt-k">{o.key}</span>
                  <span>{o.text}</span>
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
                  </>
                ) : null}
              </div>
            ) : (
              <div className="bh-q-ana" hidden />
            )}

            <div className="bh-q-foot">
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
                {list.map((item, i) => {
                  const r = answers[item.id]
                  const cls = [
                    'bh-side-num',
                    r ? (r.ok ? 'is-done' : 'is-wrong') : '',
                    i === cur ? 'is-cur' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')
                  return (
                    <button key={item.id} type="button" className={cls} onClick={() => setCur(i)}>
                      {i + 1}
                    </button>
                  )
                })}
              </div>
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
