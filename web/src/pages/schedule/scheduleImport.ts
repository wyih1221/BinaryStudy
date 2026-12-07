import { marked, type Tokens } from 'marked'
import { newTable, scheduleSchema, type Course, type ScheduleDocument, type Table } from './schedule'

const columns = ['课程名称', '教师', '地点', '星期', '开始节次', '结束节次', '周次']
const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const colors = ['#6657de', '#227c76', '#a75026', '#2573aa']

function parseWeeks(value: string, limit: number) {
  const weeks = new Set<number>()
  for (const part of value.split(/[,，、]/)) {
    const interval = /^(\d+)(?:\s*[-–]\s*(\d+))?\s*(单|双)?$/.exec(part.trim())
    if (!interval) return []
    const first = Number(interval[1])
    const last = Number(interval[2] ?? interval[1])
    if (first < 1 || last > limit || last < first) return []
    for (let week = first; week <= last; week++) {
      if (!interval[3] || week % 2 === (interval[3] === '单' ? 1 : 0)) weeks.add(week)
    }
  }
  return [...weeks].sort((a, b) => a - b)
}

function fromRows(rows: string[][], name: string, basis?: Table): ScheduleDocument {
  const [header, ...body] = rows
  if (!header || columns.some(column => header.filter(value => value === column).length !== 1)) {
    throw new Error('表头需要包含：' + columns.join('、'))
  }
  const indices = columns.map(column => header.indexOf(column))
  const table = { ...(basis ?? newTable()), id: crypto.randomUUID(), name: name.slice(0, 60), courses: [], daysOff: [] }
  const courses = new Map<string, Course>()
  body.forEach((row, index) => {
    if (!row.some(Boolean)) return
    const [name, teacher, room, weekday, from, to, selected] = indices.map(i => row[i] ?? '')
    const day = weekdays.indexOf(weekday) + 1
    const start = Number(from)
    const end = Number(to)
    const weeks = parseWeeks(selected, table.weeks)
    if (!name || !day || !Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > table.periods.length || !weeks.length) {
      throw new Error(`第 ${index + 2} 行的课程名称、星期、节次或周次无效`)
    }
    const key = JSON.stringify([name, teacher])
    const course = courses.get(key) ?? { id: crypto.randomUUID(), name, teacher, color: colors[courses.size % colors.length], meetings: [] }
    const meeting = { day, start, end, weeks, room }
    if (!course.meetings.some(item => JSON.stringify(item) === JSON.stringify(meeting))) course.meetings.push(meeting)
    courses.set(key, course)
  })
  if (!courses.size) throw new Error('表格中没有可导入的课程')
  const result = scheduleSchema.safeParse({ active: table.id, tables: [{ ...table, courses: [...courses.values()] }] })
  if (!result.success) throw new Error('课程数量、名称长度或上课安排超出课表限制')
  return result.data
}

export async function readScheduleImport(file: File, basis?: Table): Promise<ScheduleDocument> {
  const ext = file.name.split('.').at(-1)?.toLowerCase()
  if (ext === 'json') {
    const result = scheduleSchema.safeParse(JSON.parse(await file.text()))
    if (!result.success) throw new Error('文件格式无效，请使用 BinaryStudy 导出的课表备份')
    return result.data
  }

  let rows: string[][]
  if (ext === 'xlsx') {
    const { readSheet } = await import('read-excel-file/browser')
    const sheet = await readSheet(file).catch(() => { throw new Error('无法读取 Excel，请使用有效的 .xlsx 文件') })
    rows = sheet.map(row => row.map(cell => cell == null ? '' : String(cell).trim()))
  } else if (ext === 'md') {
    const token = marked.lexer(await file.text()).find((token): token is Tokens.Table => token.type === 'table')
    if (!token) throw new Error('Markdown 文件中没有课程表格')
    rows = [token.header, ...token.rows].map(row => row.map(cell => cell.text.trim()))
  } else {
    throw new Error('请选择 .xlsx、.md 或 .json 文件')
  }
  return fromRows(rows, file.name.replace(/\.[^.]+$/, '') || '导入课表', basis)
}
