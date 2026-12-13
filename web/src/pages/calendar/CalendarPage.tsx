import { SegmentedSlider } from '../../components/SegmentedSlider'
import { useReveal } from '../../lib/useReveal'
import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin from '@fullcalendar/interaction'
import listPlugin from '@fullcalendar/list'
import zhCn from '@fullcalendar/core/locales/zh-cn'
import FullCalendar from '@fullcalendar/react'
import { addMonths, addYears, format, parseISO } from 'date-fns'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SyntheticEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { EventClickArg } from '@fullcalendar/core'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { diaryListQuery } from '../../api/diary'
import { useAuth } from '../../stores/auth'
import { entryDate } from '../diary/diaryStore'
import type { Paper } from '../diary/diaryStore'
import { paperColorStyle } from '../diary/paperColor'
import { dayInfo, yearInfo } from './lunarDay'
import { YearView } from './YearView'
import { Almanac, type AlmanacTab, type DayAgendaItem } from './Almanac'
import { courseBackground, slots, useActiveSchedule, weeksOf } from '../schedule/schedule'
import { schedulePath, withSearch } from '../../lib/studyRoutes'
import styles from './CalendarPage.module.css'

type Mode = 'month' | 'list' | 'year'

/** 课程和笔记拼在同一张事件表里，schedule 区分来源 */
type CalendarEvent = {
  id: string
  title: string
  start: string
  allDay: true
  backgroundColor?: string
  borderColor?: string
  extendedProps: {
    schedule: boolean
    date: string
    clock?: string
    at?: number
    paper?: Paper
    paperColor?: string
  }
}

function isMode(value: string | null): value is Mode {
  return value === 'month' || value === 'list' || value === 'year'
}

const NARROW_QUERY = '(max-width: 900px)'

function narrowScreen() {
  return window.matchMedia(NARROW_QUERY).matches
}

