import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { Pagination, useListPagination } from '../../components/Pagination'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import { fromNow } from '../../lib/time'
import { practiceQuestionPath } from '../../lib/studyRoutes'
import { useReveal } from '../../lib/useReveal'
import { usePracticeStore, useQuestionsWithHistory } from '../../stores/practice'

export function RecordsPage() {
  const questions = useQuestionsWithHistory()
  const answers = usePracticeStore((s) => s.answers)
  const wrong = usePracticeStore((s) => s.wrong)
  const contentRef = useReveal<HTMLDivElement>()

  const rows = useMemo(() => {
    const byId = new Map(questions.map((q) => [q.id, q]))
    return Object.entries(answers)
      .map(([id, rec]) => {
        const question = byId.get(id)
        return question ? { question, rec } : null
      })
      .filter((x): x is { question: (typeof questions)[number]; rec: typeof answers[string] } => x !== null)
      .sort((a, b) => b.rec.at - a.rec.at)
  }, [questions, answers])

  const pagination = useListPagination(rows, '')
  const listTop = useRef<HTMLDivElement>(null)

  const done = rows.length
  const ok = rows.filter((r) => r.rec.ok).length
  const rate = done ? Math.round((ok / done) * 100) : 0

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content">
        <div className="v3-page-head">
          <div>
            <h1
              className="flex items-center gap-2 text-[26px] font-extrabold md:text-[30px] v41-page-title"
              style={{
                color: 'var(--ink)',
                fontFamily: 'var(--font-cn)',
                letterSpacing: '-0.5px',
              }}
            >
              <PageTitleIcon route="/records" />
              做题记录
            </h1>
          </div>
          <Link
            className="flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold transition-all duration-150 text-white v41-btn-grape"
            to="/practice"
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
              className="lucide lucide-target size-4"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <circle cx="12" cy="12" r="6" />
              <circle cx="12" cy="12" r="2" />
            </svg>
            去做题
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-3 gap-4 bh-rec-stats">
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
              <div className="v3-stat-label">累计做题</div>
              <div className="v3-stat-val tabular-nums">
                {done}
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
              <div className="v3-stat-label">平均正确率</div>
              <div className="v3-stat-val tabular-nums">
                {rate}
                <em>%</em>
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
              <div className="v3-stat-val tabular-nums">
                {wrong.length}
                <em>题</em>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <h2
              className="text-[16px] font-extrabold"
              style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
            >
              📝 最近练习
            </h2>
            <Link
              className="flex items-center gap-1 text-[12px] font-bold transition-opacity hover:opacity-70"
              to="/library"
              style={{ color: 'var(--grape)' }}
            >
              题库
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
                className="lucide lucide-chevron-right size-3"
                aria-hidden="true"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </Link>
          </div>

          {rows.length ? (
            <div ref={listTop} style={{ scrollMarginTop: 76 }}>
              <Pagination page={pagination.page} pageCount={pagination.pageCount} label="做题记录分页"
                onChange={(page) => {
                  pagination.setPage(page)
                  listTop.current?.scrollIntoView({ block: 'start' })
                }} />
              <div
                className="overflow-hidden rounded-2xl"
                style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
              >
                {pagination.items.map(({ question, rec }, i) => (
                  <Link
                    key={question.id}
                    to={practiceQuestionPath(question.id)}
                    className="flex items-center gap-3 px-4 py-3 transition-colors"
                    style={{
                      borderTop: i === 0 ? 'none' : '1px solid var(--line)',
                    }}
                  >
                    <span
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold"
                      style={{
                        background: rec.ok ? 'var(--mint-soft)' : 'var(--err-soft)',
                        color: rec.ok ? 'var(--mint-deep)' : 'var(--err)',
                      }}
                    >
                      {pagination.offset + i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <QuestionMarkdown className="text-[13px] font-bold" text={question.stem} figures={question.figures} compact />
                      <em
                        className="mt-0.5 block truncate text-[11px] not-italic"
                        style={{ color: 'var(--ink-faint)' }}
                      >
                        {question.subject} · {question.chapter} · 你的答案 {rec.pick} ·{' '}
                        {fromNow(rec.at)}
                      </em>
                    </div>
                    <span className={`bh-lib-state ${rec.ok ? 'is-ok' : 'is-bad'}`}>
                      {rec.ok ? '已答对' : '答错过'}
                    </span>
                  </Link>
                ))}
              </div>
              <Pagination page={pagination.page} pageCount={pagination.pageCount} label="做题记录分页底部"
                onChange={(page) => {
                  pagination.setPage(page)
                  listTop.current?.scrollIntoView({ block: 'start' })
                }} />
            </div>
          ) : (
            <div
              className="flex flex-col items-center justify-center rounded-2xl py-12"
              style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
            >
              <div
                className="flex size-16 items-center justify-center rounded-2xl"
                style={{ background: 'var(--grape-soft)' }}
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
                  className="lucide lucide-history size-8"
                  aria-hidden="true"
                  style={{ color: 'var(--grape)' }}
                >
                  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                  <path d="M3 3v5h5" />
                  <path d="M12 7v5l4 2" />
                </svg>
              </div>
              <p className="mt-4 text-[15px] font-bold" style={{ color: 'var(--ink)' }}>
                还没有做题记录
              </p>
              <p className="mt-1 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
                去刷一套题，开启你的上分之路吧
              </p>
              <Link
                className="mt-4 inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-[13px] font-bold text-white v41-btn-grape"
                to="/practice"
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
                  className="lucide lucide-target size-4"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="10" />
                  <circle cx="12" cy="12" r="6" />
                  <circle cx="12" cy="12" r="2" />
                </svg>
                开始练习
              </Link>
            </div>
          )}
        </div>
      </div>
      <div className="pb-10" />
    </main>
  )
}
