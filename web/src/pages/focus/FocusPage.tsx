import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Pagination } from '../../components/Pagination'
import {
  focusApi,
  focusPageSize,
  focusSessionsQuery,
  initialFocusFilters,
  type FocusListFilters,
  type FocusRange,
  type FocusSession,
} from '../../api/focus'
import { mmss } from '../../lib/time'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import styles from './FocusPage.module.css'

type TimerMode = 'focus' | 'shortBreak' | 'longBreak'

const PRESETS = [
  { mins: 15, label: '快速冲刺' },
  { mins: 25, label: '经典番茄' },
  { mins: 45, label: '深度专注' },
]

const BREAK_MINUTES: Record<Exclude<TimerMode, 'focus'>, number> = {
  shortBreak: 5,
  longBreak: 15,
}

const RANGE_OPTIONS: Array<{ value: FocusRange; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'today', label: '今日' },
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
]

const RING_SIZE = 196
const RING_RADIUS = 86
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

function formatDuration(seconds: number) {
  if (seconds <= 0) return '0 分钟'
  if (seconds < 60) return `${seconds} 秒`
  const totalMins = Math.floor(seconds / 60)
  const remSecs = seconds % 60
  if (totalMins >= 60) {
    const hours = Math.floor(totalMins / 60)
    const mins = totalMins % 60
    return mins > 0 ? `${hours} 小时 ${mins} 分` : `${hours} 小时`
  }
  return remSecs > 0 ? `${totalMins} 分 ${remSecs} 秒` : `${totalMins} 分钟`
}

function formatShortMinutes(seconds: number) {
  if (seconds <= 0) return ''
  const mins = Math.max(1, Math.round(seconds / 60))
  return `${mins}m`
}

function formatDateLabel(dateStr: string) {
  try {
    return format(parseISO(dateStr), 'M/d')
  } catch {
    return dateStr.slice(5)
  }
}

function formatFinishedAt(iso: string) {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return '—'
  return format(date, 'yyyy-MM-dd HH:mm')
}

function playCompletionChime() {
  try {
    const AudioCtx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    ;[523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.001, now + idx * 0.14)
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.14 + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.35)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + idx * 0.14)
      osc.stop(now + idx * 0.14 + 0.38)
    })
    window.setTimeout(() => { void ctx.close() }, 1200)
  } catch {
    /* 浏览器禁止自动播放音频时静默忽略 */
  }
}

