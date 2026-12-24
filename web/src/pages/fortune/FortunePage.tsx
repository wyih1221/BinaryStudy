import { SearchInput } from '../../components/SearchInput'
import { DeleteIconButton } from '../../components/DeleteIconButton'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { format } from 'date-fns'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Pagination } from '../../components/Pagination'
import {
  FORTUNE_LEVELS,
  fortuneApi,
  fortuneListQuery,
  fortunePageSize,
  initialFortuneFilters,
  type FortuneDraw,
  type FortuneLevel,
  type FortuneListFilters,
} from '../../api/fortune'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import styles from './FortunePage.module.css'

const SUBJECTS = ['英语四级', '英语六级', '期末考试', '考证上岸', '考研考公', '日常安心']

function levelStyle(level: FortuneLevel) {
  if (level === '上上签') return styles.levelTop
  if (level === '上签') return styles.levelHigh
  if (level === '中吉') return styles.levelGood
  return styles.levelMid
}

function formatLotNo(lotNo: number) {
  return `第 ${String(lotNo).padStart(2, '0')} 签`
}

function formatDrawnAt(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '—'
  return format(date, 'yyyy-MM-dd HH:mm')
}

export function fortunePageQuery(userId: number | undefined, searchParams: URLSearchParams) {
  const level = searchParams.get('level')
  const keyword = searchParams.get('keyword')?.trim() ?? ''
  const filters: FortuneListFilters = {
    level: FORTUNE_LEVELS.find((value) => value === level) ?? '',
    keyword,
  }
  const rawPage = searchParams.get('page')
  const requestedPage = rawPage && /^\d+$/.test(rawPage) ? Math.max(1, Number(rawPage)) : 1
  const page = Number.isSafeInteger(requestedPage) ? requestedPage : 1
  return { filters, rawPage, requestedPage, page, options: fortuneListQuery(userId, filters, page) }
}

