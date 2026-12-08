import { download, weekdays, type Table } from './schedule'

/** 与导入表头保持一致：导出文件能直接被「导入课表」读回 */
export const scheduleColumns = ['课程名称', '教师', '地点', '星期', '开始节次', '结束节次', '周次']

/** 把周次压回导入支持的写法：1-16、1-15单、2-16双、3,6,9,12 */
export function formatWeeks(weeks: number[]): string {
  const sorted = [...new Set(weeks)].sort((a, b) => a - b)
  const parts: string[] = []
  let i = 0
  while (i < sorted.length) {
    let step = 0
    let j = i
    while (j + 1 < sorted.length) {
      const gap = sorted[j + 1] - sorted[j]
      if (gap !== 1 && gap !== 2) break
      if (step !== 0 && gap !== step) break
      step = gap
      j += 1
    }
    if (step === 1) parts.push(`${sorted[i]}-${sorted[j]}`)
    else if (step === 2) parts.push(`${sorted[i]}-${sorted[j]}${sorted[i] % 2 ? '单' : '双'}`)
    else parts.push(String(sorted[i]))
    i = step === 0 ? i + 1 : j + 1
  }
  return parts.join(',')
}

export function scheduleRows(table: Table): string[][] {
  return [
    scheduleColumns,
    ...table.courses.flatMap(course => course.meetings.map(meeting => [
      course.name,
      course.teacher,
      meeting.room,
      weekdays[meeting.day - 1],
      String(meeting.start),
      String(meeting.end),
      formatWeeks(meeting.weeks),
    ])),
  ]
}

const cell = (value: string) => value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim()
const fileName = (name: string) => name.replace(/[\\/:*?"<>|]/g, '_').trim() || '课程表'
const sheetName = (name: string) => name.replace(/[\\/:*?[\]]/g, '_').slice(0, 31) || '课程表'

export function scheduleMarkdown(table: Table): string {
  const rows = scheduleRows(table)
  return [
    `# ${table.name}`,
    '',
    `${table.courses.length} 门课 · ${table.weeks} 周`,
    '',
    `| ${scheduleColumns.join(' | ')} |`,
    `| ${scheduleColumns.map(() => '---').join(' | ')} |`,
    ...rows.slice(1).map(row => `| ${row.map(cell).join(' | ')} |`),
    '',
  ].join('\n')
}

export async function exportSchedule(table: Table, format: 'xlsx' | 'md'): Promise<void> {
  if (format === 'md') {
    download(`${fileName(table.name)}.md`, scheduleMarkdown(table), 'text/markdown;charset=utf-8')
    return
  }
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const rows = scheduleRows(table).map(row => row.map(value => ({ value, type: String })))
  const file = writeXlsxFile(rows, {
    sheet: sheetName(table.name),
    columns: [{ width: 18 }, { width: 10 }, { width: 20 }, { width: 8 }, { width: 10 }, { width: 10 }, { width: 16 }],
  })
  await file.toFile(`${fileName(table.name)}.xlsx`)
}
