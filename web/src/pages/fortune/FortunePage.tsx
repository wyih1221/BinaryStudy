import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Link } from 'react-router-dom'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Modal } from '../../components/Modal'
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

export function FortunePage() {
  const contentRef = useReveal()
  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()

  const [subject, setSubject] = useState('')
  const [wish, setWish] = useState('')
  const [rolling, setRolling] = useState(false)
  const [modalDraw, setModalDraw] = useState<FortuneDraw | null>(null)
  const [latestDraw, setLatestDraw] = useState<FortuneDraw | null>(null)
  const [totalOverride, setTotalOverride] = useState<number | null>(null)

  const [filters, setFilters] = useState<FortuneListFilters>(initialFortuneFilters)
  const [keywordDraft, setKeywordDraft] = useState('')
  const [page, setPage] = useState(1)
  const [deletingId, setDeletingId] = useState<number | null>(null)

  const history = useQuery(fortuneListQuery(userId, filters, page))
  const items = history.data?.items ?? []
  const total = history.data?.total ?? 0
  const totalAll = history.data?.totalAll ?? totalOverride ?? 0
  const pageCount = Math.max(1, Math.ceil(total / fortunePageSize))
  const activeLatest = latestDraw ?? (filters.level === '' && filters.keyword === '' && page === 1 ? items[0] ?? null : null)
  const hasFilter = filters.level !== '' || filters.keyword !== ''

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
      setLatestDraw(res.draw)
      setTotalOverride(res.totalAll)
      setModalDraw(res.draw)
      setPage(1)
      void queryClient.invalidateQueries({ queryKey: ['fortune', userId] })
    } catch (error) {
      await minSpin
      toast(error instanceof Error ? error.message : '求签失败，请稍后重试', 'error')
    } finally {
      setRolling(false)
    }
  }

  function applyLevel(level: string) {
    setFilters((prev) => ({ ...prev, level }))
    setPage(1)
  }

  function applyKeyword(event: React.FormEvent) {
    event.preventDefault()
    setFilters((prev) => ({ ...prev, keyword: keywordDraft.trim() }))
    setPage(1)
  }

  function resetFilters() {
    setKeywordDraft('')
    setFilters(initialFortuneFilters)
    setPage(1)
  }

  async function removeRecord(item: FortuneDraw) {
    if (deletingId !== null) return
    setDeletingId(item.id)
    try {
      await fortuneApi.remove(item.id)
      if (latestDraw?.id === item.id) setLatestDraw(null)
      if (modalDraw?.id === item.id) setModalDraw(null)
      if (totalOverride !== null) setTotalOverride(Math.max(0, totalOverride - 1))
      if (items.length === 1 && page > 1) setPage(page - 1)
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
      <div ref={contentRef} className="app-page-content">
        <div className="v3-page-head">
          <h1
            className="flex items-center gap-2 font-display text-2xl font-extrabold v41-page-title"
            style={{ color: 'var(--ink)' }}
          >
            <PageTitleIcon route="/fortune" /><span>稳过签</span>
          </h1>
        </div>

        <div className={styles.stack}>
          <section aria-label="抽签区" className={styles.drawCard}>
            <div className={`${styles.tongWrap} ${rolling ? styles.rolling : ''}`}>
              <img
                src="/images/fortune-tong.jpeg"
                alt="稳过签签筒"
                className={styles.tongImg}
              />
            </div>

            <div className="mb-3 flex flex-wrap justify-center gap-1.5">
              {SUBJECTS.map((s) => {
                const on = s === subject
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      if (!wish.trim() || wish === subject) setWish(s)
                      setSubject(s)
                      toast(`已选择：${s}`)
                    }}
                    className="rounded-full px-3 py-1 text-[12px] font-bold transition-all"
                    style={
                      on
                        ? { background: 'var(--grape)', color: '#fff' }
                        : { background: 'var(--cream)', color: 'var(--ink-soft)' }
                    }
                  >
                    {s}
                  </button>
                )
              })}
            </div>

            <input
              className="bh-input mb-3 w-full"
              placeholder="写下你的所求，比如「高数」"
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
              className="w-full rounded-2xl py-3.5 text-[14px] font-extrabold text-white transition-transform hover:-translate-y-0.5 disabled:opacity-60 v41-btn-grape"
            >
              {rolling ? '摇签中…' : activeLatest ? '再求一签' : '开始求签'}
            </button>

            <p className="mt-3 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
              累计已求 <span className="bh-fortune-count font-bold">{totalAll}</span> 签
            </p>
          </section>

          <section aria-label="最近一签" className={styles.card}>
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle}>📜 最近一签</h2>
              {activeLatest && (
                <span className={styles.countPill}>{formatDrawnAt(activeLatest.drawnAt)}</span>
              )}
            </div>
            {activeLatest ? (
              <div className={styles.latestBox}>
                <div className={styles.latestMeta}>
                  <div className={styles.latestLine}>
                    <span className={styles.lotNo}>{formatLotNo(activeLatest.lotNo)}</span>
                    <span className={`${styles.levelBadge} ${levelStyle(activeLatest.level)}`}>
                      {activeLatest.level}
                    </span>
                    <span className={styles.lotTitle}>{activeLatest.title}</span>
                    <span className={styles.countPill}>{activeLatest.wish}</span>
                  </div>
                  <p className={styles.latestSummary}>{activeLatest.summary}</p>
                </div>
                <button
                  type="button"
                  className="bh-btn bh-btn-ghost"
                  onClick={() => setModalDraw(activeLatest)}
                >
                  查看签文
                </button>
              </div>
            ) : (
              <p className="mt-2 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
                还没有求过签，写一句所求再点上面的按钮
              </p>
            )}
          </section>

          <section aria-label="历史抽签记录" className={styles.card}>
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle}>🗂️ 历史抽签记录</h2>
              <span className={styles.countPill}>
                {hasFilter ? `匹配 ${total} / 共 ${totalAll} 条` : `共 ${totalAll} 条`}
              </span>
            </div>

            <div className={styles.filterBar}>
              <div className={styles.levelRow} role="group" aria-label="按签位筛选">
                <button
                  type="button"
                  className={styles.levelFilter}
                  aria-pressed={filters.level === ''}
                  onClick={() => applyLevel('')}
                >
                  全部
                </button>
                {FORTUNE_LEVELS.map((level) => (
                  <button
                    key={level}
                    type="button"
                    className={styles.levelFilter}
                    aria-pressed={filters.level === level}
                    onClick={() => applyLevel(level)}
                  >
                    {level}
                  </button>
                ))}
              </div>

              <form className={styles.searchRow} onSubmit={applyKeyword}>
                <input
                  className={`bh-input ${styles.searchInput}`}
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

            {history.isError && !history.data ? (
              <div className={styles.emptyState}>
                <p role="alert">暂时无法读取抽签历史，请检查后端是否启动。</p>
                <button
                  type="button"
                  className="bh-btn bh-btn-ghost mt-3"
                  onClick={() => void history.refetch()}
                >
                  重试
                </button>
              </div>
            ) : history.isPending ? (
              <div className={styles.emptyState} aria-busy="true">
                正在读取抽签记录…
              </div>
            ) : items.length === 0 ? (
              <div className={styles.emptyState}>
                <p>{hasFilter ? '没有符合条件的抽签记录' : '还没有历史抽签记录，先求一签试试'}</p>
                {hasFilter && (
                  <button
                    type="button"
                    className="bh-btn bh-btn-ghost mt-3"
                    onClick={resetFilters}
                  >
                    查看全部记录
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="mt-3">
                  <Pagination page={page} pageCount={pageCount} label="抽签历史" onChange={setPage} compact />
                </div>
                <ul className={styles.historyList}>
                  {items.map((item) => (
                    <li key={item.id} className={styles.historyRow}>
                      <button
                        type="button"
                        className={styles.rowMain}
                        onClick={() => setModalDraw(item)}
                      >
                        <div className={styles.rowTop}>
                          <span className={styles.lotNo}>{formatLotNo(item.lotNo)}</span>
                          <span className={`${styles.levelBadge} ${levelStyle(item.level)}`}>
                            {item.level}
                          </span>
                          <span className={styles.lotTitle}>{item.title}</span>
                          {item.subject && item.subject !== item.wish && (
                            <span className={styles.countPill}>{item.subject}</span>
                          )}
                        </div>
                        <div className={styles.rowBottom}>
                          <span className={styles.wishText}>所求：{item.wish}</span>
                          <span className={styles.drawnTime}>{formatDrawnAt(item.drawnAt)}</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        className={styles.deleteBtn}
                        aria-label={`删除 ${item.wish} 的抽签记录`}
                        disabled={deletingId === item.id}
                        onClick={() => void removeRecord(item)}
                      >
                        {deletingId === item.id ? '删除中' : '删除'}
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mt-3">
                  <Pagination page={page} pageCount={pageCount} label="抽签历史底部" onChange={setPage} />
                </div>
              </>
            )}
          </section>
        </div>
      </div>

      <Modal
        open={modalDraw !== null}
        wide
        title={modalDraw ? `${formatLotNo(modalDraw.lotNo)} · ${modalDraw.level}` : ''}
        onClose={() => setModalDraw(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setModalDraw(null)}>
              收下
            </button>
            <Link className="bh-btn bh-btn-grape" to="/practice" onClick={() => setModalDraw(null)}>
              去刷题
            </Link>
          </>
        }
      >
        {modalDraw ? (
          <div>
            <div className={styles.slipHead}>
              <span className={styles.slipTitle}>{modalDraw.title}</span>
              <span className={`${styles.levelBadge} ${levelStyle(modalDraw.level)}`}>
                {modalDraw.level}
              </span>
            </div>
            <p className={styles.slipMeta}>
              所求：{modalDraw.wish}
              {modalDraw.subject && modalDraw.subject !== modalDraw.wish ? `（${modalDraw.subject}）` : ''}
              {' · '}
              {formatDrawnAt(modalDraw.drawnAt)}
            </p>

            <div className={styles.poemBox}>
              {modalDraw.poem.map((line, index) => (
                <p key={index} className={styles.poemLine}>
                  {line}
                </p>
              ))}
            </div>

            <p className={styles.slipSummary}>{modalDraw.summary}</p>

            <div className={styles.yiJiGrid}>
              <div className={styles.yiCard}>
                <span className={styles.yiJiTag}>宜</span>
                <p className={styles.yiJiText}>{modalDraw.goodFor}</p>
              </div>
              <div className={styles.jiCard}>
                <span className={styles.yiJiTag}>忌</span>
                <p className={styles.yiJiText}>{modalDraw.avoidFor}</p>
              </div>
            </div>

            <div className={styles.aspectGrid}>
              <div className={styles.aspectCard}>
                <p className={styles.aspectLabel}>学习节奏</p>
                <p className={styles.aspectText}>{modalDraw.aspects.rhythm}</p>
              </div>
              <div className={styles.aspectCard}>
                <p className={styles.aspectLabel}>发力重点</p>
                <p className={styles.aspectText}>{modalDraw.aspects.focus}</p>
              </div>
              <div className={styles.aspectCard}>
                <p className={styles.aspectLabel}>备考心态</p>
                <p className={styles.aspectText}>{modalDraw.aspects.mindset}</p>
              </div>
            </div>

            <p className="bh-hint" style={{ marginTop: 12 }}>
              签文只是提醒，分数还是靠题量堆出来的。
            </p>
          </div>
        ) : null}
      </Modal>
    </main>
  )
}