export function FocusPage() {
  const contentRef = useReveal()
  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()

  const [mode, setMode] = useState<TimerMode>('focus')
  const [focusMins, setFocusMins] = useState(25)
  const [custom, setCustom] = useState('')
  const [label, setLabel] = useState('')
  const [soundOn, setSoundOn] = useState(true)

  const totalSeconds = (mode === 'focus' ? focusMins : BREAK_MINUTES[mode]) * 60
  const [left, setLeft] = useState(totalSeconds)
  const [running, setRunning] = useState(false)
  const [saving, setSaving] = useState(false)

  const endAtRef = useRef<number | null>(null)
  const startedAtRef = useRef<string | null>(null)
  const baseTitleRef = useRef(document.title)
  const completingRef = useRef(false)

  const [filters, setFilters] = useState<FocusListFilters>(initialFocusFilters)
  const [keywordDraft, setKeywordDraft] = useState('')
  const [page, setPage] = useState(1)
  const [deletingId, setDeletingId] = useState<number | null>(null)

  const sessionsQuery = useQuery(focusSessionsQuery(userId, filters, page))
  const items = sessionsQuery.data?.items ?? []
  const total = sessionsQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / focusPageSize))
  const stats = sessionsQuery.data?.stats
  const hasFilter = filters.range !== 'all' || filters.keyword !== ''

  const saveFocusRecord = useCallback(async (actualSeconds: number, status: 'completed' | 'stopped') => {
    setSaving(true)
    try {
      await focusApi.create({
        label: label.trim(),
        plannedMinutes: focusMins,
        actualSeconds,
        status,
        startedAt: startedAtRef.current ?? undefined,
      })
      setPage(1)
      await queryClient.invalidateQueries({ queryKey: ['focus', userId] })
      toast(status === 'completed' ? '专注完成，已记入历史记录' : '已提前保存本次专注记录', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存专注记录失败', 'error')
    } finally {
      setSaving(false)
      startedAtRef.current = null
    }
  }, [focusMins, label, queryClient, userId])

  useEffect(() => {
    if (!running) {
      document.title = baseTitleRef.current
      return
    }
    document.title = `${mmss(left)} · ${mode === 'focus' ? '专注中' : '休息中'} - 二进制书房`
  }, [left, mode, running])

  useEffect(() => {
    const baseTitle = baseTitleRef.current
    return () => {
      document.title = baseTitle
    }
  }, [])

  useEffect(() => {
    if (!running) return
    if (endAtRef.current === null) {
      endAtRef.current = Date.now() + left * 1000
    }
    const tick = () => {
      if (endAtRef.current === null || completingRef.current) return
      const remaining = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000))
      setLeft(remaining)
      if (remaining <= 0) {
        completingRef.current = true
        endAtRef.current = null
        setRunning(false)
        if (soundOn) playCompletionChime()
        if (mode === 'focus') {
          void saveFocusRecord(focusMins * 60, 'completed').finally(() => {
            completingRef.current = false
          })
        } else {
          toast('休息结束，准备开始下一轮专注吧', 'ok')
          startedAtRef.current = null
          completingRef.current = false
        }
        window.setTimeout(() => {
          setLeft((mode === 'focus' ? focusMins : BREAK_MINUTES[mode]) * 60)
        }, 1200)
      }
    }
    const timer = window.setInterval(tick, 250)
    return () => window.clearInterval(timer)
  }, [focusMins, left, mode, running, saveFocusRecord, soundOn])

  function switchMode(next: TimerMode) {
    if (running) {
      toast('计时进行中，先暂停再切换模式')
      return
    }
    setMode(next)
    const nextSeconds = (next === 'focus' ? focusMins : BREAK_MINUTES[next]) * 60
    setLeft(nextSeconds)
    endAtRef.current = null
    startedAtRef.current = null
  }

  function pickPreset(next: number) {
    if (running) {
      toast('专注进行中，先暂停再切换时长')
      return
    }
    setMode('focus')
    setFocusMins(next)
    setLeft(next * 60)
    setCustom('')
    endAtRef.current = null
    startedAtRef.current = null
  }

  function applyCustom(raw: string) {
    setCustom(raw)
    if (running) {
      toast('专注进行中，先暂停再修改时长')
      return
    }
    const parsed = Number(raw)
    if (!Number.isFinite(parsed) || parsed < 1) return
    const clamped = Math.min(120, Math.floor(parsed))
    setMode('focus')
    setFocusMins(clamped)
    setLeft(clamped * 60)
    endAtRef.current = null
    startedAtRef.current = null
  }

  function toggle() {
    if (running) {
      if (endAtRef.current !== null) {
        setLeft(Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000)))
      }
      endAtRef.current = null
      setRunning(false)
      toast('已暂停')
      return
    }
    const nextLeft = left <= 0 ? totalSeconds : left
    if (left <= 0) setLeft(totalSeconds)
    if (!startedAtRef.current) {
      startedAtRef.current = new Date().toISOString()
    }
    endAtRef.current = Date.now() + nextLeft * 1000
    setRunning(true)
    toast(mode === 'focus' ? `开始专注 ${focusMins} 分钟` : `开始休息 ${BREAK_MINUTES[mode]} 分钟`)
  }

  function resetTimer() {
    endAtRef.current = null
    startedAtRef.current = null
    setRunning(false)
    setLeft(totalSeconds)
  }

  async function finishEarly() {
    if (mode !== 'focus' || saving) return
    const currentLeft = running && endAtRef.current !== null
      ? Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000))
      : left
    const elapsed = totalSeconds - currentLeft
    if (elapsed < 60) {
      toast('专注满 1 分钟才可提前完成记录', 'error')
      return
    }
    endAtRef.current = null
    setRunning(false)
    setLeft(totalSeconds)
    await saveFocusRecord(elapsed, 'stopped')
  }

  function applyRange(range: FocusRange) {
    setFilters((prev) => ({ ...prev, range }))
    setPage(1)
  }

  function applyKeyword(event: React.FormEvent) {
    event.preventDefault()
    setFilters((prev) => ({ ...prev, keyword: keywordDraft.trim() }))
    setPage(1)
  }

  function resetFilters() {
    setKeywordDraft('')
    setFilters(initialFocusFilters)
    setPage(1)
  }

  async function removeRecord(item: FocusSession) {
    if (deletingId !== null) return
    setDeletingId(item.id)
    try {
      await focusApi.remove(item.id)
      if (items.length === 1 && page > 1) setPage(page - 1)
      await queryClient.invalidateQueries({ queryKey: ['focus', userId] })
      toast('已删除这条专注记录', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败，请稍后重试', 'error')
    } finally {
      setDeletingId(null)
    }
  }

  const elapsedSeconds = Math.max(0, totalSeconds - left)
  const progress = totalSeconds > 0 ? Math.max(0, Math.min(1, left / totalSeconds)) : 0
  const dashOffset = RING_CIRCUMFERENCE * (1 - progress)
  const buttonLabel = running
    ? '暂停'
    : left < totalSeconds && left > 0
      ? (mode === 'focus' ? '继续专注' : '继续休息')
      : (mode === 'focus' ? `开始专注 ${focusMins} 分钟` : `开始休息 ${BREAK_MINUTES[mode]} 分钟`)

  const daily = stats?.daily ?? []
  const maxDailySeconds = Math.max(1, ...daily.map((d) => d.seconds))
  const todayKey = daily[daily.length - 1]?.date

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content">
        <header className="v3-page-head">
          <h1
            className="flex items-center gap-2 font-display text-2xl font-extrabold v41-page-title"
            style={{ color: 'var(--ink)' }}
          >
            <PageTitleIcon route="/focus" /><span>番茄钟</span>
          </h1>
        </header>

        <div className={styles.hero} data-reveal="split">
          <section aria-label="番茄钟计时器" className={styles.timerCard}>
            <div className={styles.timerHead}>
              <div className={styles.modeGroup} role="group" aria-label="计时模式">
                <button
                  type="button"
                  className={styles.pillBtn}
                  aria-pressed={mode === 'focus'}
                  onClick={() => switchMode('focus')}
                >
                  专注
                </button>
                <button
                  type="button"
                  className={styles.pillBtn}
                  aria-pressed={mode === 'shortBreak'}
                  onClick={() => switchMode('shortBreak')}
                >
                  短休 5分
                </button>
                <button
                  type="button"
                  className={styles.pillBtn}
                  aria-pressed={mode === 'longBreak'}
                  onClick={() => switchMode('longBreak')}
                >
                  长休 15分
                </button>
              </div>
              <button
                type="button"
                className={`bh-btn bh-btn-ghost ${styles.soundBtn}`}
                aria-pressed={soundOn}
                onClick={() => setSoundOn((prev) => !prev)}
              >
                {soundOn ? '提示音开' : '静音'}
              </button>
            </div>

            <div className={styles.ringWrap}>
              <svg className={styles.ringSvg} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} aria-hidden="true">
                <circle className={styles.ringTrack} cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={RING_RADIUS} />
                <circle
                  className={styles.ringProgress}
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS}
                  stroke={mode === 'focus' ? 'var(--grape)' : 'var(--mint)'}
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={dashOffset}
                />
              </svg>
              <div className={styles.ringCenter}>
                <div className={`bh-timer-num ${styles.ringTime}${running ? ' is-run' : ''}`}>
                  {mmss(left)}
                </div>
                <span className={styles.ringStatus}>
                  {mode === 'focus'
                    ? (running ? '专注进行中' : left < totalSeconds && left > 0 ? '已暂停' : '准备专注')
                    : (running ? '休息放松中' : '准备休息')}
                </span>
              </div>
            </div>

            {mode === 'focus' ? (
              <>
                <div className={styles.presetGrid} role="group" aria-label="专注时长预设">
                  {PRESETS.map((p) => (
                    <button
                      key={p.mins}
                      type="button"
                      className={styles.presetCard}
                      aria-pressed={p.mins === focusMins && !custom}
                      onClick={() => pickPreset(p.mins)}
                    >
                      <span className={styles.presetMins}>{p.mins}</span>
                      <span className={styles.presetLabel}>{p.label}</span>
                    </button>
                  ))}
                </div>

                <div className={styles.customRow}>
                  <span className={styles.customLabel}>自定义时长</span>
                  <div className={styles.customField}>
                    <input
                      className={`bh-input ${styles.customInput}`}
                      aria-label="自定义专注分钟数"
                      type="number"
                      min={1}
                      max={120}
                      placeholder="1-120"
                      value={custom}
                      onChange={(e) => applyCustom(e.target.value)}
                    />
                    <span className={styles.customUnit}>分钟</span>
                  </div>
                </div>

                <input
                  className="bh-input"
                  aria-label="专注事项"
                  placeholder="正在专注什么？（选填）"
                  maxLength={60}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </>
            ) : (
              <p className={styles.breakHint}>离开屏幕活动一下，休息时间不计入历史专注时长</p>
            )}

            <div className={styles.controlsRow}>
              <button
                type="button"
                onClick={toggle}
                disabled={saving}
                className={`bh-btn bh-btn-grape ${styles.primaryAction}`}
              >
                {buttonLabel}
              </button>
              <button
                type="button"
                onClick={resetTimer}
                disabled={saving || (!running && left === totalSeconds)}
                className="bh-btn bh-btn-ghost"
              >
                重置
              </button>
              {mode === 'focus' && elapsedSeconds >= 60 && (
                <button
                  type="button"
                  onClick={() => void finishEarly()}
                  disabled={saving}
                  className="bh-btn bh-btn-ghost"
                >
                  提前完成
                </button>
              )}
            </div>
          </section>

          <section aria-label="历史专注时间" className={styles.statsCard}>
            <div className={styles.sectionHead}>
              <h2 className={styles.sectionTitle}>历史专注时间</h2>
              <span className={styles.sectionChip}>
                {stats ? `共 ${stats.totalCount} 轮` : '读取中'}
              </span>
            </div>

            <div className={styles.statGrid}>
              <div className={styles.statItem}>
                <p className={styles.statLabel}>今日专注</p>
                <p className={styles.statValue}>{formatDuration(stats?.todaySeconds ?? 0)}</p>
                <p className={styles.statSub}>{stats?.todayCount ?? 0} 轮完成</p>
              </div>
              <div className={styles.statItem}>
                <p className={styles.statLabel}>近 7 天专注</p>
                <p className={styles.statValue}>{formatDuration(stats?.weekSeconds ?? 0)}</p>
                <p className={styles.statSub}>近七日累计时长</p>
              </div>
              <div className={styles.statItem}>
                <p className={styles.statLabel}>历史累计</p>
                <p className={styles.statValue}>{formatDuration(stats?.totalSeconds ?? 0)}</p>
                <p className={styles.statSub}>累计 {stats?.totalCount ?? 0} 轮</p>
              </div>
              <div className={styles.statItem}>
                <p className={styles.statLabel}>连续专注</p>
                <p className={styles.statValue}>{stats?.streakDays ?? 0} 天</p>
                <p className={styles.statSub}>
                  {(stats?.todayCount ?? 0) > 0 ? '今日已打卡' : '完成一轮即可延续'}
                </p>
              </div>
            </div>

            <div className={styles.chartPanel}>
              <h3 className={styles.chartTitle}>近 7 天专注分布</h3>
              {daily.length > 0 ? (
                <div className={styles.chartBars} role="img" aria-label="近 7 天每日专注分钟柱状图">
                  {daily.map((day) => {
                    const ratio = day.seconds > 0 ? Math.max(0.1, day.seconds / maxDailySeconds) : 0
                    return (
                      <div key={day.date} className={styles.barCol}>
                        <span className={styles.barValue}>{formatShortMinutes(day.seconds)}</span>
                        <div className={styles.barTrack}>
                          <div
                            className={styles.barFill}
                            data-today={day.date === todayKey || undefined}
                            style={{ height: `${Math.round(ratio * 100)}%` }}
                          />
                        </div>
                        <span className={styles.barDate}>{formatDateLabel(day.date)}</span>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p className={styles.statSub}>暂无每日统计数据</p>
              )}
            </div>
          </section>
        </div>

        <section aria-label="历史专注记录" className={styles.historySection}>
          <div className={styles.historyHeader}>
            <div className={styles.historyTitleGroup}>
              <h2 className={styles.sectionTitle}>历史专注记录</h2>
              <span className={styles.sectionChip}>
                {hasFilter ? `匹配 ${total} / 共 ${stats?.totalCount ?? total} 条` : `共 ${total} 条`}
              </span>
            </div>

            <form className={styles.searchForm} onSubmit={applyKeyword}>
              <input
                className={`bh-input ${styles.searchInput}`}
                aria-label="搜索专注事项关键词"
                placeholder="搜索专注事项关键词"
                value={keywordDraft}
                onChange={(e) => setKeywordDraft(e.target.value)}
              />
              <button type="submit" className="bh-btn bh-btn-grape">
                搜索
              </button>
              {hasFilter && (
                <button type="button" className="bh-btn bh-btn-ghost" onClick={resetFilters}>
                  清空筛选
                </button>
              )}
            </form>
          </div>

          <div className={styles.rangeRow} role="group" aria-label="按时间范围筛选">
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={styles.pillBtn}
                aria-pressed={filters.range === option.value}
                onClick={() => applyRange(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>

          {sessionsQuery.isError && !sessionsQuery.data ? (
            <div className={styles.emptyBox}>
              <p role="alert">暂时无法读取专注记录，请检查后端是否启动。</p>
              <button
                type="button"
                className="bh-btn bh-btn-ghost mt-3"
                onClick={() => void sessionsQuery.refetch()}
              >
                重试
              </button>
            </div>
          ) : sessionsQuery.isPending ? (
            <div className={styles.emptyBox} aria-busy="true">
              正在读取专注记录…
            </div>
          ) : items.length === 0 ? (
            <div className={styles.emptyBox}>
              <p>{hasFilter ? '没有符合条件的专注记录' : '还没有专注记录，开启第一轮番茄钟吧'}</p>
              {hasFilter && (
                <button type="button" className="bh-btn bh-btn-ghost mt-3" onClick={resetFilters}>
                  查看全部记录
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="mt-4">
                <Pagination page={page} pageCount={pageCount} label="专注记录" onChange={setPage} compact />
              </div>
              <ul className={styles.historyGrid}>
                {items.map((item) => (
                  <li key={item.id} className={styles.historyCard}>
                    <div className={styles.cardTopRow}>
                      <span className={styles.durationText}>{formatDuration(item.actualSeconds)}</span>
                      <span
                        className={`${styles.statusBadge} ${
                          item.status === 'completed' ? styles.statusCompleted : styles.statusStopped
                        }`}
                      >
                        {item.status === 'completed' ? '完整完成' : '提前结束'}
                      </span>
                    </div>
                    <div className={styles.cardBottomRow}>
                      <span className={styles.cardLabel}>{item.label || '自由专注'}</span>
                      <span className={styles.cardTime}>{formatFinishedAt(item.finishedAt)}</span>
                    </div>
                    <button
                      type="button"
                      className={`bh-btn bh-btn-ghost ${styles.deleteAction}`}
                      aria-label={`删除 ${item.label || '自由专注'} 的专注记录`}
                      disabled={deletingId === item.id}
                      onClick={() => void removeRecord(item)}
                    >
                      {deletingId === item.id ? '删除中' : '删除'}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mt-4">
                <Pagination page={page} pageCount={pageCount} label="专注记录底部" onChange={setPage} />
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  )
}
