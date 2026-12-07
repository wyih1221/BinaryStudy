import { Pagination, useListPagination } from '../../components/Pagination'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { levelLabel } from '../../components/LevelTag'
import { useMemo, useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import type { Question } from '../../data/types'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import { usePracticeStore, useQuestionsWithHistory } from '../../stores/practice'

type SortKey = 'lib' | 'type' | 'time'

const TYPE_CHIPS = ['全部', '单选题', '多选题', '判断题', '填空题']
const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'lib', label: '按题库' },
  { key: 'type', label: '按题型' },
  { key: 'time', label: '按时间' },
]

interface Row {
  question: Question
  pick: string
  at: number
}

export function MistakesPage() {
  const questions = useQuestionsWithHistory()
  const autoCollect = useAuth((s) => s.user?.settings?.wrongbookAuto !== false)
  const wrong = usePracticeStore((s) => s.wrong)
  const removeWrong = usePracticeStore((s) => s.removeWrong)
  const contentRef = useReveal<HTMLDivElement>()

  const [removing, setRemoving] = useState(false)
  const [type, setType] = useState('全部')
  const [keyword, setKeyword] = useState('')
  const [sort, setSort] = useState<SortKey>('lib')

  const all = useMemo<Row[]>(() => {
    const byId = new Map(questions.map((q) => [q.id, q]))
    return wrong
      .map((w) => {
        const q = byId.get(w.id)
        return q ? { question: q, pick: w.pick, at: w.at } : null
      })
      .filter((x): x is Row => x !== null)
  }, [questions, wrong])

  const stats = useMemo(() => {
    const week = all.filter((x) => Date.now() - x.at < 7 * 864e5).length
    return {
      total: all.length,
      week,
      libs: new Set(all.map((x) => x.question.subject)).size,
      types: new Set(all.map((x) => x.question.type)).size,
    }
  }, [all])

  const shown = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    const list = all.filter(({ question }) => {
      if (type !== '全部' && question.type !== type) return false
      if (kw && !`${question.stem}${question.subject}${question.chapter}`.toLowerCase().includes(kw)) {
        return false
      }
      return true
    })
    if (sort === 'time') list.sort((a, b) => b.at - a.at)
    else if (sort === 'type') list.sort((a, b) => a.question.type.localeCompare(b.question.type))
    else list.sort((a, b) => a.question.subject.localeCompare(b.question.subject))
    return list
  }, [all, type, keyword, sort])

  const pagination = useListPagination(shown, JSON.stringify([type, keyword, sort]))
  const listTop = useRef<HTMLDivElement>(null)

  const groups =
    sort === 'lib' ? stats.libs : sort === 'type' ? stats.types : all.length

  const firstId = all[0]?.question.id

  async function handleRemove(id: string) {
    if (removing) return
    setRemoving(true)
    try {
      await removeWrong(id)
      toast('已移出错题本')
    } catch (error) {
      toast(error instanceof Error ? error.message : '移出失败，请重试', 'error')
    } finally {
      setRemoving(false)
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
              <PageTitleIcon route="/mistakes" />
              错题本
            </h2>
          </div>
          {firstId ? (
            <Link
              to={`/practice?q=${encodeURIComponent(firstId)}&redo=1`}
              className="inline-flex shrink-0 items-center justify-center gap-2 h-9 px-4 text-sm font-semibold rounded-full v41-btn-grape"
            >
              开始复习 →
            </Link>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex shrink-0 items-center justify-center gap-2 h-9 px-4 text-sm font-semibold rounded-full v41-btn-grape opacity-50 pointer-events-none"
            >
              开始复习 →
            </button>
          )}
        </div>

        <div className="v3-stats">
          <div className="v3-stat">
            <div className="v3-stat-ic" style={{ background: 'var(--grape-soft)' }}>
              ❗
            </div>
            <div className="flex flex-col">
              <div className="v3-stat-label">总错题</div>
              <div className="v3-stat-val tabular-nums">
                {stats.total}
                <em>道</em>
              </div>
            </div>
          </div>
          <div className="v3-stat">
            <div className="v3-stat-ic" style={{ background: 'var(--grape-soft)' }}>
              📅
            </div>
            <div className="flex flex-col">
              <div className="v3-stat-label">本周新增</div>
              <div className="v3-stat-val tabular-nums">
                {stats.week}
                <em>道</em>
              </div>
            </div>
          </div>
          <div className="v3-stat">
            <div className="v3-stat-ic" style={{ background: 'var(--mint-soft)' }}>
              📚
            </div>
            <div className="flex flex-col">
              <div className="v3-stat-label">涉及题库</div>
              <div className="v3-stat-val tabular-nums">
                {stats.libs}
                <em>套</em>
              </div>
            </div>
          </div>
          <div className="v3-stat">
            <div className="v3-stat-ic" style={{ background: 'var(--grape-soft)' }}>
              🧩
            </div>
            <div className="flex flex-col">
              <div className="v3-stat-label">涉及题型</div>
              <div className="v3-stat-val tabular-nums">
                {stats.types}
                <em>种</em>
              </div>
            </div>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center gap-2.5 rounded-[var(--r-md)] bh-softcard px-3.5 py-2.5 mb-4 md:px-4 md:py-3 md:gap-3"
          style={{ background: 'var(--grape-soft)' }}
        >
          <div
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--grape)] text-sm text-white md:size-8 md:text-base"
            style={{ boxShadow: '0 4px 12px -4px rgba(79,70,229,.45)' }}
          >
            🧠
          </div>
          <div className="min-w-0 flex-1 text-[11px] font-semibold leading-relaxed text-[var(--grape-deep)] md:text-[12px]">
            错题本共有 <b>{stats.total} 道错题</b>待复习，趁记忆还热，现在复习效果最好！
          </div>
          <button
            type="button"
            disabled={!firstId}
            className="shrink-0 rounded-full bg-[var(--grape)] px-3 py-1 text-[11px] font-extrabold text-white transition-transform hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50 md:px-3.5 md:py-1.5 v41-btn-grape"
          >
            开始复习
          </button>
        </div>

        <div className="mb-4">
          <div className="flex flex-col flex-wrap gap-3 rounded-[24px] bg-paper px-4 py-3 bh-softcard md:flex-row md:items-center md:gap-3 md:px-5 md:py-3.5">
            <div className="flex shrink-0 flex-wrap items-center justify-center gap-1.5 md:justify-start md:gap-2">
              {TYPE_CHIPS.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`mis-filter-chip${t === type ? ' on' : ''}`}
                  onClick={() => setType(t)}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="hidden h-6 w-px bg-[var(--line)] md:block" />

            <div className="mis-filter-search min-w-0 flex-1">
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
                className="lucide lucide-search size-4"
                aria-hidden="true"
              >
                <path d="m21 21-4.34-4.34" />
                <circle cx="11" cy="11" r="8" />
              </svg>
              <input
                aria-label="搜索错题"
                placeholder="搜索错题…"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>

            <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--bg)] p-0.5 bh-softcard">
              {SORTS.map((s) => {
                const on = s.key === sort
                return (
                  <button
                    key={s.key}
                    type="button"
                    className="rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors md:text-[12px]"
                    style={{
                      background: on ? 'var(--grape)' : 'transparent',
                      color: on ? '#fff' : 'var(--ink-soft)',
                      boxShadow: on ? 'var(--sh-2)' : 'none',
                    }}
                    onClick={() => setSort(s.key)}
                  >
                    {s.label}
                  </button>
                )
              })}
            </div>

            <div className="flex items-center gap-2 md:contents">
              <div className="relative shrink-0">
                <button
                  type="button"
                  className="mis-filter-select"
                  onClick={() => toast('当前只有官方真题一个题库')}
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
                    className="lucide lucide-book-open size-4 text-[var(--grape)]"
                    aria-hidden="true"
                  >
                    <path d="M12 7v14" />
                    <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
                  </svg>
                  <span className="truncate max-w-[100px] sm:max-w-[140px] text-[var(--grape-deep)] font-semibold">
                    全部题库
                  </span>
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
                    className="lucide lucide-chevron-down size-4 text-[var(--grape)] transition-transform"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="v3-sec-head">
          <div className="v3-sec-title">
            错题列表{' '}
            <span className="ml-1.5 text-xs font-normal text-[var(--ink-faint)]">
              共 {all.length} 题 · {groups} 组
            </span>
          </div>
        </div>

        <div className="pb-10">
          {shown.length ? (
            <div ref={listTop} style={{ scrollMarginTop: 76 }}>
              <Pagination page={pagination.page} pageCount={pagination.pageCount} label="错题本分页"
                onChange={(page) => {
                  pagination.setPage(page)
                  listTop.current?.scrollIntoView({ block: 'start' })
                }} />
              <div className="bh-mis-list">
                {pagination.items.map(({ question, pick }) => (
                  <article key={question.id} className="bh-mis-item">
                    <div className="bh-mis-top">
                      <span className="bh-mis-tag">{question.subject}</span>
                      <span className="bh-mis-tag">{question.type}</span>
                      <span className="bh-mis-tag">{levelLabel(question.level)}</span>
                      <span>{question.chapter}</span>
                    </div>
                    <p className="bh-mis-stem">{question.stem}</p>
                    <div className="bh-mis-ans">
                      <span>
                        你的答案 <span className="bad">{pick || '未选'}</span>
                      </span>
                      <span>
                        正确答案 <span className="good">{question.answer}</span>
                      </span>
                    </div>
                    <div className="bh-mis-foot">
                      <Link
                        className="bh-mis-act is-main"
                        to={`/practice?q=${encodeURIComponent(question.id)}&redo=1`}
                      >
                        重做这题
                      </Link>
                      <button
                        type="button"
                        className="bh-mis-act"
                        disabled={removing}
                        onClick={() => handleRemove(question.id)}
                      >
                        移出错题本
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              <Pagination page={pagination.page} pageCount={pagination.pageCount} label="错题本分页底部"
                onChange={(page) => {
                  pagination.setPage(page)
                  listTop.current?.scrollIntoView({ block: 'start' })
                }} />
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-20">
              <div
                className="flex size-20 items-center justify-center rounded-full"
                style={{ background: 'var(--mint-soft)' }}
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
                  className="lucide lucide-circle-check-big size-10"
                  aria-hidden="true"
                  style={{ color: 'var(--mint)' }}
                >
                  <path d="M21.801 10A10 10 0 1 1 17 3.335" />
                  <path d="m9 11 3 3L22 4" />
                </svg>
              </div>
              <p className="mt-6 text-lg font-semibold text-ink">
                {all.length ? '没有符合条件的错题' : '还没有错题，继续保持！'}
              </p>
              <p className="mt-2 text-sm text-[var(--ink-soft)]">
                {all.length
                  ? '换个筛选条件试试'
                  : autoCollect ? '做错的题目会自动收录到这里' : '答错后可从题目解析处手动加入'}
              </p>
              {!all.length ? (
                <div className="mt-6 flex items-center gap-3">
                  <Link
                    to="/practice"
                    className="inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-semibold rounded-full v41-btn-grape"
                  >
                    去刷题
                  </Link>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
