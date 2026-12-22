import { format } from 'date-fns'
import styles from './DiaryPage.module.css'

const weekdays = ['一', '二', '三', '四', '五', '六', '日']

interface DiaryCalendarProps {
  month: Date
  today: string
  selectedDay: string | null
  daysWithEntries: ReadonlySet<string>
  onShift: (offset: number) => void
  onJumpMonth: (year: number, monthIndex: number) => void
  onToday: () => void
  onSelect: (date: string) => void
}

export function DiaryCalendar({ month, today, selectedDay, daysWithEntries, onShift, onJumpMonth, onToday, onSelect }: DiaryCalendarProps) {
  const start = new Date(month.getFullYear(), month.getMonth(), 1)
  const startOffset = (start.getDay() + 6) % 7
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const monthKey = format(month, 'yyyy-MM')

  return (
    <section className={`v3-card ${styles.calendar}`} aria-label="笔记日历">
      <div className={styles.calendarHead}>
        <input
          type="month"
          className={'bs-text-input ' + (styles.monthInput)}
          value={monthKey}
          aria-label="选择年月"
          onChange={(e) => {
            const v = e.target.value
            if (!/^\d{4}-\d{2}$/.test(v)) return
            const [y, m] = v.split('-').map(Number)
            onJumpMonth(y, m - 1)
          }}
        />
        <div className={styles.calendarControls}>
          <button type="button" className={styles.todayPill} onClick={onToday}>今天</button>
          <button type="button" aria-label="上个月" onClick={() => onShift(-1)}>‹</button>
          <button type="button" aria-label="下个月" onClick={() => onShift(1)}>›</button>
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
              aria-label={hasEntry ? `${key}，有笔记` : key}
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