export function CalendarPage() {
  const contentRef = useReveal()
  const navigate = useNavigate()
  const calendarRef = useRef<FullCalendar>(null)
  const calendarRoot = useRef<HTMLDivElement>(null)
  const userId = useAuth((s) => s.user?.id)
  const [searchParams, setSearchParams] = useSearchParams()
  const [almanacDate, setAlmanacDate] = useState<Date>()
  const [almanacTab, setAlmanacTab] = useState<AlmanacTab>('almanac')
  const view = searchParams.get('view')
  const mode: Mode = isMode(view) ? view : (narrowScreen() ? 'list' : 'month')
  const [anchor, setAnchor] = useState(() => new Date())

  function setMode(next: Mode) {
    if (next === view) return
    const params = new URLSearchParams(searchParams)
    params.set('view', next)
    setSearchParams(params)
  }
  const diaryQuery = useQuery(diaryListQuery(userId))
  const entries = diaryQuery.data ?? []
  const loading = diaryQuery.isPending
  const failed = diaryQuery.isError && !diaryQuery.data

  const live = useMemo(() => entries.filter((entry) => !entry.deleted), [entries])
  const { data: timetable, isPending: schedulePending } = useActiveSchedule(true)

  const events = useMemo<CalendarEvent[]>(() => {
    // 同一天先课程后笔记：数组顺序决定并列时的次序，显式 eventOrder 里也去掉了 title
    const courses: CalendarEvent[] = timetable ? weeksOf(timetable.weeks).flatMap(week => slots(timetable, week).map(item => ({
      id: `course-${item.course.id}-${item.index}-${item.day}`,
      title: item.course.name,
      start: item.day,
      allDay: true,
      backgroundColor: courseBackground(item.course.color),
      borderColor: item.course.color,
      extendedProps: { schedule: true, date: item.day, clock: item.start },
    }))) : []
    const diaries: CalendarEvent[] = live.map(entry => ({
      id: String(entry.at),
      title: entry.title || '无标题',
      start: entryDate(entry),
      allDay: true,
      extendedProps: { schedule: false, at: entry.at, date: entryDate(entry), paper: entry.paper ?? 'cream', paperColor: entry.paperColor },
    }))
    return [...courses, ...diaries]
  }, [live, timetable])

  useEffect(() => {
    if (view === mode) return
    const params = new URLSearchParams(searchParams)
    params.set('view', mode)
    setSearchParams(params, { replace: true })
  }, [view, mode, searchParams, setSearchParams])

  // 窗口跨过断点时自动换视图，月视图在窄屏会被挤成一行字
  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY)
    const sync = () => {
      const next: Mode = query.matches ? 'list' : 'month'
      setSearchParams((prev) => {
        if (prev.get('view') === next) return prev
        const params = new URLSearchParams(prev)
        params.set('view', next)
        return params
      }, { replace: true })
    }
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [setSearchParams])

  const marks = useMemo(() => new Set(live.map((entry) => entryDate(entry))), [live])
  const courseMarks = useMemo(() => new Set(events.filter(event => event.extendedProps.schedule).map(event => event.start)), [events])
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

  function openSchedule(day: string) {
    const params = new URLSearchParams({ day })
    if (!timetable) params.set('view', 'primary')
    navigate(withSearch(timetable ? schedulePath(timetable.id) : '/schedule', params))
  }

  function openEntry(info: EventClickArg) {
    if (info.event.extendedProps.schedule) {
      openSchedule(info.event.extendedProps.date)
      return
    }
    const { at, date } = info.event.extendedProps as { at: number; date: string }
    navigate(`/notes/${at}?day=${date}`)
  }

  function openAlmanac(date: Date, tab: AlmanacTab) {
    setAlmanacDate(date)
    setAlmanacTab(tab)
  }

  // 「+N 项」不再弹自带浮层：截获点击和回车后按该日打开详情标签，浮层样式也随之删掉
  function hiddenDate(event: { target: EventTarget | null }) {
    const link = (event.target as HTMLElement).closest<HTMLElement>('.fc-daygrid-more-link')
    return link?.closest<HTMLElement>('.fc-daygrid-day')?.dataset.date
  }

  function openHidden(event: SyntheticEvent<HTMLDivElement>) {
    if ('key' in event && event.key !== 'Enter' && event.key !== ' ') return
    const date = hiddenDate(event)
    if (!date) return
    // 日历把回车也当成点击，这里先一步拦下
    event.preventDefault()
    event.stopPropagation()
    openAlmanac(parseISO(date), 'day')
  }

  const agenda = useMemo<DayAgendaItem[]>(() => {
    if (!almanacDate) return []
    const key = format(almanacDate, 'yyyy-MM-dd')
    return events.filter((event) => event.start === key).map((event) => event.extendedProps.schedule
      ? {
        id: event.id,
        kind: 'course',
        title: event.title,
        date: key,
        clock: event.extendedProps.clock,
        accent: event.borderColor,
        bg: event.backgroundColor,
      }
      : {
        id: event.id,
        kind: 'diary',
        title: event.title,
        date: key,
        at: event.extendedProps.at,
        paperStyle: paperColorStyle(event.extendedProps.paperColor),
      })
  }, [almanacDate, events])

  function openAgendaItem(item: DayAgendaItem) {
    setAlmanacDate(undefined)
    if (item.kind === 'course') openSchedule(item.date)
    else navigate(`/notes/${item.at}?day=${item.date}`)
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

              <SegmentedSlider variant="gray" className={styles.switch} role="tablist" aria-label="切换视图">
                <button type="button" role="tab" aria-selected={mode === 'year'} onClick={() => setMode('year')}>年</button>
                <button type="button" role="tab" aria-selected={mode === 'month'} onClick={() => setMode('month')}>月</button>
                <button type="button" role="tab" aria-selected={mode === 'list'} onClick={() => setMode('list')}>列表</button>
              </SegmentedSlider>
            </div>
          </div>

          {failed ? (
            <div className={styles.state}>
              <span>笔记没读出来，先确认后端已启动</span>
              <button type="button" className={styles.retry} onClick={() => void diaryQuery.refetch()}>重试</button>
            </div>
          ) : mode === 'year' ? (
            <div className={styles.yearWrap}>
              <YearView year={year} selectedDate={selectedDate} marks={marks} courseMarks={courseMarks} onPick={(date) => {
                goto(date)
                setMode('month')
              }} />
            </div>
          ) : (
            <div className={styles.calendar} ref={calendarRoot} onClickCapture={openHidden} onKeyDownCapture={openHidden}>
              {mode === 'month' && <div className={styles.legend} aria-label="日历图例">
                <span data-kind="course">
                  <i className={styles.legendBar} aria-hidden="true" />
                  课程
                </span>
                <span data-kind="diary">
                  <svg className={styles.legendPen} viewBox="0 0 12 12" aria-hidden="true">
                    <path d="M8.6 1.9a1.4 1.4 0 0 1 2 2L4.4 10.1 1.6 10.6l.5-2.8z" />
                  </svg>
                  笔记
                </span>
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
                views={{ dayGridMonth: { dayMaxEvents: 2, fixedWeekCount: false } }}
                listDaySideFormat={{ weekday: 'short' }}
                moreLinkText={(count) => `+${count} 项`}
                noEventsText={loading || schedulePending ? ' ' : '这个月还没有安排'}
                nowIndicator
                events={visibleEvents}
                dayCellContent={(arg) => {
                  const info = dayInfo(arg.date)
                  return (
                    <button type="button" className={styles.cellTop} aria-label={`${format(arg.date, 'yyyy-MM-dd')} 黄历`}
                      onClick={(event) => { event.stopPropagation(); openAlmanac(arg.date, 'almanac') }}
                      data-selected={format(arg.date, 'yyyy-MM-dd') === selectedDate || undefined}>
                      <span className={styles.dayNum}>{arg.date.getDate()}</span>
                      {arg.isToday && <span className={styles.todayTag}>今天</span>}
                      <span className={styles.lunar} data-tone={info.tone}>
                        {info.label ?? info.lunar}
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
                    {!event.extendedProps.schedule && (
                      <svg className={styles.diaryMark} viewBox="0 0 12 12" aria-hidden="true">
                        <path d="M8.6 1.9a1.4 1.4 0 0 1 2 2L4.4 10.1 1.6 10.6l.5-2.8z" />
                      </svg>
                    )}
                    {event.extendedProps.schedule && <span className={styles.eventTime}>{event.extendedProps.clock}</span>}
                    <span className={styles.eventName}>{event.title}</span>
                    {view.type.startsWith('list') && <span className={styles.eventKind}>{event.extendedProps.schedule ? '课程' : '笔记'}</span>}
                  </div>
                )}
                eventDidMount={({ el, event }) => {
                  const label = event.extendedProps.schedule ? `课程 ${event.extendedProps.clock} ${event.title}` : `笔记 ${event.title}`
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
                dateClick={(info) => openAlmanac(info.date, 'almanac')}
              />
            </div>
          )}
        </div>

        <div className="pb-10" />
        {almanacDate && (
          <Almanac
            date={almanacDate}
            tab={almanacTab}
            onTab={setAlmanacTab}
            agenda={agenda}
            onOpenItem={openAgendaItem}
            onClose={() => setAlmanacDate(undefined)}
          />
        )}
      </div>
    </main>
  )
}
