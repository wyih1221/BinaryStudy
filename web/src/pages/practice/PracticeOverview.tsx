import { useState } from 'react'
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
import { toast } from '../../lib/toast'
import { practiceMinePath, practiceOfficialPath, practicePaperPath, withSearch } from '../../lib/studyRoutes'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import styles from './PracticeOverview.module.css'

const sections = [
  { key: 'official', label: '官方试卷' },
  { key: 'mine', label: '我的试卷' },
] as const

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
      <span>答对 <strong>{attempt.correct}</strong></span>
    </span>
  )
}

export function PracticeOverview({ section, paperId }: { section: string | null; paperId?: string }) {
  const contentRef = useReveal<HTMLDivElement>()
  const active = sections.find(({ key }) => key === section) ?? sections[0]
  const userId = useAuth((state) => state.user?.id)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const client = useQueryClient()
  const [starting, setStarting] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string; round: number } | null>(null)
  const papersKey = [...practicePapersKey, userId]
  const papers = useQuery({ queryKey: papersKey, queryFn: practicePapersApi.list })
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
  const official = active.key === 'official'
  const all = official && !paperId ? papers.data?.all : undefined
  const items = papers.data ? (official ? papers.data.years : papers.data.mine) : []
  const detail = paperId === papers.data?.all.key ? papers.data?.all : items.find((item) => item.key === paperId)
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

  function renderPaper(paper: PracticePaper) {
    const attempts = papers.data?.attempts.filter((attempt) => attempt.paperKey === paper.key) ?? []
    const inProgress = attempts.find((attempt) => attempt.submittedAt === null)
    const history = attempts.filter((attempt): attempt is typeof attempt & { submittedAt: number } => attempt.submittedAt !== null)
    const [latest, ...earlier] = history
    const featured = paper.key === 'all'
    const Title = featured ? 'h2' : 'h3'
    const yearPrefix = official && paper.key.startsWith('year-') ? `${paper.key.slice(5)} 年` : null
    const buttonStyle = featured || !inProgress ? 'bh-btn-ghost' : 'bh-btn-grape'
    const actionClass = `bh-btn ${buttonStyle} ${styles.paperAction}`
    return (
      <article key={paper.key} className={featured ? styles.featured : styles.paper}
        data-reveal={featured ? 'item' : undefined} data-in-progress={inProgress ? '' : undefined}>
        <div className={styles.paperContent}>
          <div className={styles.paperHead}>
            <div className={styles.label}>
              {!paperId && <Title className={styles.paperTitle}>
                <Link to={practicePaperPath(paper.key)}>
                  {yearPrefix && paper.title.startsWith(yearPrefix) ? (
                    <><span className={styles.year}>{yearPrefix}</span><span className={styles.paperKind}>{paper.title.slice(yearPrefix.length)}</span></>
                  ) : paper.title}
                </Link>
              </Title>}
              <p className={styles.paperMeta}>
                {featured ? <span className={styles.total}>{paper.count} <small>题</small></span> : <span>{paper.count} 题</span>}
                {inProgress && <strong>已答 {inProgress.done} / {inProgress.count}</strong>}
              </p>
              {inProgress && inProgress.count > 0 && (
                <progress className={styles.progress} value={inProgress.done} max={inProgress.count}
                  aria-label={`${paper.title}本轮答题进度`} />
              )}
            </div>
            {inProgress ? (
              <Link className={actionClass} to={practiceAttemptUrl(inProgress.id)}>继续练习</Link>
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
            </div>
            <div className={toolbar.toolbarRight}>
              <SearchInput className={toolbar.search} type="search" value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="搜索试卷名称" aria-label="搜索试卷" />
              <Link className="bh-btn bh-btn-grape" to="/library">去题库组卷</Link>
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
        {papers.data && !paperId && (
          <section className={`v3-card ${styles.paperList}${all ? ` ${styles.split}` : ''}`} aria-label={active.label}>
            {all && renderPaper(all)}
            <div className={official ? styles.timeline : `${styles.timeline} ${styles.mineGrid}`} data-reveal="split">
              <h2>{listTitle}</h2>
              {visible.length > 0 ? visible.map(renderPaper) : <div className="bh-empty" role="status">{emptyText}</div>}
            </div>
          </section>
        )}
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
      </div>
    </main>
  )
}
