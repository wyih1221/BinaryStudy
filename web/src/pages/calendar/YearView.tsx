import { addDays, format, isSameDay, isSameMonth, startOfMonth, startOfWeek } from 'date-fns'
import { dayInfo } from './lunarDay'
import styles from './CalendarPage.module.css'

const WEEK = ['一', '二', '三', '四', '五', '六', '日']

interface Props {
  year: number
  selectedDate: string
  /** 有笔记的日期（yyyy-MM-dd） */
  marks: Set<string>
  courseMarks: ReadonlySet<string>
  onPick: (date: Date) => void
}

export function YearView({ year, selectedDate, marks, courseMarks, onPick }: Props) {
  const today = new Date()

  return (
    <div className={styles.yearGrid}>
      {Array.from({ length: 12 }, (_, index) => {
        const first = startOfMonth(new Date(year, index, 1))
        const start = startOfWeek(first, { weekStartsOn: 1 })
        // 先铺满 6 行，再把「整行都属于下个月」的尾巴裁掉
        const all = Array.from({ length: 42 }, (_, i) => addDays(start, i))
        let size = all.length
        while (size > 7 && all.slice(size - 7, size).every((date) => !isSameMonth(date, first))) size -= 7
        const cells = all.slice(0, size)

        return (
          <section key={index} className={styles.mini}>
            <h3 className={styles.miniHead}>{index + 1} 月</h3>
            <div className={styles.miniWeek}>
              {WEEK.map((w) => <span key={w}>{w}</span>)}
            </div>
            <div className={styles.miniGrid}>
              {cells.map((date) => {
                const iso = format(date, 'yyyy-MM-dd')
                const info = dayInfo(date)
                const outside = !isSameMonth(date, first)
                const isToday = isSameDay(date, today)
                const hasCourse = !outside && courseMarks.has(iso)
                const hasEntry = !outside && marks.has(iso)
                return (
                  <button
                    key={iso}
                    type="button"
                    className={styles.miniCell}
                    data-outside={outside || undefined}
                    data-today={isToday || undefined}
                    data-selected={!outside && iso === selectedDate || undefined}
                    data-mark={hasEntry || undefined}
                    data-course={hasCourse || undefined}
                    onClick={() => onPick(date)}
                    aria-label={`${format(date, 'yyyy 年 M 月 d 日')}${info.label ? ` ${info.label}` : ''}${hasCourse ? ' 有课程' : ''}${hasEntry ? ' 有笔记' : ''}`}
                  >
                    <span className={styles.miniNum}>{date.getDate()}</span>
                    <span className={styles.miniLunar} data-tone={info.tone}>{info.label ?? info.lunar}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
