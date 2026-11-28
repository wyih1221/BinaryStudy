import {
  addDays,
  addMonths,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from '../../lib/toast'

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

export function CalendarPage() {
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const today = new Date()

  // 6 行 × 7 列，周一开头，覆盖整月
  const cells = useMemo(() => {
    const first = startOfWeek(startOfMonth(month), { weekStartsOn: 1 })
    return Array.from({ length: 42 }, (_, i) => addDays(first, i))
  }, [month])

  function shift(delta: number) {
    setMonth((m) => startOfMonth(addMonths(m, delta)))
  }

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div className="px-6 py-8 md:px-10">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1
              className="font-display text-2xl font-extrabold v41-page-title flex items-center gap-2"
              style={{ color: 'var(--ink)' }}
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
                className="lucide lucide-calendar-days size-6"
                aria-hidden="true"
                style={{ color: 'var(--grape)' }}
              >
                <path d="M8 2v4" />
                <path d="M16 2v4" />
                <rect width="18" height="18" x="3" y="4" rx="2" />
                <path d="M3 10h18" />
                <path d="M8 14h.01" />
                <path d="M12 14h.01" />
                <path d="M16 14h.01" />
                <path d="M8 18h.01" />
                <path d="M12 18h.01" />
                <path d="M16 18h.01" />
              </svg>
              日历
            </h1>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--ink-soft)' }}>
              课程、作业、日程一览
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center gap-1 rounded-full p-1"
              role="tablist"
              aria-label="切换日历视图"
              style={{ backgroundColor: 'var(--cream-deep)', border: '2px solid var(--line)' }}
            >
              <button
                role="tab"
                aria-selected
                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-bold transition-all text-white v41-btn-grape"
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
                  className="lucide lucide-calendar-days size-3.5"
                  aria-hidden="true"
                >
                  <path d="M8 2v4" />
                  <path d="M16 2v4" />
                  <rect width="18" height="18" x="3" y="4" rx="2" />
                  <path d="M3 10h18" />
                  <path d="M8 14h.01" />
                  <path d="M12 14h.01" />
                  <path d="M16 14h.01" />
                  <path d="M8 18h.01" />
                  <path d="M12 18h.01" />
                  <path d="M16 18h.01" />
                </svg>
                月视图
              </button>
              <button
                role="tab"
                aria-selected={false}
                onClick={() => toast('周视图还在做，先用月视图')}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-bold transition-all"
                style={{ color: 'var(--ink-soft)' }}
              >
                周视图
              </button>
            </div>

            <Link
              to="/schedule"
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold transition-transform hover:-translate-y-0.5 v41-btn-clay-ghost"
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
                className="lucide lucide-table-2 size-4"
                aria-hidden="true"
              >
                <path d="M9 3H5a2 2 0 0 0-2 2v4m6-6h10a2 2 0 0 1 2 2v4M9 3v18m0 0h10a2 2 0 0 0 2-2V9M9 21H5a2 2 0 0 1-2-2V9m0 0h18" />
              </svg>
              去设置学期
            </Link>
          </div>
        </div>

        <div>
          <div
            className="overflow-hidden rounded-2xl"
            style={{ backgroundColor: 'var(--card)', border: '2px solid var(--line)' }}
          >
            <div
              className="flex items-center justify-between gap-2 px-3 py-2.5"
              style={{ borderBottom: '2px solid var(--line)' }}
            >
              <button
                type="button"
                onClick={() => shift(-1)}
                className="inline-flex size-8 items-center justify-center rounded-full text-[15px] font-bold transition-colors"
                style={{ background: 'var(--cream)', color: 'var(--ink-soft)' }}
                aria-label="上一月"
              >
                ‹
              </button>
              <div className="flex items-center gap-2">
                <span
                  className="text-[15px] font-extrabold"
                  style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
                >
                  {format(month, 'yyyy 年 M 月', { locale: zhCN })}
                </span>
                <button
                  type="button"
                  onClick={() => setMonth(startOfMonth(new Date()))}
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                  style={{ background: 'var(--grape-soft)', color: 'var(--grape-deep)' }}
                >
                  今天
                </button>
              </div>
              <button
                type="button"
                onClick={() => shift(1)}
                className="inline-flex size-8 items-center justify-center rounded-full text-[15px] font-bold transition-colors"
                style={{ background: 'var(--cream)', color: 'var(--ink-soft)' }}
                aria-label="下一月"
              >
                ›
              </button>
            </div>

            <div className="grid grid-cols-7" style={{ borderBottom: '2px solid var(--line)' }}>
              {WEEKDAYS.map((d, i) => (
                <div
                  key={d}
                  className="py-2 text-center text-[11px] font-extrabold sm:text-[12px]"
                  style={
                    i >= 5
                      ? { backgroundColor: 'var(--cream-deep)', color: 'var(--ink-soft)' }
                      : { backgroundColor: 'var(--grape-soft)', color: 'var(--grape-deep)' }
                  }
                >
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7">
              {cells.map((date) => {
                const inMonth = isSameMonth(date, month)
                const isToday = isSameDay(date, today)
                const iso = format(date, 'yyyy-MM-dd')
                return (
                  <button
                    key={iso}
                    type="button"
                    title={iso}
                    aria-label={`查看 ${iso} 的课程与日程`}
                    onClick={() => toast(`${format(date, 'M 月 d 日', { locale: zhCN })} 暂无课程与日程`)}
                    className="flex min-h-[72px] flex-col items-stretch p-1 text-left transition-colors sm:min-h-[104px] sm:p-1.5"
                    style={{ opacity: inMonth ? 1 : 0.45 }}
                  >
                    <div className="mb-1 flex items-center justify-between gap-1">
                      <span
                        className="inline-flex size-[22px] items-center justify-center rounded-full text-[11px] font-extrabold sm:text-[12px]"
                        style={
                          isToday
                            ? {
                                background: 'var(--grape)',
                                color: '#fff',
                                border: '2px solid transparent',
                              }
                            : {
                                color: inMonth ? 'var(--ink)' : 'var(--ink-faint)',
                                border: '2px solid transparent',
                              }
                        }
                      >
                        {format(date, 'd')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 sm:hidden" />
                    <div className="hidden min-w-0 flex-1 flex-col gap-0.5 sm:flex" />
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        <p className="mt-3 text-center text-[11px] sm:hidden" style={{ color: 'var(--ink-faint)' }}>
          小屏下每天只显示日期，点一下看当天的课程与日程
        </p>
        <div className="pb-10" />
      </div>
    </main>
  )
}
