import { useEffect, useRef } from 'react'
import { LineChart, PieChart, type LineSeriesOption, type PieSeriesOption } from 'echarts/charts'
import { GridComponent, TooltipComponent, type GridComponentOption, type TooltipComponentOption } from 'echarts/components'
import { graphic, init, use, type ComposeOption, type EChartsType } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import type { DailyStats } from '../../api/stats'
import type { BoardEntry } from '../../data/types'
import { useTheme } from '../../lib/theme'
import styles from './DashboardPage.module.css'

use([LineChart, PieChart, GridComponent, TooltipComponent, SVGRenderer])

const orbitColors = ['#c88e28', '#8b71e9', '#249e87', '#538be0', '#af65cb']

type ChartOptions = ComposeOption<LineSeriesOption | PieSeriesOption | GridComponentOption | TooltipComponentOption>
type Palette = { ink: string; muted: string; line: string; paper: string; accent: string }

type ChartBoardEntry = BoardEntry & { id: number; rank: number }
type BoardChartData = { rows: ChartBoardEntry[]; unit: '天' | '题' }

function useChart<T>(
  data: T,
  buildOptions: (data: T, colors: Palette) => ChartOptions,
  animate = true,
) {
  const container = useRef<HTMLDivElement>(null)
  const instance = useRef<EChartsType | null>(null)
  const colorsRef = useRef<Palette | null>(null)
  const dark = useTheme((state) => state.dark)

  useEffect(() => {
    const element = container.current
    if (!element) return
    const chart = init(element, undefined, { renderer: 'svg' })
    instance.current = chart
    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(element)
    return () => {
      observer.disconnect()
      chart.dispose()
      instance.current = null
    }
  }, [])

  useEffect(() => {
    const element = container.current
    if (!element) return
    const palette = getComputedStyle(element)
    colorsRef.current = {
      ink: palette.getPropertyValue('--ink').trim(),
      muted: palette.getPropertyValue('--ink-soft').trim(),
      line: palette.getPropertyValue('--line').trim(),
      paper: palette.getPropertyValue('--card').trim(),
      accent: palette.getPropertyValue('--grape').trim(),
    }
  }, [dark])

  useEffect(() => {
    const chart = instance.current
    const colors = colorsRef.current
    if (!chart || !colors) return
    const options = buildOptions(data, colors)
    const allowMotion = animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    chart.setOption({
      ...options,
      animation: allowMotion,
      animationDuration: allowMotion ? 360 : 0,
      tooltip: {
        confine: true,
        renderMode: 'richText',
        backgroundColor: colors.paper,
        borderColor: colors.line,
        textStyle: { color: colors.ink, fontSize: 12 },
        ...options.tooltip,
      },
    }, { notMerge: true })
  }, [data, buildOptions, dark, animate])

  return container
}

function trendOptions(rows: DailyStats[], colors: Palette): ChartOptions {
  return {
    grid: { left: 32, right: 14, top: 12, bottom: 24 },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: rows.map(({ date }) => date),
      axisLabel: { color: colors.muted, fontSize: 12, hideOverlap: true, formatter: (date) => date.slice(5) },
      axisTick: { show: false },
      axisLine: { lineStyle: { color: colors.line } },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      splitNumber: 3,
      axisLabel: { color: colors.muted, fontSize: 12, hideOverlap: true },
      splitLine: { lineStyle: { color: colors.line, type: 'dashed' } },
    },
    tooltip: {
      trigger: 'axis',
      formatter: (params) => {
        const point = Array.isArray(params) ? params[0] : params
        const row = point && rows[point.dataIndex]
        return row ? row.date + ' · ' + row.count + ' 题' : ''
      },
    },
    series: [{
      type: 'line',
      smooth: true,
      showSymbol: rows.length <= 28,
      symbol: 'circle',
      symbolSize: 6,
      lineStyle: { width: 2.8, color: colors.accent },
      data: rows.map(({ count }, index) => index === rows.length - 1
        ? { value: count, symbolSize: 10, itemStyle: { color: colors.paper, borderColor: colors.accent, borderWidth: 3 } }
        : count),
      itemStyle: { color: colors.accent },
      areaStyle: {
        color: new graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: '#6366f1' },
          { offset: 1, color: colors.paper },
        ]),
        opacity: 0.28,
      },
    }],
  }
}

function orbitOptions({ rows, unit }: BoardChartData, colors: Palette): ChartOptions {
  const fullCircle = Math.max(50, Math.ceil(Math.max(...rows.map(({ value }) => value)) / 50) * 50)

  return {
    tooltip: { trigger: 'item', formatter: `{b}：{c} ${unit}` },
    series: rows.map(({ name, value }, index) => {
      const radius = 94 - index * 15
      return {
        type: 'pie',
        radius: [`${radius - 10}%`, `${radius}%`],
        label: { show: false },
        emphasis: { scale: false },
        data: [
          { name, value, itemStyle: { color: orbitColors[index], borderRadius: 5 } },
          { name: '剩余刻度', value: fullCircle - value, itemStyle: { color: colors.line }, tooltip: { show: false }, emphasis: { disabled: true } },
        ],
      }
    }),
  }
}

export function TrendChart({ data, onZoom }: { data: DailyStats[]; onZoom: (steps: number) => void }) {
  const chart = useChart(data, trendOptions, false)
  useEffect(() => {
    const element = chart.current
    if (!element) return
    let pending = 0
    let raf = 0
    function zoom(event: WheelEvent) {
      if (event.deltaY === 0) return
      event.preventDefault()
      pending += Math.sign(event.deltaY)
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0
          if (pending !== 0) {
            onZoom(Math.sign(pending))
            pending = 0
          }
        })
      }
    }
    element.addEventListener('wheel', zoom, { passive: false })
    return () => {
      element.removeEventListener('wheel', zoom)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [chart, onZoom])
  return <div ref={chart} className={styles.trendCanvas} role="img" tabIndex={0}
    aria-label={'刷题趋势 · 最近 ' + data.length + ' 天（滚轮或上下方向键调整）'}
    onKeyDown={(event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      onZoom(event.key === 'ArrowUp' ? -1 : 1)
    }} />
}

export function LeaderboardChart({ rows, unit }: BoardChartData) {
  const chart = useChart({ rows, unit }, orbitOptions)
  return (
    <div className={styles.orbitLayout}>
      <ol className={styles.orbitLegend} aria-label="排行榜名次">
        {rows.map(({ id, rank, name, value, me }, index) => (
          <li key={id}>
            <span className={styles.orbitRank} style={{ color: orbitColors[index] }} aria-label={`第 ${rank} 名`}>{rank}</span>
            <span className={`${styles.orbitName}${me ? ' ' + styles.isMe : ''}`} title={name}>{name}</span>
            <strong>{value}{unit}</strong>
          </li>
        ))}
      </ol>
      <div ref={chart} className={styles.chartCanvas} aria-hidden="true" />
    </div>
  )
}
