import { addDays, differenceInCalendarDays, format, parseISO, startOfWeek } from 'date-fns'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { request } from '../../api/http'
import { useAuth } from '../../stores/auth'

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => {
  const d = parseISO(s)
  return Number.isFinite(+d) && d.getFullYear() >= 1900 && d.getFullYear() <= 2199
})
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const meetingSchema = z.object({ day: z.number().int().min(1).max(7), start: z.number().int().min(1), end: z.number().int(), weeks: z.array(z.number().int()).min(1), room: z.string().max(120) })
const courseSchema = z.object({ id, name: z.string().trim().min(1).max(100), teacher: z.string().max(100), color: z.string().regex(/^#[0-9a-fA-F]{6}$/), meetings: z.array(meetingSchema).min(1).max(30) })
const tableSchema = z.object({
  id, name: z.string().trim().min(1).max(60), startDate: date, weeks: z.number().int().min(1).max(40),
  periods: z.array(z.object({ start: time, end: time })).min(1).max(20),
  courses: z.array(courseSchema).max(200), daysOff: z.array(date).max(370),
}).refine(t => new Set(t.courses.map(c => c.id)).size === t.courses.length &&
  t.periods.every((p,i) => p.start < p.end && (i === 0 || t.periods[i-1].end <= p.start)) &&
  t.courses.every(c => c.meetings.every(m => m.start <= m.end && m.end <= t.periods.length &&
    new Set(m.weeks).size === m.weeks.length && m.weeks.every(w => w >= 1 && w <= t.weeks))))
export const scheduleSchema = z.object({ active: z.string(), primary: z.union([id, z.literal('')]).optional(), tables: z.array(tableSchema).max(20) }).refine(d =>
  new Set(d.tables.map(t => t.id)).size === d.tables.length &&
  (!d.primary || d.tables.some(t => t.id === d.primary)) &&
  (d.tables.length ? d.tables.some(t => t.id === d.active) : d.active === ''))
export type ScheduleDocument = z.infer<typeof scheduleSchema>
export type Table = z.infer<typeof tableSchema>
export type Meeting = z.infer<typeof meetingSchema>
export type Course = z.infer<typeof courseSchema>
export type Schedule = { revision: number; document: ScheduleDocument }

export const scheduleApi = {
  load: () => request<Schedule>('GET', '/api/schedule'),
  save: (value: Schedule) => request<Schedule>('PUT', '/api/schedule', value),
}

export const scheduleQuery = (owner: number | undefined) => ({
  queryKey: ['schedule', owner],
  queryFn: scheduleApi.load,
  enabled: owner !== undefined,
})

export const dateKey = (date: Date) => format(date, 'yyyy-MM-dd')
/** 课程色板：前四个是原有配色，导入按出现顺序循环取用，手动编辑可从中挑或自定义 */
export const courseColors = [
  '#6657de', '#227c76', '#a75026', '#2573aa',
  '#e0457b', '#e8661f', '#b88600', '#6b8f00',
  '#2f8f4e', '#0d8f9e', '#b5339c', '#e23c3c',
]
export const courseBackground = (color: Course['color']) => `color-mix(in srgb, ${color} 14%, var(--paper))`
export const weekdays = ['周一','周二','周三','周四','周五','周六','周日']
const defaultPeriodStarts = ['08:00','08:55','10:00','10:55','14:00','14:55','16:00','16:55','19:00','19:55','20:50','21:45']
export const weeksOf = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
export function newTable(): Table {
  return { id: crypto.randomUUID(), name: '我的课表', startDate: dateKey(new Date()), weeks: 18, daysOff: [], courses: [],
    periods: defaultPeriodStarts.map(start => {
      const [h,m] = start.split(':').map(Number)
      const end = h * 60 + m + 45
      return { start, end: String(Math.floor(end / 60)).padStart(2,'0') + ':' + String(end % 60).padStart(2,'0') }
    }),
  }
}
export function weekStart(table: Table, week: number) {
  return addDays(startOfWeek(parseISO(table.startDate), { weekStartsOn: 1 }), (week - 1) * 7)
}
export function weekAt(table: Table, day: Date) {
  return Math.floor(differenceInCalendarDays(day, weekStart(table, 1)) / 7) + 1
}
export function useActiveSchedule(primary = false) {
  const owner = useAuth(state => state.user?.id)
  return useQuery({ ...scheduleQuery(owner),
    select: ({ document }) => primary && document.primary === undefined ? document.tables[0] :
      document.tables.find(table => table.id === (primary ? document.primary : document.active)) })
}
export function slots(table: Table, week: number) {
  const first = weekStart(table, week)
  return table.courses.flatMap(course => course.meetings.flatMap((meeting, index) => {
    const day = dateKey(addDays(first, meeting.day - 1))
    return meeting.weeks.includes(week) && day >= table.startDate && !table.daysOff.includes(day) ?
      [{ course, meeting, day, index, start: table.periods[meeting.start - 1].start, end: table.periods[meeting.end - 1].end }] : []
  })).sort((a,b) => a.meeting.day - b.meeting.day || a.meeting.start - b.meeting.start)
}

export function placeDay(items: ReturnType<typeof slots>) {
  const groups: Array<Array<{ item: typeof items[number]; lane: number }>> = []
  let ends: number[] = []
  for (const item of items) {
    if (!ends.length || ends.every(end => end < item.meeting.start)) {
      groups.push([])
      ends = []
    }
    const free = ends.findIndex(end => end < item.meeting.start)
    const lane = free === -1 ? ends.length : free
    ends[lane] = item.meeting.end
    groups[groups.length - 1].push({ item, lane })
  }
  return groups.flatMap(group => {
    const lanes = Math.max(...group.map(({ lane }) => lane)) + 1
    return group.map(entry => ({ ...entry, lanes }))
  })
}
export function conflicts(table: Table, course: Course) {
  const updated = { ...table, courses: [...table.courses.filter(c => c.id !== course.id), course] }
  return [...new Set(weeksOf(table.weeks).flatMap(week => {
    const items = slots(updated, week)
    return items.flatMap((a,i) => items.slice(i + 1).filter(b => (a.course.id === course.id || b.course.id === course.id)
      && a.day === b.day && a.meeting.start <= b.meeting.end && b.meeting.start <= a.meeting.end)
      .map(b => a.course.id === course.id ? b.course.name : a.course.name))
  }))]
}
export function download(name: string, content: string, type: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
export function exportCalendar(table: Table) {
  const escape = (value: string) => value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([;,])/g, '\\$1')
  const utc = (value: Date) => value.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'')
  const at = (day: string, clock: string) => utc(new Date(day + 'T' + clock + ':00'))
  const stamp = utc(new Date())
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//BinaryStudy//课程表//ZH','CALSCALE:GREGORIAN']
  for (const week of weeksOf(table.weeks)) for (const item of slots(table, week)) {
    lines.push('BEGIN:VEVENT', 'UID:' + table.id + '-' + item.course.id + '-' + item.index + '-' + item.day + '@binarystudy',
      'DTSTAMP:' + stamp, 'DTSTART:' + at(item.day,item.start), 'DTEND:' + at(item.day,item.end), 'SUMMARY:' + escape(item.course.name),
      'LOCATION:' + escape(item.meeting.room), 'DESCRIPTION:' + escape(item.course.teacher), 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  const encoder = new TextEncoder()
  download(table.name + '.ics', lines.map(line => {
    let result = '', bytes = 0
    for (const char of line) {
      const n = encoder.encode(char).length
      if (bytes + n > 75) { result += '\r\n '; bytes = 1 }
      result += char
      bytes += n
    }
    return result
  }).join('\r\n') + '\r\n', 'text/calendar;charset=utf-8')
}
