import { useEffect, useRef } from 'react'
import { BarChart, PieChart, type BarSeriesOption, type PieSeriesOption } from 'echarts/charts'
import { GridComponent, TooltipComponent, type GridComponentOption, type TooltipComponentOption } from 'echarts/components'
import { graphic, init, use, type ComposeOption, type EChartsType } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import type { BoardEntry } from '../../data/types'
import { useTheme } from '../../lib/theme'
import styles from './DashboardPage.module.css'

use([BarChart, PieChart, GridComponent, TooltipComponent, SVGRenderer])

const subjectColors = ['#9e91ff', '#5fa6ff', '#4ae0c6', '#f2ab76']
const orbitColors = ['#c88e28', '#8b71e9', '#249e87', '#538be0', '#af65cb']

type ChartOptions = ComposeOption<BarSeriesOption | PieSeriesOption | GridComponentOption | TooltipComponentOption>
type Palette = { ink: string; muted: string; line: string; paper: string }

interface MasteryEntry {
  subject: string
  rate: number | null
  done: number
  total: number
}

function useChart<T>(data: T, buildOptions: (data: T, colors: Palette) => ChartOptions) {
  const container = useRef<HTMLDivElement>(null)
  const instance = useRef<EChartsType | null>(null)
  const appearance = useTheme((state) => state.dark ? 'dark' : state.mode === 'glass' ? 'glass' : 'light')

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
    const chart = instance.current
    if (!element || !chart) return
    const palette = getComputedStyle(element)
    const colors = {
      ink: palette.getPropertyValue('--ink').trim(),
      muted: palette.getPropertyValue('--ink-soft').trim(),
      line: palette.getPropertyValue('--line').trim(),
      paper: palette.getPropertyValue('--card').trim(),
    }
    const options = buildOptions(data, colors)
    chart.setOption({
      ...options,
      animation: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      animationDuration: 360,
      tooltip: {
        confine: true,
        renderMode: 'richText',
        backgroundColor: colors.paper,
        borderColor: colors.line,
        textStyle: { color: colors.ink },
        ...options.tooltip,
      },
    }, { notMerge: true })
  }, [data, buildOptions, appearance])

  return container
}

function rateLabel(rate: number | null) {
  return rate === null ? '未作答' : `${rate}%`
}

function masteryOptions(rows: MasteryEntry[], colors: Palette): ChartOptions {
  return {
    grid: { left: 40, right: 10, top: 18, bottom: 38 },
    xAxis: {
      type: 'category',
      data: rows.map(({ subject }) => subject === '计算机组成原理' ? '计算机\n组成原理' : subject),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: colors.line } },
      axisLabel: { color: colors.ink, fontSize: 11, interval: 0 },
    },
    yAxis: {
      type: 'value', min: 0, max: 100, interval: 25,
      axisLabel: { color: colors.muted, fontSize: 10, formatter: '{value}%' },
      splitLine: { lineStyle: { color: colors.line, type: 'dashed' } },
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params) => {
        const point = Array.isArray(params) ? params[0] : params
        const row = point && rows[point.dataIndex]
        return row ? `${row.subject}：${rateLabel(row.rate)} · 已做 ${row.done}/${row.total}` : ''
      },
    },
    series: [{
      type: 'bar',
      barMaxWidth: 38,
      label: { show: true, position: 'top', color: colors.ink, fontSize: 11, formatter: ({ dataIndex }) => rateLabel(rows[dataIndex].rate) },
      data: rows.map(({ rate }, index) => ({
        value: rate ?? 0,
        itemStyle: {
          borderRadius: [8, 8, 0, 0],
          color: new graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: subjectColors[index % subjectColors.length] },
            { offset: 1, color: '#343d8e' },
          ]),
        },
      })),
    }],
  }
}

function orbitOptions(rows: BoardEntry[], colors: Palette): ChartOptions {
  const fullCircle = Math.max(50, Math.ceil(Math.max(...rows.map(({ value }) => value)) / 50) * 50)

  return {
    tooltip: { trigger: 'item', formatter: '{b}：{c} 天' },
    series: rows.map(({ name, value, me }, index) => {
      const radius = 94 - index * 15
      return {
        type: 'pie',
        radius: [`${radius - 10}%`, `${radius}%`],
        label: { show: false },
        emphasis: { scale: false },
        data: [
          { name: me ? `${name}（我）` : name, value, itemStyle: { color: orbitColors[index], borderRadius: 5 } },
          { name: '剩余刻度', value: fullCircle - value, itemStyle: { color: colors.line }, tooltip: { show: false }, emphasis: { disabled: true } },
        ],
      }
    }),
  }
}

export function MasteryChart({ data }: { data: MasteryEntry[] }) {
  const chart = useChart(data, masteryOptions)
  return <div ref={chart} className={styles.chartCanvas} role="img" aria-label={data.map((item) => `${item.subject}：${rateLabel(item.rate)}，已做 ${item.done}/${item.total}`).join('；')} />
}

export function StreakChart({ data }: { data: BoardEntry[] }) {
  const chart = useChart(data, orbitOptions)
  return (
    <div className={styles.orbitLayout}>
      <ol className={styles.orbitLegend} aria-label="打卡名次和天数">
        {data.map(({ name, value, me }, index) => (
          <li key={name}>
            <span className={styles.orbitRank} style={{ color: orbitColors[index] }} aria-label={`第 ${index + 1} 名`}>{index + 1}</span>
            <span>{me ? `${name}（我）` : name}</span>
            <strong>{value} 天</strong>
          </li>
        ))}
      </ol>
      <div ref={chart} className={styles.chartCanvas} aria-hidden="true" />
    </div>
  )
}
