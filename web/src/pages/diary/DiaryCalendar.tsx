import { format } from 'date-fns'
import styles from './DiaryPage.module.css'

const weekdays = ['一', '二', '三', '四', '五', '六', '日']

interface DiaryCalendarProps {
  month: Date
  today: string
  selectedDay: string | null
  daysWithEntries: ReadonlySet<string>
  onShift: (offset: number) => void
  onSelect: (date: string) => void
  onToday: () => void
}

export function DiaryCalendar({ month, today, selectedDay, daysWithEntries, onShift, onSelect, onToday }: DiaryCalendarProps) {
  const start = new Date(month.getFullYear(), month.getMonth(), 1)
  const startOffset = (start.getDay() + 6) % 7
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const monthKey = format(month, 'yyyy-MM')

  return (
    <section className={styles.calendar} aria-label="手账日历">
      <div className={styles.calendarHead}>
        <h2>{format(month, 'yyyy 年 M 月')}</h2>
        <div className={styles.calendarControls}>
          <button type="button" aria-label="上个月" onClick={() => onShift(-1)}>‹</button>
          <button type="button" aria-label="下个月" onClick={() => onShift(1)}>›</button>
          <button type="button" className={styles.todayButton} onClick={onToday}>今天</button>
        </div>
      </div>
      <div className={styles.weekdays} aria-hidden="true">
        {weekdays.map((day) => <span key={day}>{day}</span>)}
      </div>
      <div className={styles.calendarGrid}>
        {Array.from({ length: startOffset }, (_, index) => <span key={`empty-${index}`} />)}
        {Array.from({ length: days }, (_, index) => {
          const day = index + 1
          const key = `${monthKey}-${String(day).padStart(2, '0')}`
          const hasEntry = daysWithEntries.has(key)
          return (
            <button
              key={key}
              type="button"
              className={styles.day}
              aria-label={hasEntry ? `${key}，有手账` : key}
              aria-current={key === today ? 'date' : undefined}
              aria-pressed={selectedDay === key}
              onClick={() => onSelect(key)}
            >
              {day}
              {hasEntry && <i aria-hidden="true" />}
            </button>
          )
        })}
      </div>
    </section>
  )
}
