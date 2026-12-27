import { SearchInput } from '../../components/SearchInput'
import { DeleteIconButton } from '../../components/DeleteIconButton'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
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
import { MAX_BREAK_MINUTES, MAX_FOCUS_MINUTES, useFocusTimer } from './FocusTimerProvider'
import styles from './FocusPage.module.css'

const PRESETS = [
  { mins: 15, label: '快速冲刺' },
  { mins: 25, label: '经典专注' },
  { mins: 45, label: '深度专注' },
]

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

export function focusPageQuery(userId: number | undefined, searchParams: URLSearchParams) {
  const range = searchParams.get('range')
  const keyword = searchParams.get('keyword')?.trim() ?? ''
  const filters: FocusListFilters = {
    range: RANGE_OPTIONS.find((option) => option.value === range)?.value ?? initialFocusFilters.range,
    keyword,
  }
  const rawPage = searchParams.get('page')
  const requestedPage = rawPage && /^\d+$/.test(rawPage) ? Math.max(1, Number(rawPage)) : 1
  const page = Number.isSafeInteger(requestedPage) ? requestedPage : 1
  return { filters, rawPage, requestedPage, page, options: focusSessionsQuery(userId, filters, page) }
}

export function FocusPage() {
  const contentRef = useReveal()
  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()

  const {
    mode, minutes, custom, label, setLabel, left, totalSeconds, running, timerActive, configurationLocked, saving, recordVersion,
    switchMode, pickPreset, applyCustom, toggle, endTimer, pendingCount, retryRecords,
  } = useFocusTimer()

  const [searchParams, setSearchParams] = useSearchParams()
  const { filters, rawPage, requestedPage, page, options } = focusPageQuery(userId, searchParams)
  const { keyword } = filters
  const [keywordDraft, setKeywordDraft] = useState(keyword)
  const previousRecordVersion = useRef(recordVersion)
  const [deletingId, setDeletingId] = useState<number | null>(null)

  const sessionsQuery = useQuery(options)
  const items = sessionsQuery.data?.items ?? []
  const total = sessionsQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / focusPageSize))
  const stats = sessionsQuery.data?.stats
  const hasFilter = filters.range !== 'all' || filters.keyword !== ''

  useEffect(() => setKeywordDraft(keyword), [keyword])

  useEffect(() => {
    const savedRecord = previousRecordVersion.current !== recordVersion
    previousRecordVersion.current = recordVersion
    const resolvedPage = savedRecord ? 1 : sessionsQuery.data ? Math.min(requestedPage, pageCount) : page
    const canonicalPage = resolvedPage > 1 ? String(resolvedPage) : null
    if (!savedRecord && !sessionsQuery.data && requestedPage !== page) return
    if (rawPage === canonicalPage && searchParams.getAll('page').length <= 1) return

    const params = new URLSearchParams(searchParams)
    if (canonicalPage) params.set('page', canonicalPage)
    else params.delete('page')
    setSearchParams(params, { replace: true })
  }, [page, pageCount, rawPage, recordVersion, requestedPage, searchParams, sessionsQuery.data, setSearchParams])

  function setPage(next: number) {
    const params = new URLSearchParams(searchParams)
    if (next > 1) params.set('page', String(next))
    else params.delete('page')
    setSearchParams(params)
  }

  function applyFilters(next: FocusListFilters) {
    const params = new URLSearchParams(searchParams)
    params.delete('page')
    if (next.range !== initialFocusFilters.range) params.set('range', next.range)
    else params.delete('range')
    if (next.keyword) params.set('keyword', next.keyword)
    else params.delete('keyword')
    if (params.toString() !== searchParams.toString()) setSearchParams(params)
  }

  function applyKeyword(event: React.FormEvent) {
    event.preventDefault()
    const nextKeyword = keywordDraft.trim()
    setKeywordDraft(nextKeyword)
    applyFilters({ ...filters, keyword: nextKeyword })
  }

  function resetFilters() {
    setKeywordDraft('')
    applyFilters(initialFocusFilters)
  }

  async function removeRecord(item: FocusSession) {
    if (deletingId !== null) return
    setDeletingId(item.id)
    try {
      await focusApi.remove(item.id)
      await queryClient.invalidateQueries({ queryKey: ['focus', userId] })
      toast('已删除这条专注记录', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败，请稍后重试', 'error')
    } finally {
      setDeletingId(null)
    }
  }

  const progress = totalSeconds > 0 ? Math.max(0, Math.min(1, left / totalSeconds)) : 0
  const dashOffset = RING_CIRCUMFERENCE * (1 - progress)
  const isFocus = mode === 'focus'
  const modeLabel = isFocus ? '专注' : '休息'
  const maxMinutes = isFocus ? MAX_FOCUS_MINUTES : MAX_BREAK_MINUTES
  const buttonLabel = running
    ? '暂停'
    : timerActive ? `继续${modeLabel}` : `开始${modeLabel} ${minutes} 分钟`

  const daily = stats?.daily ?? []
  const maxDailySeconds = Math.max(1, ...daily.map((d) => d.seconds))
  const todayKey = daily[daily.length - 1]?.date

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className={`app-page-content ${styles.page}`}>
        <header className="v3-page-head">
          <h1
            className="flex items-center gap-2 font-display text-2xl font-extrabold v41-page-title"
            style={{ color: 'var(--ink)' }}
          >
            <PageTitleIcon route="/focus" /><span>专注</span>
          </h1>
        </header>

        <div className={styles.hero} data-reveal="split">
          <section aria-label="专注计时器" className={`v3-card ${styles.timerCard}`}>
            <div className={styles.timerHead}>
              <SegmentedSlider variant="indigo" className={styles.modeGroup} role="group" aria-label="计时模式">
                <button
                  type="button"
                  className={styles.pillBtn}
                  aria-pressed={isFocus}
                  aria-disabled={timerActive || undefined}
                  disabled={saving}
                  onClick={() => switchMode('focus')}
                >
                  专注
                </button>
                <button
                  type="button"
                  className={styles.pillBtn}
                  aria-pressed={!isFocus}
                  aria-disabled={timerActive || undefined}
                  disabled={saving}
                  onClick={() => switchMode('break')}
                >
                  休息
                </button>
              </SegmentedSlider>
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
                  {running ? `${modeLabel}进行中` : timerActive ? '已暂停' : `准备${modeLabel}`}
                </span>
              </div>
            </div>

            <div className={styles.timerOptions} data-mode={mode}>
              <div className={styles.presetGrid} role="group" aria-label="专注时长预设" aria-hidden={!isFocus}>
                {PRESETS.map((p) => (
                  <button
                    key={p.mins}
                    type="button"
                    className={styles.presetCard}
                    aria-pressed={isFocus && p.mins === minutes && !custom}
                    aria-disabled={timerActive || undefined}
                    disabled={saving || !isFocus}
                    onClick={() => pickPreset(p.mins)}
                  >
                    <span className={styles.presetMins}>{p.mins}</span>
                    <span className={styles.presetLabel}>{p.label}</span>
                  </button>
                ))}
              </div>

              <div className={styles.customRow}>
                <span className={styles.customLabel}>自定义{modeLabel}时长</span>
                <div className={styles.customField}>
                  <input
                    className={`bh-input ${styles.customInput}`}
                    aria-label={`自定义${modeLabel}分钟数`}
                    aria-describedby={isFocus ? undefined : 'focus-break-hint'}
                    type="number"
                    min={1}
                    max={maxMinutes}
                    placeholder={`1-${maxMinutes}`}
                    value={custom}
                    readOnly={configurationLocked}
                    disabled={saving}
                    onClick={() => { if (timerActive) toast('请先结束本轮计时，再修改时长') }}
                    onChange={(e) => applyCustom(e.target.value)}
                  />
                  <span className={styles.customUnit}>分钟</span>
                </div>
              </div>

              <div className={styles.timerNote}>
                <input
                  className={`bh-input ${styles.taskInput}`}
                  aria-label="专注事项"
                  aria-hidden={!isFocus}
                  placeholder="正在专注什么？（选填）"
                  maxLength={60}
                  value={label}
                  disabled={!isFocus}
                  onChange={(e) => setLabel(e.target.value)}
                />
                <p id="focus-break-hint" className={styles.breakHint} aria-hidden={isFocus}>离开屏幕活动一下，休息时间不计入历史专注时长</p>
              </div>
            </div>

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
                onClick={() => void endTimer()}
                disabled={saving || !timerActive}
                className="bh-btn bh-btn-ghost"
              >
                结束{modeLabel}
              </button>
            </div>
            {pendingCount > 0 && !saving && <div className={styles.controlsRow}>
              <span className="bh-hint" role="status">{pendingCount} 条专注记录未同步</span>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={configurationLocked} onClick={retryRecords}>
                重试同步
              </button>
            </div>}
          </section>

          <section aria-label="历史专注时间" className={`v3-card ${styles.statsCard}`}>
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
                <p className={styles.statSub}>完成 {stats?.totalCount ?? 0} 轮</p>
              </div>
              <div className={styles.statItem}>
                <p className={styles.statLabel}>连续专注</p>
                <p className={styles.statValue}>{stats?.streakDays ?? 0} 天</p>
                <p className={styles.statSub}>
                  {(stats?.todayCount ?? 0) > 0 ? '今日已打卡' : stats?.streakDays ? '完成一轮即可延续' : '完成一轮即可打卡'}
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

        <section aria-label="历史专注记录" className={`v3-card ${styles.historySection}`}>
          <div className={styles.historyHeader} data-reveal="item">
            <div className={styles.historyTitleGroup}>
              <h2 className={styles.sectionTitle}>历史专注记录</h2>
              <span className={styles.sectionChip}>
                {hasFilter ? `匹配 ${total} / 共 ${stats?.recordCount ?? total} 条` : `共 ${total} 条`}
              </span>
            </div>

            <form className={styles.searchForm} onSubmit={applyKeyword}>
              <SearchInput
                className={styles.searchInput}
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

          <SegmentedSlider variant="gray" className={styles.rangeRow} role="group" aria-label="按时间范围筛选" data-reveal="item">
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={styles.pillBtn}
                aria-pressed={filters.range === option.value}
                onClick={() => applyFilters({ ...filters, range: option.value })}
              >
                {option.label}
              </button>
            ))}
          </SegmentedSlider>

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
          ) : sessionsQuery.isPending || requestedPage > pageCount ? (
            <div className={styles.emptyBox} aria-busy="true">
              正在读取专注记录…
            </div>
          ) : items.length === 0 ? (
            <div className={styles.emptyBox}>
              <p>{hasFilter ? '没有符合条件的专注记录' : '还没有专注记录，开始第一轮专注吧'}</p>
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
              <ul className={styles.historyGrid} data-reveal="split">
                {items.map((item) => (
                  <li key={item.id} className={styles.historyCard}>
                    <div className={styles.cardTopRow}>
                      <div className={styles.cardSummary}>
                        <span className={styles.durationText}>{formatDuration(item.actualSeconds)}</span>
                        <span className={`${styles.statusBadge} ${item.status === 'completed' ? styles.statusCompleted : styles.statusStopped}`}>
                          {item.status === 'completed' ? '完整完成' : '提前结束'}
                        </span>
                      </div>
                      <time className={styles.cardTime} dateTime={item.finishedAt}>{formatFinishedAt(item.finishedAt)}</time>
                    </div>
                    <div className={styles.cardBottomRow}>
                      <span className={styles.cardLabel}>{item.label || '自由专注'}</span>
                      <DeleteIconButton
                        title={deletingId === item.id ? '删除中' : '删除专注记录'}
                        aria-label={`删除 ${item.label || '自由专注'} 的专注记录`}
                        disabled={deletingId === item.id}
                        onClick={() => void removeRecord(item)}
                      />
                    </div>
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
