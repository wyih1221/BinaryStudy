import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { questions, subjects } from '../../data/questions'
import { useReveal } from '../../lib/useReveal'
import { usePracticeStore } from '../../stores/practice'

type Tab = '官方题库' | '我的题库'
const TABS: Tab[] = ['官方题库', '我的题库']

export function LibraryPage() {
  const answers = usePracticeStore((s) => s.answers)
  const wrong = usePracticeStore((s) => s.wrong)
  const contentRef = useReveal<HTMLDivElement>()

  const [active, setActive] = useState<Tab>('官方题库')
  const [subject, setSubject] = useState('全部')
  const [keyword, setKeyword] = useState('')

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
  }, [answers, wrong])

  const shown = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return questions.filter((q) => {
      if (subject !== '全部' && q.subject !== subject) return false
      if (kw && !`${q.stem}${q.subject}${q.chapter}`.toLowerCase().includes(kw)) return false
      return true
    })
  }, [subject, keyword])

  const isOfficial = active === '官方题库'

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="px-6 pb-8 pt-0 md:px-10 md:py-8">
        <div className="v3-page-head">
          <div>
            <h2 className="flex items-center gap-2 v41-page-title">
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
                className="lucide lucide-book-open size-6"
                aria-hidden="true"
                style={{ color: 'var(--grape)' }}
              >
                <path d="M12 7v14" />
                <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
              </svg>
              题库
            </h2>
            <p className="v3-sub">管理你的题库，随时开始练习</p>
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

        <div
          className="mt-2 inline-flex items-center gap-1 rounded-full p-1"
          style={{ backgroundColor: 'var(--cream-deep)', border: '2px solid var(--line)' }}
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
                  boxShadow: on ? '3px 3px 0 var(--ink)' : 'none',
                }}
                onClick={() => setActive(tab)}
              >
                {tab}
              </button>
            )
          })}
        </div>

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

        {isOfficial ? (
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="bh-chips">
              {subjects.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`bh-chip${s === subject ? ' is-on' : ''}`}
                  onClick={() => setSubject(s)}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="bh-lib-search">
              <input
                className="bh-input"
                type="text"
                placeholder="搜索题目、章节…"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>
          </div>
        ) : (
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="v3-search">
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
                className="lucide lucide-search v3-search-ic size-4"
                aria-hidden="true"
              >
                <path d="m21 21-4.34-4.34" />
                <circle cx="11" cy="11" r="8" />
              </svg>
              <input placeholder="搜索资料名称、学科..." defaultValue="" />
            </div>
            <div className="v3-chips">
              <button type="button" className="v3-chip on">
                全部
              </button>
              <button type="button" className="v3-chip ">
                PDF
              </button>
              <button type="button" className="v3-chip ">
                Word
              </button>
              <button type="button" className="v3-chip ">
                图片
              </button>
              <button type="button" className="v3-chip ">
                已解析
              </button>
            </div>
          </div>
        )}

        <div className="v3-sec-head">
          {isOfficial ? (
            <div className="v3-sec-title">
              官方真题{' '}
              <span className="ml-1.5 text-xs font-normal text-[var(--ink-faint)]">
                2009–2010 · 共 {questions.length} 题
              </span>
            </div>
          ) : (
            <div className="v3-sec-title">
              我的题库
              <span
                className="ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold"
                style={{ background: 'var(--grape-soft)', color: 'var(--grape-deep)' }}
              >
                来源：我上传的
              </span>
            </div>
          )}
          <div className="v3-sec-more">按最近上传排序 ↓</div>
        </div>

        {isOfficial ? (
          shown.length ? (
            <div className="bh-lib-list">
              {shown.map((q, i) => {
                const rec = answers[q.id]
                return (
                  <Link
                    key={q.id}
                    className="bh-lib-item"
                    to={`/practice?q=${encodeURIComponent(q.id)}`}
                  >
                    <span className="bh-lib-no">{i + 1}</span>
                    <span className="bh-lib-main">
                      <b>{q.stem}</b>
                      <em>
                        {q.subject} · {q.chapter} · {q.level}
                      </em>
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
          ) : (
            <div className="bh-empty">
              <b>没有匹配的题目</b>换个关键词或科目试试
            </div>
          )
        ) : (
          <div className="flex flex-col items-center justify-center py-20">
            <div className="flex size-16 items-center justify-center rounded-full bg-grape-soft">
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
                className="lucide lucide-folder-open size-8 text-grape"
                aria-hidden="true"
              >
                <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
              </svg>
            </div>
            <p className="mt-4 text-[15px] font-bold text-ink">还没有题库</p>
            <p className="mt-1 text-sm text-ink-soft">可以先做官方真题，再按章节专项突破</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/practice"
                className="flex items-center gap-1.5 px-5 py-2.5 text-[13px] font-extrabold transition-transform hover:shadow-[4px_4px_0_var(--ink)] text-white v41-btn-grape"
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
                  className="lucide lucide-book-open size-4"
                  aria-hidden="true"
                >
                  <path d="M12 7v14" />
                  <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
                </svg>
                做官方真题
              </Link>
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