export function FortunePage() {
  const contentRef = useReveal()
  const slipRef = useRef<HTMLElement>(null)
  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()

  const [subject, setSubject] = useState('')
  const [wish, setWish] = useState('')
  const [rolling, setRolling] = useState(false)
  const [selectedDraw, setSelectedDraw] = useState<FortuneDraw | null>(null)
  const [totalOverride, setTotalOverride] = useState<number | null>(null)

  const [searchParams, setSearchParams] = useSearchParams()
  const { filters, rawPage, requestedPage, page, options } = fortunePageQuery(userId, searchParams)
  const { keyword } = filters
  const [keywordDraft, setKeywordDraft] = useState(keyword)
  const [resetPageAfterDraw, setResetPageAfterDraw] = useState(false)
  const [deletingId, setDeletingId] = useState<number | null>(null)

  const history = useQuery(options)
  const items = history.data?.items ?? []
  const total = history.data?.total ?? 0
  const totalAll = history.data?.totalAll ?? totalOverride ?? 0
  const pageCount = Math.max(1, Math.ceil(total / fortunePageSize))
  const hasFilter = filters.level !== '' || filters.keyword !== ''
  const activeDraw = selectedDraw ?? (page === 1 && !hasFilter ? items[0] ?? null : null)

  useEffect(() => setKeywordDraft(keyword), [keyword])

  useEffect(() => {
    const resolvedPage = resetPageAfterDraw ? 1 : history.data ? Math.min(requestedPage, pageCount) : page
    const canonicalPage = resolvedPage > 1 ? String(resolvedPage) : null
    if (resetPageAfterDraw) setResetPageAfterDraw(false)
    if (!resetPageAfterDraw && !history.data && requestedPage !== page) return
    if (rawPage === canonicalPage && searchParams.getAll('page').length <= 1) return

    const params = new URLSearchParams(searchParams)
    if (canonicalPage) params.set('page', canonicalPage)
    else params.delete('page')
    setSearchParams(params, { replace: true })
  }, [history.data, page, pageCount, rawPage, requestedPage, resetPageAfterDraw, searchParams, setSearchParams])

  function setPage(next: number) {
    const params = new URLSearchParams(searchParams)
    if (next > 1) params.set('page', String(next))
    else params.delete('page')
    setSearchParams(params)
  }

  function revealSlipOnNarrow() {
    const slip = slipRef.current
    const altar = slip?.previousElementSibling
    if (slip && altar && slip.getBoundingClientRect().top >= altar.getBoundingClientRect().bottom) {
      slip.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }

  async function draw() {
    if (rolling) return
    const want = wish.trim() || subject
    if (!want) {
      toast('先写下你的所求，比如「高数」', 'error')
      return
    }
    setRolling(true)
    const minSpin = new Promise((resolve) => window.setTimeout(resolve, 650))
    try {
      const [res] = await Promise.all([
        fortuneApi.draw({ subject, wish }),
        minSpin,
      ])
      setSelectedDraw(res.draw)
      setTotalOverride(res.totalAll)
      setResetPageAfterDraw(true)
      void queryClient.invalidateQueries({ queryKey: ['fortune', userId] })
      revealSlipOnNarrow()
    } catch (error) {
      await minSpin
      toast(error instanceof Error ? error.message : '求签失败，请稍后重试', 'error')
    } finally {
      setRolling(false)
    }
  }

  function applyFilters(next: FortuneListFilters) {
    const params = new URLSearchParams(searchParams)
    params.delete('page')
    if (next.level) params.set('level', next.level)
    else params.delete('level')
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
    applyFilters(initialFortuneFilters)
  }

  function inspectDraw(item: FortuneDraw) {
    setSelectedDraw(item)
    revealSlipOnNarrow()
  }

  async function removeRecord(item: FortuneDraw) {
    if (deletingId !== null) return
    setDeletingId(item.id)
    try {
      await fortuneApi.remove(item.id)
      if (selectedDraw?.id === item.id) setSelectedDraw(null)
      if (totalOverride !== null) setTotalOverride(Math.max(0, totalOverride - 1))
      await queryClient.invalidateQueries({ queryKey: ['fortune', userId] })
      toast('已删除这条抽签记录', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败，请稍后重试', 'error')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className={`app-page-content ${styles.page}`}>
        <div className="v3-page-head">
          <h1
            className="flex items-center gap-2 font-display text-2xl font-extrabold v41-page-title"
            style={{ color: 'var(--ink)' }}
          >
            <PageTitleIcon route="/fortune" /><span>抽签</span>
          </h1>
        </div>

        <div className={styles.hero} data-reveal="split">
            <section aria-label="抽签区" className={`v3-card ${styles.altarCard}`}>
              <img
                src="/images/fortune-tong.jpeg"
                alt="签筒"
                className={`${styles.tongImg} ${rolling ? styles.rolling : ''}`}
              />
              <p className={styles.ritualHint}>默念所求，轻摇签筒</p>

              <div className={styles.subjectRow} role="group" aria-label="祈愿方向">
                {SUBJECTS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={s === subject}
                    className={styles.pillBtn}
                    onClick={() => {
                      if (!wish.trim() || wish === subject) setWish(s)
                      setSubject(s)
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>

              <input
                className="bh-input"
                aria-label="所求内容"
                placeholder="或亲手写下你的所求……"
                maxLength={80}
                value={wish}
                onChange={(e) => setWish(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void draw()
                }}
              />

              <button
                type="button"
                onClick={() => void draw()}
                disabled={rolling}
                className={`bh-btn bh-btn-grape ${styles.drawAction}`}
              >
                {rolling ? '摇签中…' : activeDraw ? '再求一签' : '开始求签'}
              </button>

              <p className={styles.altarCount}>
                累计已求 <span className={`bh-fortune-count ${styles.altarNum}`}>{totalAll}</span> 签
              </p>
            </section>

            <section ref={slipRef} aria-label="签面详情" className={`v3-card ${styles.slipCard}`}>
              {activeDraw ? (
                <div key={activeDraw.id} className={styles.slipInner}>
                  <header className={styles.slipTop}>
                    <div className={styles.slipIdentity}>
                      <span className={styles.lotNumber}>{formatLotNo(activeDraw.lotNo)}</span>
                      <span className={`${styles.levelBadge} ${levelStyle(activeDraw.level)}`}>
                        {activeDraw.level}
                      </span>
                    </div>
                    <div className={styles.slipActions}>
                      <span className={styles.slipDate}>{formatDrawnAt(activeDraw.drawnAt)}</span>
                    </div>
                  </header>

                  <div className={styles.slipHero}>
                    <h2 className={styles.slipTitle}>{activeDraw.title}</h2>
                    <p className={styles.slipWish}>
                      所求：{activeDraw.wish}
                      {activeDraw.subject && activeDraw.subject !== activeDraw.wish ? ` · ${activeDraw.subject}` : ''}
                    </p>
                  </div>

                  <div className={styles.poemPanel}>
                    {activeDraw.poem.map((line, index) => (
                      <p key={index} className={styles.poemLine}>
                        {line}
                      </p>
                    ))}
                  </div>

                  <p className={styles.slipSummary}>{activeDraw.summary}</p>

                  <div className={styles.yiJiStrip}>
                    <div className={styles.yiItem}>
                      <span className={styles.yiTag}>宜</span>
                      <p className={styles.yiJiText}>{activeDraw.goodFor}</p>
                    </div>
                    <div className={styles.jiItem}>
                      <span className={styles.jiTag}>忌</span>
                      <p className={styles.yiJiText}>{activeDraw.avoidFor}</p>
                    </div>
                  </div>

                  <div className={styles.aspectRow}>
                    <div className={styles.aspectCell}>
                      <p className={styles.aspectLabel}>今日节奏</p>
                      <p className={styles.aspectText}>{activeDraw.aspects.rhythm}</p>
                    </div>
                    <div className={styles.aspectCell}>
                      <p className={styles.aspectLabel}>关注重点</p>
                      <p className={styles.aspectText}>{activeDraw.aspects.focus}</p>
                    </div>
                    <div className={styles.aspectCell}>
                      <p className={styles.aspectLabel}>心境提醒</p>
                      <p className={styles.aspectText}>{activeDraw.aspects.mindset}</p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className={styles.slipBlank}>
                  <p className={styles.slipBlankTitle}>签纸虚位以待</p>
                  <p className={styles.slipBlankNote}>写下所求，摇出今天的一支签</p>
                </div>
              )}
            </section>
          </div>

          <section aria-label="历史抽签记录" className={`v3-card ${styles.historySection}`}>
            <div className={styles.historyHeader}>
              <div className={styles.historyTitleGroup}>
                <h2 className={styles.historyTitle}>历史抽签记录</h2>
                <span className={styles.countChip}>
                  {hasFilter ? `匹配 ${total} / 共 ${totalAll} 条` : `共 ${totalAll} 条`}
                </span>
              </div>

              <form className={styles.searchForm} onSubmit={applyKeyword}>
                <SearchInput
                  className={styles.searchInput}
                  aria-label="搜索所求关键词或签名"
                  placeholder="搜索所求关键词或签名"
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

            <div className={styles.levelRow} role="group" aria-label="按签位筛选">
              <button
                type="button"
                className={styles.pillBtn}
                aria-pressed={filters.level === ''}
                onClick={() => applyFilters({ ...filters, level: '' })}
              >
                全部
              </button>
              {FORTUNE_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  className={styles.pillBtn}
                  aria-pressed={filters.level === level}
                  onClick={() => applyFilters({ ...filters, level })}
                >
                  {level}
                </button>
              ))}
            </div>

            {history.isError && !history.data ? (
              <div className={styles.emptyBox}>
                <p role="alert">暂时无法读取抽签历史，请检查后端是否启动。</p>
                <button type="button" className="bh-btn bh-btn-ghost mt-3" onClick={() => void history.refetch()}>
                  重试
                </button>
              </div>
            ) : history.isPending || requestedPage > pageCount ? (
              <div className={styles.emptyBox} aria-busy="true">
                正在读取抽签记录…
              </div>
            ) : items.length === 0 ? (
              <div className={styles.emptyBox}>
                <p>{hasFilter ? '没有符合条件的抽签记录' : '还没有历史抽签记录，先求一签试试'}</p>
                {hasFilter && (
                  <button type="button" className="bh-btn bh-btn-ghost mt-3" onClick={resetFilters}>
                    查看全部记录
                  </button>
                )}
              </div>
            ) : (
              <>
                <ul className={styles.historyGrid}>
                  {items.map((item) => (
                    <li
                      key={item.id}
                      className={styles.historyCard}
                      data-selected={activeDraw?.id === item.id || undefined}
                    >
                      <button
                        type="button"
                        className={styles.cardTrigger}
                        onClick={() => inspectDraw(item)}
                      >
                        <span className={styles.cardTopRow}>
                          <span className={styles.cardSummary}>
                            <span className={styles.lotNumber}>{formatLotNo(item.lotNo)}</span>
                            <span className={`${styles.levelBadge} ${levelStyle(item.level)}`}>{item.level}</span>
                            <span className={styles.cardLotTitle}>{item.title}</span>
                          </span>
                          <time className={styles.cardTime} dateTime={item.drawnAt}>{formatDrawnAt(item.drawnAt)}</time>
                        </span>
                        <span className={styles.cardBottomRow}>
                          <span className={styles.cardWish}>
                            所求：{item.wish}
                            {item.subject && item.subject !== item.wish && (
                              <span className={styles.cardSubject}>{item.subject}</span>
                            )}
                          </span>
                        </span>
                      </button>
                      <span className={styles.deleteAction}>
                        <DeleteIconButton
                          title={deletingId === item.id ? '删除中' : '删除抽签记录'}
                          aria-label={`删除 ${item.wish} 的抽签记录`}
                          disabled={deletingId === item.id}
                          onClick={() => void removeRecord(item)}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4">
                  <Pagination page={page} pageCount={pageCount} label="抽签历史底部" onChange={setPage} />
                </div>
              </>
            )}
        </section>
      </div>
    </main>
  )
}
