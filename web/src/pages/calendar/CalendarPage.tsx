import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin from '@fullcalendar/interaction'
import listPlugin from '@fullcalendar/list'
import zhCn from '@fullcalendar/core/locales/zh-cn'
import FullCalendar from '@fullcalendar/react'
import timeGridPlugin from '@fullcalendar/timegrid'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { EventClickArg } from '@fullcalendar/core'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { diaryApi, toDiaryEntry } from '../../api/diary'
import type { DiaryEntry } from '../diary/diaryStore'
import styles from './CalendarPage.module.css'

const papers = ['cream', 'rose', 'blue', 'mint'] as const

/** 手机宽度放不下周视图和三个视图按钮，默认切到列表 */
function narrowScreen() {
  return window.matchMedia('(max-width: 720px)').matches
}

export function CalendarPage() {
  const navigate = useNavigate()
  const [entries, setEntries] = useState<DiaryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [narrow] = useState(narrowScreen)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setFailed(false)
    diaryApi.list('all')
      .then(({ items }) => {
        if (alive) setEntries(items.map(toDiaryEntry))
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => { alive = false }
  }, [reload])

  const events = useMemo(
    () => entries
      .filter((entry) => !entry.deleted)
      .map((entry) => ({
        id: String(entry.at),
        title: entry.title || '无标题',
        start: entry.date,
        allDay: true,
        extendedProps: { at: entry.at, date: entry.date, paper: entry.paper ?? 'cream' },
      })),
    [entries],
  )

  function openEntry(info: EventClickArg) {
    const { at, date } = info.event.extendedProps as { at: number; date: string }
    navigate(`/diary?day=${date}&at=${at}`)
  }

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div className="app-page-content">
        <div className="v3-page-head">
          <div>
            <h1
              className="font-display text-2xl font-extrabold v41-page-title flex items-center gap-2"
              style={{ color: 'var(--ink)' }}
            >
              <PageTitleIcon route="/calendar" />
              日历
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/schedule"
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold transition-transform hover:-translate-y-0.5 v41-btn-clay-ghost"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden="true">
                <path d="M9 3H5a2 2 0 0 0-2 2v4m6-6h10a2 2 0 0 1 2 2v4M9 3v18m0 0h10a2 2 0 0 0 2-2V9M9 21H5a2 2 0 0 1-2-2V9m0 0h18" />
              </svg>
              去设置学期
            </Link>
          </div>
        </div>

        <div className={styles.wrap}>
          {loading ? (
            <p className={styles.state}>正在读取手账…</p>
          ) : failed ? (
            <div className={styles.state}>
              <span>手账没读出来，先确认后端已启动</span>
              <button type="button" className={styles.retry} onClick={() => setReload((value) => value + 1)}>重试</button>
            </div>
          ) : (
            <div className={styles.calendar}>
              <FullCalendar
                plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
                initialView={narrow ? 'listMonth' : 'dayGridMonth'}
                locale={zhCn}
                firstDay={1}
                headerToolbar={narrow
                  ? { left: 'prev,next', center: 'title', right: 'today,dayGridMonth,listMonth' }
                  : { left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,listMonth' }}
                buttonText={{ today: '今天', month: '月', week: '周', list: '列表' }}
                height="auto"
                expandRows
                dayHeaderFormat={{ weekday: 'short' }}
                views={{
                  dayGridMonth: { dayMaxEvents: narrow ? 2 : 3, fixedWeekCount: false },
                  timeGridWeek: {
                    height: 520,
                    slotMinTime: '06:00:00',
                    slotMaxTime: '23:00:00',
                    slotDuration: '01:00:00',
                    slotLabelFormat: { hour: '2-digit', hour12: false },
                  },
                }}
                moreLinkText={(count) => `还有 ${count} 篇`}
                noEventsText="这个月还没有手账"
                allDayText="全天"
                nowIndicator
                events={events}
                dayCellContent={(arg) => String(arg.date.getDate())}
                eventDisplay="block"
                displayEventTime={false}
                eventClassNames={(arg) => {
                  const paper = arg.event.extendedProps.paper as string
                  const key = (papers as readonly string[]).includes(paper) ? paper : 'cream'
                  // 列表视图整行不染色，只让圆点带纸色
                  return arg.view.type.startsWith('list')
                    ? [styles.listRow, styles[`dot_${key}`]]
                    : [styles.chip, styles[`chip_${key}`]]
                }}
                eventClick={openEntry}
                dateClick={(info) => navigate(`/diary/write?day=${info.dateStr.slice(0, 10)}`)}
              />
            </div>
          )}
        </div>

        <div className="pb-10" />
      </div>
    </main>
  )
}
