import { addDays, format, isSameDay, isSameMonth, startOfMonth, startOfWeek } from 'date-fns'
import { dayInfo } from './lunarDay'
import styles from './CalendarPage.module.css'

const WEEK = ['一', '二', '三', '四', '五', '六', '日']

interface Props {
  year: number
  /** 有手账的日期（yyyy-MM-dd） */
  marks: Set<string>
  onPick: (date: Date) => void
}

export function YearView({ year, marks, onPick }: Props) {
  const today = new Date()

  return (
    <div className={styles.yearGrid}>
      {Array.from({ length: 12 }, (_, index) => {
        const first = startOfMonth(new Date(year, index, 1))
        const start = startOfWeek(first, { weekStartsOn: 1 })
        const weeks = Math.ceil((first.getDay() === 0 ? 6 : first.getDay() - 1 + new Date(year, index + 1, 0).getDate()) / 7)
        const cells = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i))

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
                return (
                  <button
                    key={iso}
                    type="button"
                    className={styles.miniCell}
                    data-outside={outside || undefined}
                    data-today={isToday || undefined}
                    data-mark={marks.has(iso) || undefined}
                    onClick={() => onPick(date)}
                    aria-label={`${format(date, 'yyyy 年 M 月 d 日')}${info.label ? ` ${info.label}` : ''}`}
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
