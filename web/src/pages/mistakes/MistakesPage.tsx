import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { questions } from '../../data/questions'
import type { Question } from '../../data/types'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { usePracticeStore } from '../../stores/practice'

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
  const wrong = usePracticeStore((s) => s.wrong)
  const removeWrong = usePracticeStore((s) => s.removeWrong)
  const contentRef = useReveal<HTMLDivElement>()

  const [type, setType] = useState('全部')
  const [keyword, setKeyword] = useState('')
  const [sort, setSort] = useState<SortKey>('lib')
  const [compact, setCompact] = useState(false)

  const all = useMemo<Row[]>(() => {
    const byId = new Map(questions.map((q) => [q.id, q]))
    return wrong
      .map((w) => {
        const q = byId.get(w.id)
        return q ? { question: q, pick: w.pick, at: w.at } : null
      })
      .filter((x): x is Row => x !== null)
  }, [wrong])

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

  const groups =
    sort === 'lib' ? stats.libs : sort === 'type' ? stats.types : all.length

  const firstId = all[0]?.question.id

  function handleRemove(id: string) {
    removeWrong(id)
    toast('已移出错题本')
  }

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="px-6 pb-5 pt-0 md:px-10 md:py-8">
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
                className="lucide lucide-circle-alert size-6"
                aria-hidden="true"
                style={{ color: 'var(--grape)' }}
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" x2="12" y1="8" y2="12" />
                <line x1="12" x2="12.01" y1="16" y2="16" />
              </svg>
              错题本
            </h2>
            <div className="v3-sub">
              共 {stats.total} 道错题 · 从错误中学习，稳过每一场考试
            </div>
          </div>
          {firstId ? (
            <Link
              to={`/practice?q=${encodeURIComponent(firstId)}`}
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
          <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--grape)] text-sm text-white shadow-[2px_2px_0_var(--grape-deep)] md:size-8 md:text-base">
            🧠
          </div>
          <div className="min-w-0 flex-1 text-[11px] font-semibold leading-relaxed text-[var(--grape-deep)] md:text-[12px]">
            错题本共有 <b>{stats.total} 道错题</b>待复习，趁记忆还热，现在复习效果最好！
          </div>
          <button
            type="button"
            disabled={!firstId}
            className="shrink-0 rounded-full border-2 border-[var(--grape-deep)] bg-[var(--grape)] px-3 py-1 text-[11px] font-extrabold text-white shadow-[2px_2px_0_var(--grape-deep)] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[3px_3px_0_var(--grape-deep)] disabled:cursor-not-allowed disabled:opacity-50 md:px-3.5 md:py-1.5 v41-btn-grape"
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
                      boxShadow: on ? '1px 1px 0 var(--grape-deep)' : 'none',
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
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="mis-filter-chip"
              onClick={() => setCompact((v) => !v)}
            >
              {compact ? '舒适显示' : '紧凑显示'}
            </button>
          </div>
        </div>

        <div className="pb-10">
          {shown.length ? (
            <div className={`bh-mis-list${compact ? ' is-compact' : ''}`}>
              {shown.map(({ question, pick }) => (
                <article key={question.id} className="bh-mis-item">
                  <div className="bh-mis-top">
                    <span className="bh-mis-tag">{question.subject}</span>
                    <span className="bh-mis-tag">{question.type}</span>
                    <span className="bh-mis-tag">{question.level}</span>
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
                      to={`/practice?q=${encodeURIComponent(question.id)}`}
                    >
                      重做这题
                    </Link>
                    <button
                      type="button"
                      className="bh-mis-act"
                      onClick={() => handleRemove(question.id)}
                    >
                      移出错题本
                    </button>
                  </div>
                </article>
              ))}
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
                  : '做完练习后，做错的题目会自动收录到这里'}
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
