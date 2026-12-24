import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react'
import { dailyStatsQuery, useDailyStats } from '../../api/stats'
import { USE_MOCK } from '../../api/http'
import { DropdownSelect } from '../../components/DropdownSelect'
import { usePracticeStore } from '../../stores/practice'
import styles from './DashboardPage.module.css'

const TrendChart = lazy(() => import('./DashboardCharts').then((module) => ({ default: module.TrendChart })))
const statsDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short' })
const dayMs = 86400000
const levels = [styles.level0, styles.level1, styles.level2, styles.level3, styles.level4]

function dateAt(timestamp: number) {
  return new Date(timestamp).toISOString().slice(0, 10)
}

export const dashboardRecentStatsQuery = (userId: number, date = statsDate.format(new Date())) =>
  dailyStatsQuery(userId, { days: 366 }, date)

export function DashboardActivity({ userId, registeredAt }: { userId: number; registeredAt: string }) {
  const today = statsDate.format(new Date())
  const thisYear = Number(today.slice(0, 4))
  const firstYear = Number(statsDate.format(new Date(registeredAt)).slice(0, 4))
  const [year, setYear] = useState(thisYear)
  const yearItems = Array.from({ length: thisYear - firstYear + 1 }, (_, index) => {
    const value = thisYear - index
    return { value, label: `${value} 年` }
  })
  const [days, setDays] = useState(14)
  const [hovered, setHovered] = useState<{ date: string; x: number; y: number }>()
  const heatmapRef = useRef<HTMLDivElement>(null)
  const recent = useQuery({ ...dashboardRecentStatsQuery(userId, today), enabled: !USE_MOCK })
  const past = useDailyStats({ year }, today, year !== thisYear)
  const heatmap = year === thisYear ? recent : past
  const answers = usePracticeStore((state) => state.answers)
  const mockCounts = useMemo(() => {
    const counts = new Map<string, number>()
    if (USE_MOCK) {
      for (const { at } of Object.values(answers)) {
        const date = statsDate.format(at)
        counts.set(date, (counts.get(date) ?? 0) + 1)
      }
    }
    return counts
  }, [answers])
  const mockTrend = useMemo(() => Array.from({ length: 60 }, (_, index) => {
    const date = dateAt(Date.parse(today) - (59 - index) * dayMs)
    return { date, count: mockCounts.get(date) ?? 0 }
  }), [mockCounts, today])
  const trend = (USE_MOCK ? mockTrend : recent.data)?.slice(-days)
  const zoom = useCallback((steps: number) => {
    setDays((current) => Math.max(7, Math.min(60, current + steps * 5)))
  }, [])
  const start = Date.UTC(year, 0, 1)
  const totalDays = (Date.UTC(year + 1, 0, 1) - start) / dayMs
  const counts = new Map(heatmap.data?.map(({ date, count }) => [date, count]))
  const activeDate = hovered && hovered.date.startsWith(String(year)) ? hovered : undefined
  const cellLabel = (date: string, count: number) => date + ' · ' + (count ? count + ' 题' : '未打卡')

  return (
    <>
      <section className={`v3-card ${styles.panelCard}`} data-reveal="item">
        <header className={styles.panelHeader}><h2>刷题趋势</h2></header>
        {recent.isError ? (
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void recent.refetch()}>趋势加载失败，重试</button>
        ) : trend ? (
          <Suspense fallback={<p role="status" className={`${styles.state} ${styles.trendLoading}`}>正在加载图表…</p>}>
            <TrendChart data={trend} onZoom={zoom} />
          </Suspense>
        ) : <p role="status" className={`${styles.state} ${styles.trendLoading}`}>正在加载刷题趋势…</p>}
      </section>

      <section className={`v3-card ${styles.panelCard}`} data-reveal="item">
        <header className={styles.panelHeader}>
          <h2>打卡热力图</h2>
          <DropdownSelect label="选择年份" items={yearItems} value={year}
            onValueChange={(value) => { setYear(value); setHovered(undefined) }} />
        </header>
        {heatmap.isError ? (
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void heatmap.refetch()}>热力图加载失败，重试</button>
        ) : USE_MOCK || heatmap.data ? (
          <div ref={heatmapRef} className={styles.heatmap}>
            <div className={styles.heatGrid} role="group" aria-label={year + ' 年打卡热力图'} onMouseLeave={() => setHovered(undefined)}>
              {Array.from({ length: totalDays }, (_, index) => {
                const date = dateAt(start + index * dayMs)
                if (date > today) return <span key={date} className={styles.futureCell} aria-hidden="true" />
                const count = (USE_MOCK ? mockCounts : counts).get(date)
                if (count === undefined && !USE_MOCK) throw new Error('缺少每日打卡统计 ' + date)
                const value = count ?? 0
                const level = value === 0 ? 0 : value < 5 ? 1 : value < 15 ? 2 : value < 30 ? 3 : 4
                const updateTip = (cell: HTMLSpanElement) => {
                  const box = heatmapRef.current?.getBoundingClientRect()
                  if (!box) return
                  const rect = cell.getBoundingClientRect()
                  const x = Math.min(Math.max(66, rect.left + rect.width / 2 - box.left), box.width - 66)
                  setHovered({ date, x, y: rect.top - box.top })
                }
                return <span key={date} role="img" aria-label={cellLabel(date, value)}
                  className={`${styles.heatCell} ${levels[level]}`}
                  onMouseEnter={(event) => updateTip(event.currentTarget)}
                  onClick={(event) => updateTip(event.currentTarget)} />
              })}
            </div>
            {activeDate && (
              <span className={styles.heatTooltip} role="tooltip"
                style={{ left: activeDate.x, top: activeDate.y }}>
                {cellLabel(activeDate.date, (USE_MOCK ? mockCounts : counts).get(activeDate.date) ?? 0)}
              </span>
            )}
            <div className={styles.heatFooter}>
              <div className={styles.heatLegend} aria-label="打卡数量从少到多">
                少 {levels.map((level) => <span key={level} className={level} />)} 多
              </div>
            </div>
          </div>
        ) : <p role="status" className={styles.state}>正在加载打卡记录…</p>}
      </section>
    </>
  )
}
