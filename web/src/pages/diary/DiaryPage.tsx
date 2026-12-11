import { SegmentedSlider } from '../../components/SegmentedSlider'
import { useReveal } from '../../lib/useReveal'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { addMonths, format, parseISO, startOfMonth } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'
import { DiaryCalendar } from './DiaryCalendar'
import { photoSrc } from './photoDb'
import { photoTokenIds, renderDiary } from './diaryMarkdown'
import { paperColorStyle } from './paperColor'
import {
  clearDraft,
  computeStreak,
  entryDate,
  moodIcons,
  readDrafts,
  readSkipDelete,
  sortEntries,
  writeSkipDelete,
  type DiaryEntry,
  type Draft,
  type Photo,
} from './diaryStore'
import { diaryApi, diaryListQuery } from '../../api/diary'
import { importLocalDiary } from './diaryImport'
import { ApiError } from '../../api/http'
import styles from './DiaryPage.module.css'

const prompts = ['今天最有成就感的一件小事', '卡了我最久的一个问题', '明天想先做的事']
const entryTagLimit = 3

function EntryMeta({ entry }: { entry: DiaryEntry | Draft }) {
  const row = useRef<HTMLSpanElement>(null)
  const [visibleTags, setVisibleTags] = useState(0)
  const tags = entry.tags ?? []
  const shownTags = tags.slice(0, entryTagLimit)
  const shownCount = shownTags.filter((_, index) => visibleTags & (1 << index)).length
  const date = recordDate(entry)

  useLayoutEffect(() => {
    const element = row.current
    if (!element || !tags.length) return
    const more = element.lastElementChild!
    const chips = Array.from(element.querySelectorAll('[data-entry-tag]'))
    const fixed = Array.from(element.children).filter((child) => child !== more && !chips.includes(child))
    const measure = () => {
      const gap = Number.parseFloat(getComputedStyle(element).columnGap)
      const width = (chip: Element) => chip.getBoundingClientRect().width + gap
      let available = element.clientWidth - fixed.reduce((total, chip) => total + width(chip), -gap)
      if (tags.length === chips.length && chips.reduce((total, chip) => total + width(chip), 0) <= available) {
        setVisibleTags((1 << chips.length) - 1)
        return
      }
      available -= width(more)
      let mask = 0
      chips.forEach((chip, index) => {
        const needed = width(chip)
        if (needed > available) return
        available -= needed
        mask |= 1 << index
      })
      setVisibleTags(mask)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    for (const child of element.children) observer.observe(child)
    return () => observer.disconnect()
  }, [tags.length, entry.tags, date, entry.mood])

  return (
    <span ref={row} className={styles.entryMeta}>
      <time dateTime={date}>{format(parseISO(date), 'M/d')}</time>
      {entry.mood && <span className={styles.entryMood}>{moodIcons[entry.mood] ?? ''} {entry.mood}</span>}
      {shownTags.map((tag, index) => (
        <span key={tag} data-entry-tag aria-hidden={!(visibleTags & (1 << index))}>#{tag}</span>
      ))}
      {!!tags.length && <span aria-hidden={shownCount === tags.length} aria-label="更多标签">…</span>}
    </span>
  )
}

function recordDate(record: DiaryEntry | Draft) {
  if ('savedAt' in record) return record.date || format(record.savedAt, 'yyyy-MM-dd')
  return entryDate(record)
}

function recordId(record: DiaryEntry | Draft) {
  return 'savedAt' in record ? record.id : String(record.at)
}

/** 列表摘要只留文字，去掉 Markdown 符号和图片占位 */
function plainText(body: string) {
  return body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\$\$[\s\S]*?\$\$/g, '')
    .replace(/\$[^$\n]*\$/g, '')
    .replace(/^\s*(#{1,6}|[-+*]|\d+\.)\s+/gm, '')
    .replace(/[`*_~>\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function DiaryPage() {
  const contentRef = useReveal()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const day = searchParams.get('day')
  const at = searchParams.get('at')
  const view = searchParams.get('view')
  const scope = view === 'drafts' || view === 'deleted' ? view : 'all'
  const showDrafts = scope === 'drafts'
  const showDeleted = scope === 'deleted'

  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()
  const diaryQuery = useQuery(diaryListQuery(userId))
  const entries = diaryQuery.data ?? []
  const loading = diaryQuery.isPending
  const loadError = diaryQuery.isError && !diaryQuery.data
  const [drafts, setDrafts] = useState(readDrafts)
  const [search, setSearch] = useState('')
  const [tagFilter, setTagFilter] = useState('')
  const [tagsOpen, setTagsOpen] = useState(false)
  const [tagsOverflow, setTagsOverflow] = useState(false)
  const tagRowRef = useRef<HTMLDivElement>(null)
  const [month, setMonth] = useState(() => startOfMonth(day ? parseISO(day) : new Date()))
  const [skipDelete, setSkipDelete] = useState(readSkipDelete)
  const [pendingDelete, setPendingDelete] = useState<DiaryEntry | null>(null)
  const [pendingDraftDelete, setPendingDraftDelete] = useState<Draft | null>(null)
  const [rememberDeleteChoice, setRememberDeleteChoice] = useState(false)
  const [preview, setPreview] = useState<Photo | null>(null)

  const today = new Date()
  const todayKey = format(today, 'yyyy-MM-dd')
  const monthKey = format(month, 'yyyy-MM')

  const draftEntries = new Set(drafts.map((draft) => draft.at))
  const scoped = showDrafts ? drafts : sortEntries(entries.filter((entry) => (
    showDeleted ? entry.deleted : !entry.deleted && !draftEntries.has(entry.at)
  )))
  const daysWithEntries = new Set(scoped.map(recordDate))
  const tagCounts = new Map<string, number>()
  scoped
    .filter((entry) => !day || recordDate(entry) === day)
    .forEach((entry) => entry.tags?.forEach((item) => tagCounts.set(item, (tagCounts.get(item) ?? 0) + 1)))
  const tags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([item]) => item)
  if (tagFilter && !tags.includes(tagFilter)) tags.unshift(tagFilter)
  const tagKey = tags.join('\u0000')
  const tag = tags.includes(tagFilter) ? tagFilter : null
  const query = search.trim().toLocaleLowerCase()
  // 搜索是全局的：带关键词时不再受选中日期限制
  const visible = scoped.filter((entry) => (!day || query || recordDate(entry) === day) &&
    (!tag || entry.tags?.includes(tag)) &&
    [entry.title, entry.body, entry.mood, ...(entry.tags ?? [])].join('\n').toLocaleLowerCase().includes(query))
  const current = visible.find((entry) => recordId(entry) === at) ?? visible[0]
  const currentDate = current && recordDate(current)
  const currentPhotos = current?.photos
  const monthCount = scoped.filter((entry) => recordDate(entry).startsWith(monthKey)).length
  const streak = computeStreak(entries, today)
  const referencedPhotos = photoTokenIds(current?.body ?? '')
  const legacyPhotos = (current?.photos ?? []).filter((photo) => !photo.inline && !referencedPhotos.has(photo.id) && photoSrc(photo))
  const html = useMemo(
    () => renderDiary(current?.body ?? '', current?.photos ?? []),
    [current?.body, currentPhotos],
  )

  const lastQueryError = useRef<unknown>(null)
  useEffect(() => {
    if (!diaryQuery.isError) {
      lastQueryError.current = null
      return
    }
    if (diaryQuery.error === lastQueryError.current) return
    lastQueryError.current = diaryQuery.error
    toast(diaryQuery.error instanceof ApiError ? diaryQuery.error.message : '读取手账失败，请检查后端', 'error')
  }, [diaryQuery.isError, diaryQuery.error])

  // 第一次连后端时，把旧版本存在浏览器里的手账搬进账号
  useEffect(() => {
    let alive = true
    importLocalDiary()
      .then((count) => {
        if (!alive || count === 0) return
        toast(`已把本地 ${count} 篇手账导入账号`, 'ok')
        void queryClient.invalidateQueries({ queryKey: ['diary', userId] })
      })
      .catch(() => {
        if (alive) toast('本地手账导入失败，刷新后会再试一次', 'error')
      })
    return () => { alive = false }
  }, [queryClient, userId])

  const total = entries.filter((entry) => !entry.deleted && !draftEntries.has(entry.at)).length

  // 标签折叠成一行，超出宽度才出现展开按钮
  useLayoutEffect(() => {
    const node = tagRowRef.current
    if (!node || tagsOpen) return
    const measure = () => setTagsOverflow(node.scrollWidth > node.clientWidth + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [tagKey, tagsOpen, showDrafts])

  useEffect(() => {
    if (view === scope) return
    const params = new URLSearchParams(searchParams)
    params.set('view', scope)
    setSearchParams(params, { replace: true })
  }, [view, scope, searchParams, setSearchParams])

  // 浏览器前进/后退带着 day、at 回来时，日历和列表要跟着回到那一天
  useEffect(() => {
    if (!day) return
    if (format(parseISO(day), 'yyyy-MM') !== monthKey) setMonth(startOfMonth(parseISO(day)))
  }, [day]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!currentDate) return
    if (currentDate.slice(0, 7) !== monthKey) setMonth(startOfMonth(parseISO(currentDate)))
  }, [scope, current?.at, currentDate]) // eslint-disable-line react-hooks/exhaustive-deps

  function setView(next: { day?: string | null; at?: string | null }) {
    const params = new URLSearchParams(searchParams)
    if (next.day !== undefined) {
      if (next.day) params.set('day', next.day)
      else params.delete('day')
    }
    if (next.at !== undefined) {
      if (next.at) params.set('at', next.at)
      else params.delete('at')
    }
    setSearchParams(params, { replace: true })
  }

  function writeHref(date = day ?? todayKey) {
    return `/diary/write?day=${date}`
  }

  /** 带上当前列表位置，编辑页的「返回」能回到同样的筛选和选中篇目 */
  function openEditor(path: string) {
    navigate(path, { state: { from: location.pathname + location.search } })
  }

  async function setDeleted(entry: DiaryEntry, deleted: boolean) {
    try {
      if (deleted) await diaryApi.remove(entry.at)
      else await diaryApi.restore(entry.at)
    } catch (error) {
      toast(error instanceof ApiError ? error.message : '操作失败，请稍后重试', 'error')
      return false
    }
    queryClient.setQueryData<DiaryEntry[]>(diaryListQuery(userId).queryKey, (current = []) =>
      current.map((item) => item.at === entry.at ? { ...item, deleted } : item),
    )
    if (at === String(entry.at)) setView({ at: null })
    toast(deleted ? '已移到最近删除' : '已恢复', 'ok')
    return true
  }

  function requestDelete(entry: DiaryEntry) {
    if (skipDelete && !entry.deleted) {
      setDeleted(entry, true)
      return
    }
    setRememberDeleteChoice(false)
    setPendingDelete(entry)
  }

  function deleteDraft() {
    if (!pendingDraftDelete) return
    if (!clearDraft(pendingDraftDelete.id)) {
      toast('删除草稿失败，请稍后重试', 'error')
      return
    }
    setDrafts(readDrafts())
    if (at === pendingDraftDelete.id) setView({ at: null })
    setPendingDraftDelete(null)
    toast('已删除草稿', 'ok')
  }

  async function confirmDelete() {
    if (!pendingDelete) return
    if (pendingDelete.deleted) {
      try {
        await diaryApi.purge(pendingDelete.at)
      } catch (error) {
        toast(error instanceof ApiError ? error.message : '删除失败，请稍后重试', 'error')
        return
      }
      queryClient.setQueryData<DiaryEntry[]>(diaryListQuery(userId).queryKey, (current = []) =>
        current.filter((item) => item.at !== pendingDelete.at),
      )
      if (at === String(pendingDelete.at)) setView({ at: null })
      toast('已永久删除手账', 'ok')
    } else {
      if (!(await setDeleted(pendingDelete, true))) return
      if (rememberDeleteChoice) {
        setSkipDelete(true)
        writeSkipDelete(true)
      }
    }
    setPendingDelete(null)
  }

  function changeScope(nextScope: 'all' | 'deleted' | 'drafts') {
    if (scope === nextScope) return
    setTagFilter('')
    setSearch('')
    const params = new URLSearchParams(searchParams)
    params.delete('day')
    params.delete('at')
    params.set('view', nextScope)
    setSearchParams(params)
  }

  function shiftMonth(offset: number) {
    setMonth(addMonths(month, offset))
    setView({ day: null })
  }

  function jumpMonth(year: number, monthIndex: number) {
    setMonth(new Date(year, monthIndex, 1))
    setView({ day: null })
  }

  function jumpToday() {
    setMonth(startOfMonth(new Date()))
    setView({ day: todayKey, at: null })
  }

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div ref={contentRef} className={`app-page-content ${styles.page}`}>
        <header className={`v3-page-head ${styles.masthead}`}>
          <h1 className={`v41-page-title ${styles.pageTitle}`}><PageTitleIcon route="/diary" />手账</h1>
        </header>

        <section className={`v3-card ${styles.toolbar}`} aria-label="手账筛选与操作">
          <div className={styles.toolbarTop}>
            <SegmentedSlider variant="gray" className={styles.scope} role="group" aria-label="手账列表范围">
              <button type="button" aria-pressed={scope === 'all'} onClick={() => changeScope('all')}>我的手账</button>
              <button type="button" aria-pressed={showDeleted && !showDrafts} onClick={() => changeScope('deleted')}>最近删除</button>
              <button type="button" aria-pressed={showDrafts} onClick={() => changeScope('drafts')}>草稿</button>
            </SegmentedSlider>
            <dl className={styles.statChips}>
              <div><dt>连续</dt><dd>{streak}<small>天</small></dd></div>
              <div><dt>本月</dt><dd>{monthCount}<small>篇</small></dd></div>
              <div><dt>累计</dt><dd>{total}<small>篇</small></dd></div>
            </dl>
          </div>
          <div className={styles.toolbarBottom}>
            <label className={styles.search}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M21 21l-4.3-4.3" />
              </svg>
              <input
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  if (event.target.value.trim() && day) setView({ day: null })
                }}
                placeholder="搜索标题、正文、标签或心情"
                aria-label="搜索手账"
              />
            </label>
            <button type="button" className="bh-btn bh-btn-grape" onClick={() => openEditor(writeHref())}>写手账</button>
          </div>
        </section>

        <div className={styles.workspace} data-reveal="split">
          <aside className={styles.rail}>
            <DiaryCalendar
              month={month}
              today={todayKey}
              selectedDay={day}
              daysWithEntries={daysWithEntries}
              onShift={shiftMonth}
              onJumpMonth={jumpMonth}
              onToday={jumpToday}
              onSelect={(value) => setView({ day: day === value ? null : value, at: null })}
            />
            <section className={`v3-card ${styles.list}`} aria-label={showDrafts ? '手账草稿' : '手账列表'}>
              <header className={styles.listHead}>
                <h2>{query ? '搜索结果' : day ? format(parseISO(day), 'M 月 d 日') : showDrafts ? '草稿' : showDeleted ? '最近删除' : '全部记录'}</h2>
                <div className={styles.listHeadActions}>
                  {(day || tag || query) && (
                    <button
                      type="button"
                      className={styles.clearFilter}
                      onClick={() => {
                        setView({ day: null })
                        setTagFilter('')
                        setSearch('')
                      }}
                    >
                      清除筛选
                    </button>
                  )}
                  <span>{day || tag || query ? `${visible.length} 篇` : `本月 ${monthCount} 篇`}</span>
                </div>
              </header>

              {tags.length > 0 && (
                <div className={`${styles.tagBar} ${tagsOpen ? styles.tagBarOpen : ''}`}>
                  <div className={`${styles.tagRow} ${tagsOverflow && !tagsOpen ? styles.tagFade : ''}`} role="group" aria-label="按标签筛选" ref={tagRowRef}>
                    <button type="button" aria-pressed={tag === null} onClick={() => setTagFilter('')}>全部</button>
                    {tags.map((item) => (
                      <button key={item} type="button" aria-pressed={tag === item} onClick={() => setTagFilter(tag === item ? '' : item)}>
                        #{item}
                      </button>
                    ))}
                  </div>
                  {tagsOverflow && (
                    <button
                      type="button"
                      className={styles.tagToggle}
                      aria-expanded={tagsOpen}
                      aria-label={tagsOpen ? '收起标签' : '展开全部标签'}
                      onClick={() => setTagsOpen((open) => !open)}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M6 9l6 6 6-6" />
                      </svg>
                    </button>
                  )}
                </div>
              )}
              <div className={styles.entries}>
                {visible.map((entry) => (
                  <button
                    key={recordId(entry)}
                    type="button"
                    className={styles.entryButton}
                    aria-pressed={entry === current}
                    data-paper={entry.paper ?? 'cream'}
                    style={paperColorStyle(entry.paperColor)}
                    onClick={() => {
                      setMonth(startOfMonth(parseISO(recordDate(entry))))
                      setView({ at: recordId(entry) })
                    }}
                  >
                    <EntryMeta entry={entry} />
                    <strong>{entry.title || '无标题'}</strong>
                    {entry.body && <span className={styles.excerpt}>{plainText(entry.body)}</span>}
                  </button>
                ))}
                {!visible.length && (!loading || showDrafts) && (
                  <p className={styles.emptyList}>
                    {loadError && !showDrafts ? '读取失败，稍后再试' : query || tag ? '没有匹配的手账' : showDrafts ? '暂无草稿' : showDeleted ? '最近删除是空的' : '这段时间还没有记录'}
                  </p>
                )}
              </div>
            </section>
          </aside>

          {current && currentDate ? (
            <article className={`v3-card ${styles.paper}`}>
              <header className={styles.paperHead}>
                <time dateTime={currentDate}>
                  {format(parseISO(currentDate), 'yyyy 年 M 月 d 日 · EEEE', { locale: zhCN })}
                </time>
                <div className={styles.paperActions}>
                  {'savedAt' in current ? (
                    <>
                      <button type="button" onClick={() => {
                        const path = current.at === null ? writeHref(currentDate) : `/diary/write/${current.at}?day=${currentDate}`
                        openEditor(`${path}&draft=${encodeURIComponent(current.id)}`)
                      }}>继续编辑</button>
                      <button type="button" onClick={() => setPendingDraftDelete(current)}>删除草稿</button>
                    </>
                  ) : showDeleted ? (
                    <>
                      <button type="button" onClick={() => setDeleted(current, false)}>恢复</button>
                      <button type="button" onClick={() => requestDelete(current)}>永久删除</button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => openEditor(`/diary/write/${current.at}`)}>编辑</button>
                      <button type="button" onClick={() => requestDelete(current)}>删除</button>
                    </>
                  )}
                </div>
              </header>

              <h2 className={styles.paperTitle}>{current.title || '无标题'}</h2>

              {(current.mood || Boolean(current.tags?.length)) && (
                <div className={styles.chips}>
                  {current.mood && (
                    <span className={styles.moodChip}>
                      {moodIcons[current.mood] ? `${moodIcons[current.mood]} ` : ''}{current.mood}
                    </span>
                  )}
                  {current.tags?.map((item) => <button key={item} type="button" onClick={() => setTagFilter(item)}>#{item}</button>)}
                </div>
              )}

              {html
                ? <div className={`${styles.md} ${styles.readingSurface}`} data-paper={current.paper ?? 'cream'} style={paperColorStyle(current.paperColor)} dangerouslySetInnerHTML={{ __html: html }} />
                : <p className={styles.bodyEmpty}>这一篇没有写正文。</p>}

              {legacyPhotos.length > 0 && (
                <div className={styles.gallery}>
                  {legacyPhotos.map((photo) => (
                    <button key={photo.id} type="button" onClick={() => setPreview(photo)}>
                      <img loading="lazy" src={photoSrc(photo)} alt={photo.name} />
                    </button>
                  ))}
                </div>
              )}

              {!showDeleted && (
                <footer className={styles.paperFoot}>
                  {'savedAt' in current ? (
                    <span>{format(current.savedAt, 'yyyy-MM-dd HH:mm')} 保存草稿</span>
                  ) : current.createdAt ? (
                    <span>{format(parseISO(current.createdAt), 'yyyy-MM-dd HH:mm')} 记录</span>
                  ) : null}
                  {!showDrafts && <button type="button" onClick={() => openEditor(writeHref(currentDate))}>继续写这天</button>}
                </footer>
              )}
            </article>
          ) : (
            loading && !showDrafts ? <section className={`v3-card ${styles.empty}`} aria-busy="true" /> : loadError && !showDrafts ? (
            <section className={`v3-card ${styles.empty}`}>
              <h2>暂时读不到手账</h2>
              <button type="button" className="bh-btn bh-btn-grape" onClick={() => void diaryQuery.refetch()}>重试</button>
            </section>
            ) : (
            <section className={`v3-card ${styles.empty}`}>
              <h2>{query || tag ? '没有匹配的手账' : showDrafts ? '暂无草稿' : showDeleted ? '最近删除是空的' : day ? '这天还没写' : '开始第一篇手账'}</h2>
              {!query && !tag && scope === 'all' && (
                <div className={styles.prompts}>
                  {prompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => openEditor(`${writeHref()}&prompt=${encodeURIComponent(prompt)}`)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
              {scope === 'all' && (
                <button type="button" className="bh-btn bh-btn-grape" onClick={() => openEditor(writeHref())}>写一篇</button>
              )}
            </section>
            )
          )}
        </div>
      </div>

      <Modal
        open={pendingDelete !== null}
        title={pendingDelete?.deleted ? '永久删除手账？' : '删除手账？'}
        onClose={() => setPendingDelete(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPendingDelete(null)}>取消</button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={confirmDelete}>{pendingDelete?.deleted ? '永久删除' : '确认删除'}</button>
          </>
        }
      >
        <p className="bh-modal-text">
          「{pendingDelete?.title || '无标题'}」{pendingDelete?.deleted ? '及其照片将被永久删除，无法恢复。' : '会移到「最近删除」，可以在那里恢复。'}
        </p>
        {!pendingDelete?.deleted && (
          <label className={styles.deletePreference}>
            <input type="checkbox" checked={rememberDeleteChoice} onChange={(event) => setRememberDeleteChoice(event.target.checked)} />
            以后删除时不再询问
          </label>
        )}
      </Modal>
      <Modal
        open={pendingDraftDelete !== null}
        title="删除草稿？"
        onClose={() => setPendingDraftDelete(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPendingDraftDelete(null)}>取消</button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={deleteDraft}>确认删除</button>
          </>
        }
      >
        <p className="bh-modal-text">「{pendingDraftDelete?.title || '无标题'}」的草稿将被删除。</p>
      </Modal>
      <Modal open={preview !== null} title="照片预览" onClose={() => setPreview(null)}>
        {preview && (() => {
          const src = photoSrc(preview)
          return src ? <img className={styles.preview} src={src} alt={preview.name} /> : <p className="bh-modal-text">这张照片已不在本地。</p>
        })()}
      </Modal>
    </main>
  )
}
