import { useMemo, useSyncExternalStore, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { DeleteIconButton } from '../../components/DeleteIconButton'
import toolbar from '../../components/ListToolbar.module.css'
import { Modal } from '../../components/Modal'
import { SearchInput } from '../../components/SearchInput'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { practiceAttemptUrl, practicePapersApi, practicePapersKey } from '../../api/practicePapers'
import type { PracticeAttemptSummary, PracticePaper } from '../../api/practicePapers'
import { USE_MOCK } from '../../api/http'
import { toast } from '../../lib/toast'
import { practiceComprehensivePaperPath, practiceMinePath, practiceOfficialComprehensivePath, practiceOfficialPath, practicePaperEditPath, practicePaperNewPath, practicePaperPath, withSearch } from '../../lib/studyRoutes'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import { loadPractice, usePracticeStore } from '../../stores/practice'
import styles from './PracticeOverview.module.css'

const sections = [
  { key: 'official', label: '官方试卷' },
  { key: 'mine', label: '我的试卷' },
] as const

const mineColumnQueries = ['(min-width: 768px)', '(min-width: 1024px)']

function subscribeMineColumns(onChange: () => void) {
  const queries = mineColumnQueries.map((query) => window.matchMedia(query))
  queries.forEach((query) => query.addEventListener('change', onChange))
  return () => queries.forEach((query) => query.removeEventListener('change', onChange))
}

function getMineColumnCount() {
  return 1 + mineColumnQueries.filter((query) => window.matchMedia(query).matches).length
}

function searchText(text: string) {
  return text.toLowerCase().replace(/\s+/g, '')
}

function ResultTime({ value }: { value: number }) {
  const date = new Date(value)
  return <time className={styles.resultTime} dateTime={date.toISOString()}>{date.toLocaleString('zh-CN')}</time>
}

function ResultScore({ attempt }: { attempt: PracticeAttemptSummary }) {
  return (
    <span className={styles.resultScore}>
      <span>已答 <strong>{attempt.done} / {attempt.count}</strong></span>
      {!attempt.paperKey.startsWith('comprehensive-') && <span>答对 <strong>{attempt.correct}</strong></span>}
    </span>
  )
}

export function PracticeOverview({ section, paperId, kind = 'choice' }: {
  section: string | null
  paperId?: string
  kind?: 'choice' | 'comprehensive'
}) {
  const contentRef = useReveal<HTMLDivElement>()
  const mineColumnCount = useSyncExternalStore(subscribeMineColumns, getMineColumnCount)
  const active = sections.find(({ key }) => key === section) ?? sections[0]
  const userId = useAuth((state) => state.user?.id)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const client = useQueryClient()
  const [starting, setStarting] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [pendingSubmit, setPendingSubmit] = useState<{ id: string; title: string } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string; round: number } | null>(null)
  const [pendingDeletePaper, setPendingDeletePaper] = useState<{ key: string; title: string } | null>(null)
  const papersKey = [...practicePapersKey, userId]
  const papers = useQuery({ queryKey: papersKey, queryFn: practicePapersApi.list })
  const submitAttempt = useMutation({
    mutationFn: practicePapersApi.submit,
    onSuccess: async (_, id) => {
      const token = useAuth.getState().token
      await Promise.all([
        client.invalidateQueries({ queryKey: papersKey }),
        client.invalidateQueries({ queryKey: ['practice-attempt', userId, id], exact: true }),
        !USE_MOCK && token ? loadPractice(token).catch(() => undefined) : Promise.resolve(),
      ])
      setPendingSubmit(null)
      toast('已交卷', 'ok')
      if (isComprehensive) navigate(practiceAttemptUrl(id))
    },
    onError: (error) => toast(error instanceof Error ? error.message : '交卷失败，请重试', 'error'),
  })
  const deleteResult = useMutation({
    mutationFn: practicePapersApi.removeResult,
    onSuccess: (_, id) => {
      client.setQueryData<typeof papers.data>(papersKey, (current) =>
        current && { ...current, attempts: current.attempts.filter((attempt) => attempt.id !== id) },
      )
      client.removeQueries({ queryKey: ['practice-attempt', userId, id], exact: true })
      void client.invalidateQueries({ queryKey: papersKey })
      setPendingDelete(null)
      toast('已删除练习结果', 'ok')
    },
    onError: (error) => toast(error instanceof Error ? error.message : '删除失败，请稍后重试', 'error'),
  })
  const duplicatePaper = useMutation({
    mutationFn: practicePapersApi.duplicate,
    onSuccess: async (copy) => {
      await client.invalidateQueries({ queryKey: papersKey })
      toast('已复制试卷，可继续编辑', 'ok')
      navigate(practicePaperEditPath(copy.key))
    },
    onError: (error) => toast(error instanceof Error ? error.message : '复制失败，请稍后重试', 'error'),
  })
  const deletePaper = useMutation({
    mutationFn: practicePapersApi.remove,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: papersKey })
      setPendingDeletePaper(null)
      toast('已删除试卷', 'ok')
    },
    onError: (error) => toast(error instanceof Error ? error.message : '删除试卷失败，请稍后重试', 'error'),
  })
  const official = active.key === 'official'
  const isComprehensive = official && kind === 'comprehensive'
  const catalogQuestions = usePracticeStore((state) => state.questions)
  const comprehensiveData = useMemo(() => {
    if (!isComprehensive) return null
    const comp = catalogQuestions.filter((q) => q.type === '综合题')
    const byYear = new Map<number, number>()
    for (const q of comp) {
      if (q.year !== undefined) byYear.set(q.year, (byYear.get(q.year) ?? 0) + 1)
    }
    const years: PracticePaper[] = [...byYear.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([year, count]) => ({
        key: `comprehensive-year-${year}`,
        title: `${year} 年真题 · 综合题`,
        count,
        timeLimitMinutes: null,
        editable: false,
      }))
    const allPaper: PracticePaper = {
      key: 'comprehensive-all',
      title: '全部综合题',
      count: comp.length,
      timeLimitMinutes: null,
      editable: false,
    }
    return { all: allPaper, years }
  }, [catalogQuestions, isComprehensive])

  const all = official && !paperId ? (isComprehensive ? comprehensiveData?.all : papers.data?.all) : undefined
  const items = isComprehensive
    ? (comprehensiveData?.years ?? [])
    : (papers.data ? (official ? (papers.data.years ?? []) : (papers.data.mine ?? [])) : [])
  const detail = paperId && paperId === papers.data?.all?.key ? papers.data.all : items.find((item) => item.key === paperId)
  const query = searchText(search)
  const visible = query ? items.filter((paper) => searchText(paper.title).includes(query)) : items
  const listTitle = official ? '历年真题' : active.label
  const emptyText = query ? '没有匹配的试卷' : official ? '暂无历年真题' : '还没有保存的试卷'

  async function start(key: string) {
    if (starting) return
    setStarting(key)
    try {
      const { id } = await practicePapersApi.start(key)
      void client.invalidateQueries({ queryKey: practicePapersKey })
      navigate(practiceAttemptUrl(id))
    } catch (error) {
      toast(error instanceof Error ? error.message : '练习开启失败', 'error')
    } finally {
      setStarting(null)
    }
  }

  function renderResultActions(id: string, title: string, round: number) {
    return (
      <div className={styles.resultActions}>
        <DeleteIconButton title="删除结果" aria-label={`删除${title}第 ${round} 轮结果`}
          onClick={() => setPendingDelete({ id, title, round })} />
        <Link className="bh-btn bh-btn-ghost" to={practiceAttemptUrl(id)}>查看结果</Link>
      </div>
    )
  }

  function getPaperRounds(paper: PracticePaper) {
    const attempts = papers.data?.attempts.filter((attempt) => attempt.paperKey === paper.key) ?? []
    const inProgress = attempts.find((attempt) => attempt.submittedAt === null)
    const history = attempts.filter((attempt): attempt is typeof attempt & { submittedAt: number } => attempt.submittedAt !== null)
    return { inProgress, history }
  }

  function renderActivePaperActions(paper: PracticePaper, id: string, continueClassName: string) {
    return (
      <div className={styles.activePaperActions}>
        <button type="button" className={`bh-btn bh-btn-ghost ${styles.paperAction}`}
          onClick={() => setPendingSubmit({ id, title: paper.title })}>交卷</button>
        <Link className={continueClassName} to={practiceAttemptUrl(id)}>继续练习</Link>
      </div>
    )
  }

  function renderMineBanner(paper: PracticePaper, inProgress: PracticeAttemptSummary, history: (PracticeAttemptSummary & { submittedAt: number })[]) {
    const percent = inProgress.count > 0 ? Math.round((inProgress.done / inProgress.count) * 100) : 0
    return (
      <article key={paper.key} className={`${styles.paperContent} ${styles.mineBanner}`} data-in-progress="">
        <div className={styles.mineBannerMain}>
          <div className={styles.mineBannerInfo}>
            <div className={styles.mineBannerTitleRow}>
              <h3 className={styles.paperTitle}><Link to={practicePaperPath(paper.key)}>{paper.title}</Link></h3>
              <span className={`${styles.mineBadge} ${styles.mineBadgeGrape}`}>{paper.count} 题</span>
            </div>
            <div className={styles.mineBannerProgressRow}>
              <progress className={styles.progress} value={inProgress.done} max={inProgress.count}
                aria-label={`${paper.title}本轮答题进度`} />
              <span>已答 {inProgress.done} / {inProgress.count}（{percent}%）</span>
            </div>
          </div>
          <div className={styles.mineBannerRight}>
            {renderActivePaperActions(paper, inProgress.id, `bh-btn bh-btn-grape ${styles.paperAction}`)}
            <div className={styles.mineSecondaryActions}>
              <button type="button" className={styles.mineTextBtn} disabled={duplicatePaper.isPending}
                onClick={() => duplicatePaper.mutate(paper.key)}>复制</button>
              <button type="button" className={`${styles.mineTextBtn} ${styles.mineTextDanger}`}
                onClick={() => setPendingDeletePaper({ key: paper.key, title: paper.title })}>删除</button>
            </div>
          </div>
        </div>
        {history.length > 0 && renderMineFooter(paper, history)}
      </article>
    )
  }

  function renderMineFooter(paper: PracticePaper, history: (PracticeAttemptSummary & { submittedAt: number })[]) {
    const latest = history[0]
    if (!latest) {
      return <div className={`${styles.mineCardFooter} ${styles.mineCardFooterEmpty}`}>
        {paper.editable ? '暂无做题记录' : '暂无可查看的练习结果'}
      </div>
    }
    return (
      <details className={styles.mineCardFooter}>
        <summary className={styles.mineFooterSummary}>
          <span>最近：<strong>{latest.correct}/{latest.count} 对</strong></span>
          <span>共 {history.length} 轮 ▾</span>
        </summary>
        <div className={styles.mineRounds}>
          {history.map((attempt, index) => {
            const round = history.length - index
            return (
              <div key={attempt.id} className={styles.mineRoundRow}>
                <div className={styles.mineRoundInfo}>
                  <b>第 {round} 轮 · {attempt.correct}/{attempt.count} 对</b>
                  <ResultTime value={attempt.submittedAt} />
                </div>
                {renderResultActions(attempt.id, paper.title, round)}
              </div>
            )
          })}
        </div>
      </details>
    )
  }

  function renderMineCard(paper: PracticePaper, history: (PracticeAttemptSummary & { submittedAt: number })[]) {
    const latest = history[0]
    return (
      <article key={paper.key} className={`${styles.paperContent} ${styles.mineCard}`}>
        <div className={styles.mineCardBody}>
          <div className={styles.mineCardTop}>
            <h3 className={styles.paperTitle}><Link to={practicePaperPath(paper.key)}>{paper.title}</Link></h3>
            {latest
              ? <span className={`${styles.mineBadge} ${styles.mineBadgeMint}`}>已练 {history.length} 轮</span>
              : <span className={`${styles.mineBadge} ${styles.mineBadgeMuted}`}>{paper.editable ? '未练习' : '已练习'}</span>}
          </div>
          <p className={styles.mineCardMeta}>共 {paper.count} 题
            {paper.timeLimitMinutes !== null && ` · 限时 ${paper.timeLimitMinutes} 分钟`}
          </p>
          <div className={styles.mineCardActions}>
            {paper.editable && !latest && <Link className={`bh-btn bh-btn-grape ${styles.mineCardAction}`}
              to={practicePaperEditPath(paper.key)}>编辑</Link>}
            <button type="button" className={`bh-btn bh-btn-ghost ${styles.mineCardAction}`}
              disabled={Boolean(starting) || !paper.count} onClick={() => void start(paper.key)}>
              {starting === paper.key ? '正在开启…' : '开始练习'}
            </button>
          </div>
          <div className={styles.mineSecondaryActions}>
            <button type="button" className={styles.mineTextBtn} disabled={duplicatePaper.isPending}
              onClick={() => duplicatePaper.mutate(paper.key)}>复制一份</button>
            <button type="button" className={`${styles.mineTextBtn} ${styles.mineTextDanger}`}
              onClick={() => setPendingDeletePaper({ key: paper.key, title: paper.title })}>删除试卷</button>
          </div>
        </div>
        {renderMineFooter(paper, history)}
      </article>
    )
  }

  function renderPaper(paper: PracticePaper) {
    const { inProgress, history } = getPaperRounds(paper)
    const [latest, ...earlier] = history
    const featured = paper.key === 'all' || paper.key === 'comprehensive-all'
    const Title = featured ? 'h2' : 'h3'
    const officialKey = paper.key.replace(/^comprehensive-/, '')
    const yearPrefix = official && officialKey.startsWith('year-') ? `${officialKey.slice(5)} 年` : null
    const buttonStyle = featured || !inProgress ? 'bh-btn-ghost' : 'bh-btn-grape'
    const actionClass = `bh-btn ${buttonStyle} ${styles.paperAction}`
    const targetPath = isComprehensive ? practiceComprehensivePaperPath(officialKey) : practicePaperPath(paper.key)
    return (
      <article key={paper.key} className={featured ? styles.featured : styles.paper}
        data-reveal={featured ? 'item' : undefined} data-in-progress={inProgress ? '' : undefined}>
        <div className={styles.paperContent}>
          <div className={styles.paperHead}>
            <div className={styles.label}>
              {!paperId && <Title className={styles.paperTitle}>
                <Link to={targetPath}>
                  {yearPrefix && paper.title.startsWith(yearPrefix) ? (
                    <><span className={styles.year}>{yearPrefix}</span><span className={styles.paperKind}>{paper.title.slice(yearPrefix.length)}</span></>
                  ) : paper.title}
                </Link>
              </Title>}
              <p className={styles.paperMeta}>
                {featured ? <span className={styles.total}>{paper.count} <small>题</small></span> : <span>{paper.count} 题</span>}
                {paper.timeLimitMinutes !== null && <span>限时 {paper.timeLimitMinutes} 分钟</span>}
                {inProgress && <strong>已答 {inProgress.done} / {inProgress.count}</strong>}
              </p>
              {inProgress && inProgress.count > 0 && (
                <progress className={official && !paperId ? `${styles.progress} ${styles.officialProgress}` : styles.progress}
                  value={inProgress.done} max={inProgress.count}
                  aria-label={`${paper.title}本轮答题进度`} />
              )}
            </div>
            {inProgress ? (
              official ? renderActivePaperActions(paper, inProgress.id, actionClass) : (
                <Link className={actionClass} to={practiceAttemptUrl(inProgress.id)}>继续练习</Link>
              )
            ) : (
              <button type="button" className={actionClass} disabled={Boolean(starting) || !paper.count}
                onClick={() => void start(paper.key)}>
                {starting === paper.key ? '正在开启…' : '开始练习'}
              </button>
            )}
          </div>
          {latest && (
            <details className={styles.history}>
              <summary>历次结果（{history.length}）</summary>
              <div className={styles.latestResult}>
                <div className={styles.latestHead}>
                  <b>第 {history.length} 轮 <small className={styles.latestLabel}>最近一轮</small></b>
                  <ResultTime value={latest.submittedAt} />
                </div>
                <div className={styles.row}>
                  <ResultScore attempt={latest} />
                  {renderResultActions(latest.id, paper.title, history.length)}
                </div>
              </div>
              {earlier.length > 0 && (
                <details className={styles.earlierResults}>
                  <summary>更早的结果（{earlier.length}）</summary>
                  {earlier.map((attempt, index) => {
                    const round = earlier.length - index
                    return (
                      <details key={attempt.id} className={styles.earlierResult}>
                        <summary>第 {round} 轮 <ResultScore attempt={attempt} /></summary>
                        <div className={styles.row}>
                          <ResultTime value={attempt.submittedAt} />
                          {renderResultActions(attempt.id, paper.title, round)}
                        </div>
                      </details>
                    )
                  })}
                </details>
              )}
            </details>
          )}
        </div>
      </article>
    )
  }

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}>
      <div ref={contentRef} className="app-page-content">
        <div className="v3-page-head">
          <h1 className="flex min-w-0 items-center gap-2 v41-page-title">
            <PageTitleIcon route="/practice" />
            <span style={{ overflowWrap: 'anywhere' }}>{paperId ? detail?.title ?? '试卷详情' : active.label}</span>
          </h1>
          {paperId && <Link className="bh-btn bh-btn-ghost" to={official ? practiceOfficialPath : practiceMinePath}>返回{active.label}</Link>}
        </div>
        {!paperId && <section className={`v3-card ${toolbar.toolbar}`} aria-label="试卷筛选与操作">
          <div className={toolbar.toolbarRow}>
            <div className={toolbar.toolbarLeft}>
              <SegmentedSlider variant="gray" className={toolbar.scope} role="group" aria-label="试卷来源">
                {sections.map(({ key, label }) => (
                  <button key={key} type="button" aria-pressed={key === active.key}
                    onClick={() => {
                      if (key !== active.key) navigate(withSearch(key === 'official' ? practiceOfficialPath : practiceMinePath, searchParams))
                    }}>{label}</button>
                ))}
              </SegmentedSlider>
              {official && (
                <SegmentedSlider variant="gray" className={toolbar.scope} role="group" aria-label="官方试卷题型">
                  <button type="button" aria-pressed={kind === 'choice'}
                    onClick={() => {
                      if (kind !== 'choice') navigate(withSearch(practiceOfficialPath, searchParams))
                    }}>选择题</button>
                  <button type="button" aria-pressed={kind === 'comprehensive'}
                    onClick={() => {
                      if (kind !== 'comprehensive') navigate(withSearch(practiceOfficialComprehensivePath, searchParams))
                    }}>综合题</button>
                </SegmentedSlider>
              )}
            </div>
            <div className={toolbar.toolbarRight}>
              <SearchInput className={toolbar.search} type="search" value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="搜索试卷名称" aria-label="搜索试卷" />
              <Link className="bh-btn bh-btn-grape" to={practicePaperNewPath}>组卷</Link>
            </div>
          </div>
        </section>}
        {papers.isPending && <div className="bh-empty" role="status">正在加载试卷…</div>}
        {papers.isError && <div className="bh-empty" role="alert">
          {papers.error.message}
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void papers.refetch()}>重新加载</button>
        </div>}
        {papers.data && paperId && (
          <section className={`v3-card ${styles.paperList}`} aria-label="试卷详情">
            {detail ? <div className={styles.timeline}>{renderPaper(detail)}</div> : <div className="bh-empty" role="status">找不到这份试卷</div>}
          </section>
        )}
        {(papers.data || isComprehensive) && !paperId && (
          <section className={`v3-card ${styles.paperList}${all ? ` ${styles.split}` : ''}`} aria-label={active.label}>
            {all && renderPaper(all)}
            {official ? (
              <div className={styles.timeline} data-reveal="split">
                <h2>{listTitle}</h2>
                {visible.length > 0 ? visible.map(renderPaper) : <div className="bh-empty" role="status">{emptyText}</div>}
              </div>
            ) : (
              <div className={styles.mineSection} data-reveal="split">
                {(() => {
                  if (visible.length === 0) {
                    return <div className="bh-empty" role="status">{emptyText}</div>
                  }
                  const entries = visible.map((paper) => ({ paper, ...getPaperRounds(paper) }))
                  const activeEntries = entries.filter((entry): entry is typeof entry & { inProgress: PracticeAttemptSummary } => Boolean(entry.inProgress))
                  const restEntries = entries.filter((entry) => !entry.inProgress)
                  const columns = Array.from({ length: mineColumnCount }, (_, column) =>
                    restEntries.filter((_, index) => index % mineColumnCount === column),
                  )
                  return (
                    <>
                      {activeEntries.length > 0 && (
                        <div className={styles.mineBannerGroup}>
                          <h2>进行中</h2>
                          {activeEntries.map(({ paper, inProgress, history }) => renderMineBanner(paper, inProgress, history))}
                        </div>
                      )}
                      {activeEntries.length > 0 && restEntries.length > 0 && <hr className={styles.mineDivider} />}
                      {restEntries.length > 0 && (
                        <div className={styles.mineGrid}>
                          {columns.map((column, index) => (
                            <div key={index} className={styles.mineColumn}>
                              {column.map(({ paper, history }) => renderMineCard(paper, history))}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )
                })()}
              </div>
            )}
          </section>
        )}
        <Modal open={pendingSubmit !== null} title="确认交卷"
          onClose={() => { if (!submitAttempt.isPending) setPendingSubmit(null) }}
          footer={
            <>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={submitAttempt.isPending}
                onClick={() => setPendingSubmit(null)}>取消</button>
              <button type="button" className="bh-btn bh-btn-grape" disabled={submitAttempt.isPending || pendingSubmit === null}
                onClick={() => pendingSubmit && submitAttempt.mutate(pendingSubmit.id)}>
                {submitAttempt.isPending ? '正在交卷…' : '确认交卷'}
              </button>
            </>
          }
        >
          {pendingSubmit && <p className="bh-modal-text">交卷后，「{pendingSubmit.title}」本轮答案将锁定，结果可在历次记录中查看。</p>}
        </Modal>
        <Modal open={pendingDelete !== null} title="删除练习结果？"
          onClose={() => { if (!deleteResult.isPending) setPendingDelete(null) }}
          footer={
            <>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={deleteResult.isPending}
                onClick={() => setPendingDelete(null)}>取消</button>
              <button type="button" className="bh-btn bh-btn-grape" disabled={deleteResult.isPending || pendingDelete === null}
                onClick={() => pendingDelete && deleteResult.mutate(pendingDelete.id)}>
                {deleteResult.isPending ? '正在删除…' : '确认删除'}
              </button>
            </>
          }
        >
          {pendingDelete && <p className="bh-modal-text">
            「{pendingDelete.title}」第 {pendingDelete.round} 轮将从历次结果中移除，答题统计和错题记录会保留。
          </p>}
        </Modal>
        <Modal open={pendingDeletePaper !== null} title="删除试卷？"
          onClose={() => { if (!deletePaper.isPending) setPendingDeletePaper(null) }}
          footer={
            <>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={deletePaper.isPending}
                onClick={() => setPendingDeletePaper(null)}>取消</button>
              <button type="button" className="bh-btn bh-btn-grape" disabled={deletePaper.isPending || pendingDeletePaper === null}
                onClick={() => pendingDeletePaper && deletePaper.mutate(pendingDeletePaper.key)}>
                {deletePaper.isPending ? '正在删除…' : '确认删除'}
              </button>
            </>
          }
        >
          {pendingDeletePaper && <p className="bh-modal-text">
            确认删除「{pendingDeletePaper.title}」吗？试卷及其尚未交卷的练习进度将被移除，已产生的答题统计与错题记录仍会保留。
          </p>}
        </Modal>
      </div>
    </main>
  )
}
