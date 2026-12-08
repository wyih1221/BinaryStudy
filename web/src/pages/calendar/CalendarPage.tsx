import { useReveal } from '../../lib/useReveal'
import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin from '@fullcalendar/interaction'
import listPlugin from '@fullcalendar/list'
import zhCn from '@fullcalendar/core/locales/zh-cn'
import FullCalendar from '@fullcalendar/react'
import { addMonths, addYears, format, parseISO } from 'date-fns'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { EventClickArg } from '@fullcalendar/core'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { diaryApi, toDiaryEntry } from '../../api/diary'
import { entryDate, type DiaryEntry } from '../diary/diaryStore'
import { paperColorStyle } from '../diary/paperColor'
import { dayInfo, yearInfo } from './lunarDay'
import { YearView } from './YearView'
import { Almanac } from './Almanac'
import { courseBackground, slots, useActiveSchedule, weeksOf } from '../schedule/schedule'
import styles from './CalendarPage.module.css'

type Mode = 'month' | 'list' | 'year'

function narrowScreen() {
  return window.matchMedia('(max-width: 720px)').matches
}

export function CalendarPage() {
  const contentRef = useReveal()
  const navigate = useNavigate()
  const calendarRef = useRef<FullCalendar>(null)
  const calendarRoot = useRef<HTMLDivElement>(null)
  const [almanacDate, setAlmanacDate] = useState<Date>()
  const [mode, setMode] = useState<Mode>(() => (narrowScreen() ? 'list' : 'month'))
  const [anchor, setAnchor] = useState(() => new Date())
  const [entries, setEntries] = useState<DiaryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)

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

  const live = useMemo(() => entries.filter((entry) => !entry.deleted), [entries])
  const { data: timetable, isPending: schedulePending } = useActiveSchedule(true)

  const events = useMemo(() => {
    // 同一天先课程后手账：数组顺序决定并列时的次序，显式 eventOrder 里也去掉了 title
    const courses = timetable ? weeksOf(timetable.weeks).flatMap(week => slots(timetable, week).map(item => ({
      id: `course-${item.course.id}-${item.index}-${item.day}`,
      title: item.course.name,
      start: item.day,
      allDay: true,
      backgroundColor: courseBackground(item.course.color),
      borderColor: item.course.color,
      extendedProps: { schedule: true, date: item.day, clock: item.start },
    }))) : []
    const diaries = live.map(entry => ({
      id: String(entry.at),
      title: entry.title || '无标题',
      start: entryDate(entry),
      allDay: true,
      extendedProps: { at: entry.at, date: entryDate(entry), paper: entry.paper ?? 'cream', paperColor: entry.paperColor },
    }))
    return [...courses, ...diaries]
  }, [live, timetable])

  // 展开浮层的宽度跟日历里一天占的格子等宽：量出列宽写进 --day-cell
  useEffect(() => {
    const root = calendarRoot.current
    if (!root) return
    const measure = () => {
      const cell = root.querySelector<HTMLElement>('.fc-daygrid-day')
      const width = cell?.getBoundingClientRect().width
      if (width) root.style.setProperty('--day-cell', `${Math.round(width)}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
  }, [mode, events.length])

  const marks = useMemo(() => new Set(live.map((entry) => entryDate(entry))), [live])
  const courseMarks = useMemo(() => new Set(events.filter(event => 'schedule' in event.extendedProps).map(event => event.start)), [events])
  const month = format(anchor, 'yyyy-MM')
  const visibleEvents = useMemo(() => mode === 'month' ? events.filter(event => event.start.startsWith(month + '-')) : events, [events, mode, month])

  function shift(delta: number) {
    goto(mode === 'year' ? addYears(anchor, delta) : addMonths(anchor, delta))
  }

  function goToday() {
    goto(new Date())
  }

  function goto(date: Date) {
    setAnchor(date)
    calendarRef.current?.getApi().gotoDate(date)
  }

  function openEntry(info: EventClickArg) {
    if (info.event.extendedProps.schedule) {
      navigate('/schedule?view=primary&day=' + info.event.extendedProps.date)
      return
    }
    const { at, date } = info.event.extendedProps as { at: number; date: string }
    navigate(`/diary?day=${date}&at=${at}`)
  }

  const year = anchor.getFullYear()
  const selectedDate = format(anchor, 'yyyy-MM-dd')
  const title = mode === 'year' ? `${year} 年` : format(anchor, 'yyyy 年 M 月')

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content">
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
          <div className={styles.toolbar}>
            <div className={styles.nav}>
              <button type="button" className={styles.iconBtn} aria-label="上一页" onClick={() => shift(-1)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
              </button>

              <div className={styles.titleBlock}>
                <h2 className={styles.title}>{title}</h2>
                <span className={styles.ganzhi}>{yearInfo(year)}</span>
              </div>

              <button type="button" className={styles.iconBtn} aria-label="下一页" onClick={() => shift(1)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
              </button>

              <button type="button" className={styles.todayBtn} onClick={goToday}>今天</button>
            </div>

            <div className={styles.right}>
              <label className={styles.jump} title="跳到指定日期">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="5" width="18" height="16" rx="2" />
                  <path d="M16 3v4M8 3v4M3 11h18" />
                </svg>
                <input
                  type="date"
                  value={selectedDate}
                  aria-label="跳转到日期"
                  onChange={(event) => {
                    const { value } = event.currentTarget
                    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) goto(parseISO(value))
                  }}
                />
              </label>

              <div className={styles.switch} role="tablist" aria-label="切换视图">
                <button type="button" role="tab" aria-selected={mode === 'year'} onClick={() => setMode('year')}>年</button>
                <button type="button" role="tab" aria-selected={mode === 'month'} onClick={() => setMode('month')}>月</button>
                <button type="button" role="tab" aria-selected={mode === 'list'} onClick={() => setMode('list')}>列表</button>
              </div>
            </div>
          </div>

          {failed ? (
            <div className={styles.state}>
              <span>手账没读出来，先确认后端已启动</span>
              <button type="button" className={styles.retry} onClick={() => setReload((value) => value + 1)}>重试</button>
            </div>
          ) : mode === 'year' ? (
            <div className={styles.yearWrap}>
              <YearView year={year} selectedDate={selectedDate} marks={marks} courseMarks={courseMarks} onPick={(date) => {
                goto(date)
                setMode('month')
              }} />
            </div>
          ) : (
            <div className={styles.calendar} ref={calendarRoot}>
              {mode === 'month' && <div className={styles.legend} aria-label="日历图例">
                <span data-kind="course">课程</span><span data-paper="cream">手账</span>
              </div>}
              <FullCalendar
                key={mode}
                ref={calendarRef}
                plugins={[dayGridPlugin, listPlugin, interactionPlugin]}
                initialView={mode === 'list' ? 'listMonth' : 'dayGridMonth'}
                initialDate={anchor}
                locale={zhCn}
                firstDay={1}
                headerToolbar={false}
                height="auto"
                expandRows
                dayHeaderFormat={{ weekday: 'short' }}
                views={{ dayGridMonth: { dayMaxEvents: 3, fixedWeekCount: false } }}
                moreLinkText={(count) => `+${count} 项`}
                noEventsText={loading || schedulePending ? ' ' : '这个月还没有安排'}
                nowIndicator
                events={visibleEvents}
                dayCellContent={(arg) => {
                  const info = dayInfo(arg.date)
                  return (
                    <button type="button" className={styles.cellTop} aria-label={`${format(arg.date, 'yyyy-MM-dd')} 黄历`}
                      onClick={(event) => { event.stopPropagation(); setAlmanacDate(arg.date) }}
                      data-selected={format(arg.date, 'yyyy-MM-dd') === selectedDate || undefined}>
                      <span className={styles.dayNum}>{arg.date.getDate()}</span>
                      <span className={styles.lunar} data-tone={info.tone}>
                        {info.lunar}
                        {info.label && <i className={styles.lunarLabel}>{info.label}</i>}
                        {info.rest && <i className={styles.rest} data-work={info.rest === '班'}>{info.rest}</i>}
                      </span>
                    </button>
                  )
                }}
                eventDisplay="block"
                eventOrder="start,-duration,allDay"
                displayEventTime={false}
                eventContent={({ event, view }) => (
                  <div className={styles.eventText} data-paper={event.extendedProps.paper} style={paperColorStyle(event.extendedProps.paperColor)}>
                    {!event.extendedProps.schedule && !view.type.startsWith('list') && (
                      <svg className={styles.diaryMark} viewBox="0 0 12 12" aria-hidden="true">
                        <path d="M8.6 1.9a1.4 1.4 0 0 1 2 2L4.4 10.1 1.6 10.6l.5-2.8z" />
                      </svg>
                    )}
                    {event.extendedProps.schedule && <span className={styles.eventTime}>{event.extendedProps.clock}</span>}
                    <span className={styles.eventName}>{event.title}</span>
                    {view.type.startsWith('list') && <span className={styles.eventKind}>{event.extendedProps.schedule ? '课程' : '手账'}</span>}
                  </div>
                )}
                eventDidMount={({ el, event }) => {
                  const label = event.extendedProps.schedule ? `课程 ${event.extendedProps.clock} ${event.title}` : `手账 ${event.title}`
                  if (event.extendedProps.schedule) {
                    el.style.setProperty('--course-bg', event.backgroundColor)
                    el.style.setProperty('--course-accent', event.borderColor)
                  }
                  el.setAttribute('aria-label', label)
                  el.title = label
                }}
                eventClassNames={(arg) => {
                  if (arg.event.extendedProps.schedule) return [styles.courseEvent]
                  return [styles.diaryEvent]
                }}
                eventClick={openEntry}
                dateClick={(info) => setAlmanacDate(info.date)}
              />
            </div>
          )}
        </div>

        <div className="pb-10" />
        {almanacDate && <Almanac date={almanacDate} onClose={() => setAlmanacDate(undefined)} />}
      </div>
    </main>
  )
}
