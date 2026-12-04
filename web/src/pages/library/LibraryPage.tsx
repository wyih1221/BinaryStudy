import { Pagination, useListPagination } from '../../components/Pagination'
import { QuestionTags } from '../../components/QuestionTags'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useMemo, useState, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { usePracticeStore } from '../../stores/practice'
import { CustomQuestionLibrary } from './CustomQuestionLibrary'
import { QuestionPaper } from './QuestionPaper'

type Tab = '官方题库' | '我的题库'
const TABS: Tab[] = ['官方题库', '我的题库']

export function LibraryPage() {
  const navigate = useNavigate()
  const startRound = usePracticeStore((state) => state.startRound)
  const round = usePracticeStore((state) => state.round)
  const [startingRound, setStartingRound] = useState(false)
  const questions = usePracticeStore((state) => state.questions)
  const subjects = ['全部', ...new Set(questions.map((question) => question.subject))]
  const answers = usePracticeStore((s) => s.answers)
  const favorites = usePracticeStore((s) => s.favorites)
  const wrong = usePracticeStore((s) => s.wrong)
  const contentRef = useReveal<HTMLDivElement>()

  const [searchParams, setSearchParams] = useSearchParams()
  const active: Tab = searchParams.get('tab') === 'mine' ? '我的题库' : '官方题库'
  const [subject, setSubject] = useState('全部')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [topic, setTopic] = useState('')
  const [year, setYear] = useState('')
  const [chapter, setChapter] = useState('全部')
  const [difficulty, setDifficulty] = useState('全部')
  const [keyword, setKeyword] = useState('')
  const [paperOpen, setPaperOpen] = useState(false)

  const stats = useMemo(() => {
    const ids = new Set(questions.map((q) => q.id))
    const done = Object.keys(answers).filter((id) => ids.has(id)).length
    const ok = Object.keys(answers).filter((id) => answers[id].ok).length
    return {
      total: questions.length,
      done,
      rate: done ? Math.round((ok / done) * 100) : null,
      wrong: wrong.filter((w) => ids.has(w.id)).length,
    }
  }, [questions, answers, wrong])

  const chapters = [...new Set(questions.filter((q) => subject === '全部' || q.subject === subject).map((q) => q.chapter))]
  const topics = [...new Set(questions.flatMap((question) => question.topics ?? []))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
  const years = [...new Set(questions.flatMap((question) => question.year ? [question.year] : []))].sort((a, b) => b - a)
  const difficulties = [...new Set(questions.map((q) => q.level))]

  const shown = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return questions.filter((q) => {
      if (favoritesOnly && !favorites.includes(q.id)) return false
      if (subject !== '全部' && q.subject !== subject) return false
      if (topic && !q.topics?.includes(topic)) return false
      if (year && q.year !== Number(year)) return false
      if (chapter !== '全部' && q.chapter !== chapter) return false
      if (difficulty !== '全部' && q.level !== difficulty) return false
      if (kw && ![q.stem, q.subject, q.chapter, q.ai, ...q.options.map((option) => option.analysis)]
        .some((text) => text.toLowerCase().includes(kw))) return false
      return true
    })
  }, [questions, subject, topic, year, chapter, difficulty, keyword, favoritesOnly, favorites])

  const pagination = useListPagination(shown, JSON.stringify([subject, topic, year, chapter, difficulty, keyword, favoritesOnly]))
  const listTop = useRef<HTMLDivElement>(null)

  const isOfficial = active === '官方题库'

  async function handleStartRound() {
    if (startingRound) return
    setStartingRound(true)
    try {
      await startRound()
      navigate('/practice?mode=redo-all')
    } catch (error) {
      toast(error instanceof Error ? error.message : '无法开始重做，请稍后重试', 'error')
    } finally {
      setStartingRound(false)
    }
  }

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content">
        <div className="v3-page-head">
          <div>
            <h2 className="flex items-center gap-2 v41-page-title">
              <PageTitleIcon route="/library" />
              题库
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <Link
              title="进入番茄钟专注模式，25 分钟沉浸自习"
              to="/focus"
              className="flex items-center gap-1.5 px-4 py-2.5 text-[12px] font-bold transition-colors hover:border-grape hover:text-grape v41-btn-clay-ghost"
            >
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
                className="lucide lucide-timer size-3.5"
                aria-hidden="true"
              >
                <line x1="10" x2="14" y1="2" y2="2" />
                <line x1="12" x2="15" y1="14" y2="11" />
                <circle cx="12" cy="14" r="8" />
              </svg>
              🎯 专注模式刷题
            </Link>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex items-center gap-1 rounded-full p-1"
            style={{ backgroundColor: 'var(--cream-deep)', border: '1px solid var(--line)' }}
          >
            {TABS.map((tab) => {
              const on = tab === active
              return (
                <button
                  key={tab}
                  type="button"
                  className="flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-bold transition-all duration-150"
                  style={{
                    backgroundColor: on ? 'var(--paper)' : 'transparent',
                    color: on ? 'var(--grape-deep)' : 'var(--ink-soft)',
                    boxShadow: on ? 'var(--sh-2)' : 'none',
                  }}
                  aria-pressed={on}
                  onClick={() => setSearchParams(tab === '我的题库' ? { tab: 'mine' } : {})}
                >
                  {tab}
                </button>
              )
            })}
          </div>

          {isOfficial && <div className="flex flex-wrap items-center gap-2">
            {round && <Link to="/practice?mode=redo-all" className="bh-btn bh-btn-ghost">继续本轮</Link>}
            <button type="button" className="bh-btn bh-btn-ghost" onClick={handleStartRound}
              disabled={startingRound || questions.length === 0}>
              {startingRound ? '正在开启…' : '重做全部题目'}
            </button>
            <button type="button" className="rounded-full px-4 py-2 text-[13px] font-bold text-white v41-btn-grape" onClick={() => setPaperOpen(true)}>组卷</button>
          </div>}
        </div>

        {isOfficial ? (
          <>
            <div className="v3-stats mt-5 bh-lib-stats">
              <div className="v3-stat">
                <div className="v3-stat-ic bg-grape-soft text-grape-deep">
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
                    className="lucide lucide-book-open size-5"
                    aria-hidden="true"
                  >
                    <path d="M12 7v14" />
                    <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
                  </svg>
                </div>
                <div>
                  <div className="v3-stat-label">题目总数</div>
                  <div className="v3-stat-val">
                    {stats.total}
                    <em>题</em>
                  </div>
                </div>
              </div>

              <div className="v3-stat">
                <div className="v3-stat-ic bg-mint-soft text-mint">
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
                    className="lucide lucide-circle-check size-5"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                </div>
                <div>
                  <div className="v3-stat-label">已练题目</div>
                  <div className="v3-stat-val">
                    {stats.done}
                    <em>题</em>
                  </div>
                </div>
              </div>

              <div className="v3-stat">
                <div className="v3-stat-ic bg-peach-soft text-peach-deep">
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
                    className="lucide lucide-target size-5"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <circle cx="12" cy="12" r="6" />
                    <circle cx="12" cy="12" r="2" />
                  </svg>
                </div>
                <div>
                  <div className="v3-stat-label">正确率</div>
                  <div className="v3-stat-val">
                    {stats.rate === null ? (
                      '—'
                    ) : (
                      <>
                        {stats.rate}
                        <em>%</em>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="v3-stat">
                <div className="v3-stat-ic bg-mango-soft text-mango">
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
                    className="lucide lucide-circle-alert size-5"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" x2="12" y1="8" y2="12" />
                    <line x1="12" x2="12.01" y1="16" y2="16" />
                  </svg>
                </div>
                <div>
                  <div className="v3-stat-label">待复习错题</div>
                  <div className="v3-stat-val">
                    {stats.wrong}
                    <em>道</em>
                  </div>
                </div>
              </div>
            </div>

            <div className="mb-4 mt-5">
              <button
                type="button"
                className="relative w-full overflow-hidden rounded-2xl p-5 text-left transition-all"
                style={{
                  background: 'linear-gradient(135deg, var(--grape) 0%, var(--grape-deep) 100%)',
                  boxShadow: '0 14px 32px -10px rgba(79,70,229,.42)',
                }}
              >
                <div
                  className="pointer-events-none absolute -right-6 -top-6 size-24 opacity-20"
                  style={{ background: 'var(--peach)', borderRadius: 'var(--blob-1)' }}
                />
                <div className="relative z-10 flex items-center gap-4">
                  <div
                    className="flex size-12 shrink-0 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: 'rgba(255, 255, 255, 0.18)' }}
                  >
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
                      className="lucide lucide-sparkles size-6 text-white"
                      aria-hidden="true"
                    >
                      <path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" />
                      <path d="M20 2v4" />
                      <path d="M22 4h-4" />
                      <circle cx="4" cy="20" r="2" />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px] font-extrabold text-white" style={{ fontFamily: 'var(--font-cn)' }}>
                      一键智能组卷
                    </p>
                    <p className="mt-0.5 text-[12px] text-white/80">
                      基于错题记录 + 薄弱知识点，AI 生成专属试卷
                    </p>
                  </div>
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
                    className="lucide lucide-arrow-right size-5 shrink-0 text-white/80"
                    aria-hidden="true"
                  >
                    <path d="M5 12h14" />
                    <path d="m12 5 7 7-7 7" />
                  </svg>
                </div>
              </button>
            </div>

              <div className="mb-4 flex flex-wrap items-center gap-3">
                <div className="bh-chips">
                  {subjects.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`bh-chip${s === subject ? ' is-on' : ''}`}
                      onClick={() => { setSubject(s); setChapter('全部') }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <button type="button" className={`bh-chip${favoritesOnly ? ' is-on' : ''}`}
                  aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly((value) => !value)}>
                  仅看收藏
                </button>
                <select aria-label="筛选章节" className="bh-input" value={chapter}
                  onChange={(event) => setChapter(event.target.value)}>
                  <option value="全部">全部章节</option>
                  {chapters.map((value) => <option key={value}>{value}</option>)}
                </select>
                {topics.length > 0 && <select aria-label="筛选知识点" className="bh-input" value={topic}
                  onChange={(event) => setTopic(event.target.value)}>
                  <option value="">全部知识点</option>
                  {topics.map((value) => <option key={value}>{value}</option>)}
                </select>}
                {years.length > 0 && <select aria-label="筛选年份" className="bh-input" value={year}
                  onChange={(event) => setYear(event.target.value)}>
                  <option value="">全部年份</option>
                  {years.map((value) => <option key={value}>{value}</option>)}
                </select>}
                <select aria-label="筛选难度" className="bh-input" value={difficulty}
                  onChange={(event) => setDifficulty(event.target.value)}>
                  <option value="全部">全部难度</option>
                  {difficulties.map((value) => <option key={value}>{value}</option>)}
                </select>
                <div className="bh-lib-search">
                  <input
                    className="bh-input"
                    type="text"
                    placeholder="搜索题目、章节、解析…"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                  />
                </div>
              </div>
            <div className="v3-sec-head">
              <div className="v3-sec-title">
                官方真题 <span className="ml-1.5 text-xs font-normal text-[var(--ink-faint)]">共 {questions.length} 题</span>
              </div>
            </div>

            {shown.length ? (
                <div ref={listTop} style={{ scrollMarginTop: 76 }}>
                  <Pagination page={pagination.page} pageCount={pagination.pageCount} label="题库分页"
                    onChange={(page) => {
                      pagination.setPage(page)
                      listTop.current?.scrollIntoView({ block: 'start' })
                    }} />
                  <div className="bh-lib-list">
                    {pagination.items.map((q, i) => {
                      const rec = answers[q.id]
                      return (
                        <Link
                          key={q.id}
                          className="bh-lib-item"
                          to={`/practice?q=${encodeURIComponent(q.id)}`}
                        >
                          <span className="bh-lib-no">{pagination.offset + i + 1}</span>
                          <span className="bh-lib-main">
                            <b>{q.stem}</b>
                            <em>
                              {q.subject} · {q.chapter} · {q.level}
                              {q.number !== undefined && ` · 原卷第 ${q.number} 题`}
                            </em>
                            <QuestionTags year={q.year} topics={q.topics} />
                          </span>
                          {rec ? (
                            <span className={`bh-lib-state ${rec.ok ? 'is-ok' : 'is-bad'}`}>
                              {rec.ok ? '已答对' : '答错过'}
                            </span>
                          ) : (
                            <span className="bh-lib-state">未做</span>
                          )}
                        </Link>
                      )
                    })}
                  </div>
                  <Pagination page={pagination.page} pageCount={pagination.pageCount} label="题库分页底部"
                    onChange={(page) => {
                      pagination.setPage(page)
                      listTop.current?.scrollIntoView({ block: 'start' })
                    }} />
                </div>
              ) : (
                <div className="bh-empty">
                  <b>没有匹配的题目</b>换个关键词或科目试试
                </div>
              )}
          </>
        ) : <CustomQuestionLibrary />}
      </div>
      {paperOpen && <QuestionPaper onClose={() => setPaperOpen(false)} />}
    </main>
  )
}
