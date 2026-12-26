import { SearchInput } from '../../components/SearchInput'
import { Pagination, useQueryListPagination } from '../../components/Pagination'
import toolbar from '../../components/ListToolbar.module.css'
import { BackButton } from '../../components/BackButton'
import { DeleteIconButton } from '../../components/DeleteIconButton'
import cardIconStyles from '../../components/CardIconButton.module.css'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { useReveal } from '../../lib/useReveal'
import { hydrateMermaidBlocks } from '../../lib/mermaid'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import tagChipStyles from '../../components/TagChip.module.css'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { addMonths, format, parseISO, startOfMonth } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { useLocation, useMatch, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { notesDeletedPath, notesDraftsPath, notesMinePath } from '../../lib/studyRoutes'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'
import { DiaryCalendar } from './DiaryCalendar'
import { photoSrc } from './photoDb'
import { photoTokenIds, renderDiary } from './diaryMarkdown'
import { paperColorStyle } from './paperColor'
import {
  claimLegacyDraft,
  clearDraft,
  computeStreak,
  DRAFT_KEY,
  entryDate,
  migrateLegacyDrafts,
  moodIcons,
  QUARANTINED_DRAFT_KEY,
  readCorruptedDraftStorage,
  readDrafts,
  readQuarantinedDrafts,
  readSkipDelete,
  readUnclaimedDrafts,
  sortEntries,
  UNCLAIMED_DRAFT_KEY,
  validDiaryDay,
  writeSkipDelete,
  type CorruptedDraftStorage,
  type DiaryEntry,
  type Draft,
  type Photo,
} from './diaryStore'
import { diaryApi, diaryDetailQuery, diaryIndexQuery, toDiaryEntry, type DiaryCard, type DiaryIndexItem } from '../../api/diary'
import { importLocalDiary } from './diaryImport'
import { ApiError } from '../../api/http'
import styles from './DiaryPage.module.css'

const prompts = ['今天最有成就感的一件小事', '卡了我最久的一个问题', '明天想先做的事']
const entryTagLimit = 3
const outlineGlyphs = ['●', '○', '–', '·', '↳'] as const

type NoteRef = Pick<DiaryEntry, 'at' | 'date'>
type DeleteTarget = Pick<DiaryEntry, 'at' | 'title' | 'deleted'>

function recordDate(record: NoteRef | Draft) {
  if ('savedAt' in record) return record.date || format(record.savedAt, 'yyyy-MM-dd')
  return entryDate(record)
}

function recordId(record: NoteRef | Draft) {
  return 'savedAt' in record ? record.id : String(record.at)
}

function draftChars(draft: Draft) {
  return draft.body.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\s/g, '').length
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
  const { noteId, draftId } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedDay = searchParams.get('day')
  const day = validDiaryDay(requestedDay) ? requestedDay : null
  const invalidLink = searchParams.has('at')
  const showDrafts = useMatch(notesDraftsPath + '/:draftId?') !== null
  const showDeleted = useMatch(notesDeletedPath + '/:noteId?') !== null
  const scope = showDrafts ? 'drafts' : showDeleted ? 'deleted' : 'all'
  const scopePath = showDrafts ? notesDraftsPath : showDeleted ? notesDeletedPath : notesMinePath
  const at = noteId ?? draftId
  const viewMode = at || invalidLink ? 'read' : 'grid'
  const openedFromList = (location.state as { diaryFromList?: boolean } | null)?.diaryFromList === true

  const user = useAuth((s) => s.user)
  const userId = user?.id
  const queryClient = useQueryClient()
  const diaryQuery = useQuery(diaryIndexQuery(userId))
  const entries = diaryQuery.data ?? []
  const [drafts, setDrafts] = useState(readDrafts)
  const [unclaimedDrafts, setUnclaimedDrafts] = useState(readUnclaimedDrafts)
  const [quarantinedCount, setQuarantinedCount] = useState(() => readQuarantinedDrafts().length)
  const [corruptedStorage, setCorruptedStorage] = useState<CorruptedDraftStorage | null>(readCorruptedDraftStorage)
  const [pendingClaim, setPendingClaim] = useState<Draft | null>(null)
  const search = searchParams.get('q') ?? ''
  const tagFilter = searchParams.get('tag') ?? ''
  const [tagsOpen, setTagsOpen] = useState(false)
  const [tagsOverflow, setTagsOverflow] = useState(false)
  const tagRowRef = useRef<HTMLDivElement>(null)
  const [month, setMonth] = useState(() => startOfMonth(day ? parseISO(day) : new Date()))
  const [skipDelete, setSkipDelete] = useState(readSkipDelete)
  const [pendingDelete, setPendingDelete] = useState<DeleteTarget | null>(null)
  const [pendingDraftDelete, setPendingDraftDelete] = useState<Draft | null>(null)
  const [rememberDeleteChoice, setRememberDeleteChoice] = useState(false)
  const [preview, setPreview] = useState<Photo | null>(null)
  const readingRef = useRef<HTMLDivElement>(null)
  const outlineListRef = useRef<HTMLDivElement>(null)
  const outlineIndicatorRef = useRef<HTMLSpanElement>(null)
  const [outline, setOutline] = useState<Array<{ id: string; level: 1 | 2 | 3 | 4 | 5; text: string }>>([])
  const [activeHeadingId, setActiveHeadingId] = useState('')
  const [outlineOpen, setOutlineOpen] = useState(false)

  const today = new Date()
  const todayKey = format(today, 'yyyy-MM-dd')
  const monthKey = format(month, 'yyyy-MM')

  const draftEntries = useMemo(() => new Set(drafts.map((draft) => draft.at)), [drafts])
  const scoped = useMemo(() => showDrafts ? drafts : sortEntries(entries.filter((entry) => (
    showDeleted ? entry.deleted : !entry.deleted && !draftEntries.has(entry.at)
  ))), [entries, drafts, draftEntries, showDeleted, showDrafts])
  const daysWithEntries = new Set(scoped.map(recordDate))
  const tagCounts = new Map<string, number>()
  scoped
    .filter((entry) => !day || recordDate(entry) === day)
    .forEach((entry) => entry.tags?.forEach((item) => tagCounts.set(item, (tagCounts.get(item) ?? 0) + 1)))
  const tags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([item]) => item)
  if (tagFilter && !tags.includes(tagFilter)) tags.push(tagFilter)
  const tagKey = tags.join('\u0000')
  const tag = tags.includes(tagFilter) ? tagFilter : null
  const query = search.trim().toLocaleLowerCase()
  // 搜索是全局的：带关键词时不再受选中日期限制
  const searching = !showDrafts && query !== ''
  const matches = useQuery({
    queryKey: ['diary', userId, 'matches', query],
    queryFn: ({ signal }) => diaryApi.matches(query, signal),
    enabled: userId !== undefined && searching,
  })
  const matchedIds = useMemo(() => new Set(matches.data), [matches.data])
  const visible = scoped.filter((entry) => (!day || query || recordDate(entry) === day) &&
    (!tag || entry.tags?.includes(tag)) &&
    (!query || ('savedAt' in entry
      ? [entry.title, entry.body, entry.mood, ...entry.tags].join('\n').toLocaleLowerCase().includes(query)
      : matchedIds.has(entry.at))))
  const [columns, setColumns] = useState(() => window.matchMedia('(max-width: 640px)').matches ? 1 : 2)

  useLayoutEffect(() => {
    const narrowWall = window.matchMedia('(max-width: 640px)')
    const syncColumns = () => setColumns(narrowWall.matches ? 1 : 2)
    syncColumns()
    narrowWall.addEventListener('change', syncColumns)
    return () => narrowWall.removeEventListener('change', syncColumns)
  }, [])

  const pagination = useQueryListPagination(
    visible, columns * 3, searchParams, setSearchParams, viewMode === 'grid' &&
      (showDrafts || (diaryQuery.isSuccess && (!searching || matches.isSuccess))),
  )
  const ids = pagination.items.flatMap((entry) => 'savedAt' in entry ? [] : [entry.at])
  const needCards = viewMode === 'grid' && ids.length > 0
  const cards = useQuery({
    queryKey: ['diary', userId, 'cards', ids],
    queryFn: ({ signal }) => diaryApi.cards(ids, signal),
    enabled: userId !== undefined && needCards,
  })
  const pageItems: (Draft | (DiaryIndexItem & DiaryCard))[] = []
  for (const entry of pagination.items) {
    if ('savedAt' in entry) pageItems.push(entry)
    else {
      const card = cards.data?.find((item) => item.at === entry.at)
      if (card) pageItems.push({ ...entry, ...card })
    }
  }

  const selected = !showDrafts && !invalidLink && entries.find((entry) => String(entry.at) === at && entry.deleted === showDeleted)
  const detail = useQuery({ ...diaryDetailQuery(userId, selected ? selected.at : NaN), select: toDiaryEntry })
  const current = !at || invalidLink ? undefined : showDrafts
    ? drafts.find((entry) => entry.id === at)
    : selected ? detail.data : undefined
  const loading = diaryQuery.isPending || (searching && matches.isPending) || (needCards && cards.isPending) || (selected && detail.isPending)
  const loadError = [diaryQuery, matches, cards, detail].find((result) => result.isError && !result.data)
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

  const currentIndex = current ? visible.findIndex((entry) => recordId(entry) === at) : -1
  const canPrevEntry = currentIndex > 0
  const canNextEntry = currentIndex >= 0 && currentIndex < visible.length - 1

  useLayoutEffect(() => {
    const node = readingRef.current
    if (viewMode !== 'read' || !node || !html) {
      setOutline([])
      setActiveHeadingId('')
      return
    }
    const headings = Array.from(node.querySelectorAll('h1, h2, h3, h4, h5'))
    const items = headings.map((heading, index) => {
      const id = `diary-sec-${index}`
      heading.id = id
      const tagNum = Number(heading.tagName.slice(1))
      const level = Math.min(5, Math.max(1, tagNum)) as 1 | 2 | 3 | 4 | 5
      return { id, level, text: (heading.textContent ?? '').trim() || `第 ${index + 1} 节` }
    })
    setOutline(items)
    setActiveHeadingId(items[0]?.id ?? '')
  }, [html, viewMode, current?.at])

  useEffect(() => {
    const node = readingRef.current
    if (viewMode !== 'read' || !node || !html) return
    return hydrateMermaidBlocks(node, { diagramClass: styles.mermaidDiagram })
  }, [html, viewMode, current?.at])

  useLayoutEffect(() => {
    const list = outlineListRef.current
    const indicator = outlineIndicatorRef.current
    const active = list?.querySelector<HTMLButtonElement>('button[aria-current="true"]')
    if (!list || !indicator || !active) return

    const alignIndicator = () => {
      const { offsetTop, offsetHeight } = active
      if (!offsetHeight) {
        delete indicator.dataset.positioned
        return
      }
      const snap = !indicator.dataset.positioned
      if (snap) indicator.style.transition = 'none'
      indicator.style.transform = `translateY(${offsetTop}px)`
      indicator.style.height = `${offsetHeight}px`
      indicator.dataset.positioned = 'true'
      if (snap) {
        void indicator.offsetHeight
        indicator.style.removeProperty('transition')
      }
    }

    alignIndicator()
    const observer = new ResizeObserver(alignIndicator)
    observer.observe(list)
    list.querySelectorAll('button').forEach((row) => observer.observe(row))
    return () => observer.disconnect()
  }, [outline, activeHeadingId, outlineOpen])

  useEffect(() => setOutlineOpen(false), [at])

  function goToHeading(id: string) {
    const heading = document.getElementById(id)
    if (!heading) return
    setActiveHeadingId(id)
    if (outlineOpen) {
      setOutlineOpen(false)
      requestAnimationFrame(() => {
        heading.tabIndex = -1
        heading.focus({ preventScroll: true })
        heading.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
      return
    }
    heading.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function goAdjacent(offset: -1 | 1) {
    const next = visible[currentIndex + offset]
    if (!next) return
    const nextDate = recordDate(next)
    setMonth(startOfMonth(parseISO(nextDate)))
    openRecord(next, true)
  }
  const lastQueryError = useRef<unknown>(null)
  useEffect(() => {
    if (!diaryQuery.isError) {
      lastQueryError.current = null
      return
    }
    if (diaryQuery.error === lastQueryError.current) return
    lastQueryError.current = diaryQuery.error
    toast(diaryQuery.error instanceof ApiError ? diaryQuery.error.message : '读取笔记失败，请检查后端', 'error')
  }, [diaryQuery.isError, diaryQuery.error])

  // 第一次连后端时，把旧版本存在浏览器里的笔记搬进账号
  useEffect(() => {
    let alive = true
    importLocalDiary()
      .then((count) => {
        if (!alive || count === 0) return
        toast(`已把本地 ${count} 篇笔记导入账号`, 'ok')
        void queryClient.invalidateQueries({ queryKey: ['diary', userId] })
      })
      .catch(() => {
        if (alive) toast('本地笔记导入失败，刷新后会再试一次', 'error')
      })
    return () => { alive = false }
  }, [queryClient, userId])

  const total = entries.filter((entry) => !entry.deleted && !draftEntries.has(entry.at)).length

  // 标签折叠成一行，超出宽度才出现展开按钮
  // 进阅读页时整排标签会被卸载，ref 换成新节点后必须重新量一次，否则展开按钮回不来
  useLayoutEffect(() => {
    const node = tagRowRef.current
    if (!node || tagsOpen) return
    const measure = () => setTagsOverflow(node.scrollWidth > node.clientWidth + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [tagKey, tagsOpen, showDrafts, viewMode, current?.at])

  useEffect(() => {
    migrateLegacyDrafts()
    setDrafts(readDrafts())
    setUnclaimedDrafts(readUnclaimedDrafts())
    setQuarantinedCount(readQuarantinedDrafts().length)
    setCorruptedStorage(readCorruptedDraftStorage())
    setPendingClaim(null)
  }, [userId, showDrafts])

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== null && ![DRAFT_KEY, UNCLAIMED_DRAFT_KEY, QUARANTINED_DRAFT_KEY].includes(event.key)) return
      const nextUnclaimed = readUnclaimedDrafts()
      setDrafts(readDrafts())
      setUnclaimedDrafts(nextUnclaimed)
      setQuarantinedCount(readQuarantinedDrafts().length)
      setCorruptedStorage(readCorruptedDraftStorage())
      setPendingClaim((prev) => {
        if (!prev) return null
        const prevKey = prev.legacyKey ?? prev.id
        return nextUnclaimed.some((item) => (item.legacyKey ?? item.id) === prevKey) ? prev : null
      })
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // 浏览器前进/后退带着 day、at 回来时，日历和列表要跟着回到那一天
  const invalidDayLocation = useRef<string>()
  useEffect(() => {
    if (requestedDay !== null && !day) {
      if (invalidDayLocation.current === location.key) return
      invalidDayLocation.current = location.key
      const params = new URLSearchParams(searchParams)
      params.delete('day')
      setSearchParams(params, { replace: true, state: location.state })
      toast('日期无效，已清除日期筛选', 'error')
      return
    }
    if (!day) return
    if (format(parseISO(day), 'yyyy-MM') !== monthKey) setMonth(startOfMonth(parseISO(day)))
  }, [requestedDay, location.key]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!currentDate) return
    if (currentDate.slice(0, 7) !== monthKey) setMonth(startOfMonth(parseISO(currentDate)))
  }, [scope, current?.at, currentDate]) // eslint-disable-line react-hooks/exhaustive-deps

  function setView(next: { day?: string | null; search?: string; tag?: string; at?: null }) {
    const params = new URLSearchParams(searchParams)
    const filters = [['day', next.day], ['q', next.search], ['tag', next.tag]] as const
    for (const [key, value] of filters) {
      if (value === undefined || (params.get(key) ?? '') === (value ?? '')) continue
      if (value) params.set(key, value)
      else params.delete(key)
      params.delete('page')
    }
    if (next.at === null) {
      params.delete('at')
      params.delete('draft')
      navigate({ pathname: scopePath, search: params.toString() }, { replace: true })
      return
    }
    if (params.toString() !== searchParams.toString()) {
      setSearchParams(params, { replace: true, state: location.state })
    }
  }

  function openRecord(entry: NoteRef | Draft, replace = false) {
    const params = new URLSearchParams(searchParams)
    params.delete('at')
    params.delete('draft')
    params.delete('view')
    const pathname = 'savedAt' in entry
      ? `${notesDraftsPath}/${encodeURIComponent(entry.id)}`
      : `${showDeleted ? notesDeletedPath : '/notes'}/${entry.at}`
    navigate({ pathname, search: params.toString() }, { replace, state: { diaryFromList: !replace || openedFromList } })
  }

  function backToList() {
    if (openedFromList) navigate(-1)
    else setView({ at: null })
  }

  function writeHref(date = day ?? todayKey) {
    return `/notes/write?day=${date}`
  }

  /** 带上当前列表位置，编辑页的「返回」能回到同样的筛选和选中篇目 */
  function openEditor(path: string) {
    navigate(path, { state: { from: location.pathname + location.search, fromDiaryPage: true } })
  }

  async function setDeleted(entry: DeleteTarget, deleted: boolean) {
    try {
      if (deleted) await diaryApi.remove(entry.at)
      else await diaryApi.restore(entry.at)
    } catch (error) {
      toast(error instanceof ApiError ? error.message : '操作失败，请稍后重试', 'error')
      return false
    }
    queryClient.setQueryData<DiaryIndexItem[]>(diaryIndexQuery(userId).queryKey, (current) =>
      current?.map((item) => item.at === entry.at ? { ...item, deleted } : item),
    )
    void queryClient.invalidateQueries({ queryKey: ['diary', userId] })
    if (at === String(entry.at)) setView({ at: null })
    toast(deleted ? '已移到最近删除' : '已恢复', 'ok')
    return true
  }

  function requestDelete(entry: DeleteTarget) {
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

  function confirmClaim() {
    if (!pendingClaim) return
    const knownNoteIds = diaryQuery.isSuccess
      ? entries.filter((entry) => !entry.deleted).map((entry) => entry.at)
      : undefined
    const result = claimLegacyDraft(pendingClaim.legacyKey ?? pendingClaim.id, { knownNoteIds })
    setDrafts(readDrafts())
    setUnclaimedDrafts(readUnclaimedDrafts())
    setQuarantinedCount(readQuarantinedDrafts().length)
    setCorruptedStorage(readCorruptedDraftStorage())
    setPendingClaim(null)
    if (!result.ok) {
      toast(
        result.status === 'corrupted-storage'
          ? '本地草稿数据异常，已停止覆盖，请先导出异常数据'
          : result.status === 'not-found'
            ? '这篇旧草稿已被处理或不存在'
            : result.status === 'unauthenticated'
              ? '请先登录后再认领草稿'
              : '认领失败，请稍后重试',
        'error',
      )
      return
    }
    toast(
      result.status === 'already-claimed' ? '这篇草稿已在当前账号的草稿箱中' : '已认领到当前账号的草稿箱',
      'ok',
    )
  }

  function exportCorruptedData() {
    if (!corruptedStorage) return
    const blob = new Blob([corruptedStorage.raw], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'bh-diary-draft-corrupted.txt'
    link.click()
    URL.revokeObjectURL(url)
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
      queryClient.setQueryData<DiaryIndexItem[]>(diaryIndexQuery(userId).queryKey, (current) =>
        current?.filter((item) => item.at !== pendingDelete.at),
      )
      void queryClient.invalidateQueries({ queryKey: ['diary', userId] })
      if (at === String(pendingDelete.at)) setView({ at: null })
      toast('已永久删除笔记', 'ok')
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
    const params = new URLSearchParams(searchParams)
    params.delete('q')
    params.delete('tag')
    params.delete('page')
    params.delete('day')
    params.delete('at')
    params.delete('draft')
    params.delete('view')
    const pathname = nextScope === 'drafts' ? notesDraftsPath : nextScope === 'deleted' ? notesDeletedPath : notesMinePath
    navigate({ pathname, search: params.toString() })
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
          <h1 className={`v41-page-title ${styles.pageTitle}`}><PageTitleIcon route="/notes" />{showDrafts ? '草稿' : showDeleted ? '最近删除' : '我的笔记'}</h1>
        </header>

        <section className={`v3-card ${toolbar.toolbar}`} aria-label="笔记筛选与操作">
          <div className={toolbar.toolbarRow}>
            <div className={toolbar.toolbarLeft}>
              <SegmentedSlider variant="gray" className={toolbar.scope} role="group" aria-label="笔记列表范围">
                <button type="button" aria-pressed={scope === 'all'} onClick={() => changeScope('all')}>我的笔记</button>
                <button type="button" aria-pressed={showDeleted && !showDrafts} onClick={() => changeScope('deleted')}>最近删除</button>
                <button type="button" aria-pressed={showDrafts} onClick={() => changeScope('drafts')}>草稿</button>
              </SegmentedSlider>
            </div>
            <div className={toolbar.toolbarRight}>
              <SearchInput
                className={toolbar.search}
                type="search"
                value={search}
                onChange={(event) => {
                  const value = event.target.value
                  setView({ search: value, day: value.trim() ? null : undefined })
                }}
                placeholder="搜索标题、正文、标签或心情"
                aria-label="搜索笔记"
              />
              <button type="button" className="bh-btn bh-btn-grape" onClick={() => openEditor(writeHref())}>写笔记</button>
            </div>
          </div>
        </section>

        <div className={styles.workspace}>
          <aside className={styles.rail} data-reveal="item">
            {viewMode === 'read' && current && currentDate ? (
              <section className={`v3-card ${styles.outlineCard}`} aria-label="本文大纲目录">
                <header className={styles.outlineHead}>
                  <BackButton onClick={backToList} />
                  <span className={styles.outlineLabel}>本文大纲</span>
                  <button
                    type="button"
                    className={styles.outlineToggle}
                    aria-expanded={outlineOpen}
                    aria-controls="note-outline-content"
                    onClick={() => setOutlineOpen((open) => !open)}
                  >
                    本文大纲
                  </button>
                </header>
                <div id="note-outline-content" className={styles.outlineContent} data-open={outlineOpen}>
                  <div className={styles.outlineTitle} title={current.title || '无标题'}>{current.title || '无标题'}</div>
                  <div ref={outlineListRef} className={styles.outlineList}>
                    {activeHeadingId && <span ref={outlineIndicatorRef} className={styles.outlineIndicator} aria-hidden="true" />}
                    {outline.length > 0 ? (
                      outline.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className={styles.outlineItem}
                          data-level={item.level}
                          title={item.text}
                          aria-current={activeHeadingId === item.id ? 'true' : undefined}
                          onClick={() => goToHeading(item.id)}
                        >
                          <span className={styles.outlineGlyph} aria-hidden="true">{outlineGlyphs[item.level - 1]}</span>
                          <span className={styles.outlineText}>{item.text}</span>
                        </button>
                      ))
                    ) : (
                      <p className={styles.outlineEmpty}>本篇暂无小标题</p>
                    )}
                  </div>
                </div>
                <footer className={styles.outlineFoot}>
                  <button type="button" disabled={!canPrevEntry} onClick={() => goAdjacent(-1)}>← 上一篇</button>
                  <button type="button" disabled={!canNextEntry} onClick={() => goAdjacent(1)}>下一篇 →</button>
                </footer>
              </section>
            ) : (
              <>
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
                <dl className={`v3-card ${styles.statGrid}`} aria-label="笔记统计">
                  <div><dt>连续</dt><dd>{streak}<small>天</small></dd></div>
                  <div><dt>本月</dt><dd>{monthCount}<small>篇</small></dd></div>
                  <div><dt>累计</dt><dd>{total}<small>篇</small></dd></div>
                </dl>
                <section className={`v3-card ${styles.filterCard}`} aria-label="笔记筛选">
                  <header className={styles.listHead}>
                    <h2>{query ? '搜索结果' : day ? format(parseISO(day), 'M 月 d 日') : showDrafts ? '草稿' : showDeleted ? '最近删除' : '全部标签'}</h2>
                    <div className={styles.listHeadActions}>
                      {(day || tag || query) && (
                        <button
                          type="button"
                          className={styles.clearFilter}
                          onClick={() => setView({ day: null, tag: '', search: '' })}
                        >
                          清除筛选
                        </button>
                      )}
                      <span>{day || tag || query ? `${visible.length} 篇` : `本月 ${monthCount} 篇`}</span>
                    </div>
                  </header>

                  {tags.length > 0 ? (
                    <div className={`${styles.tagBar} ${tagsOpen ? styles.tagBarOpen : ''}`}>
                      <div className={`${styles.tagRow} ${tagsOverflow && !tagsOpen ? styles.tagFade : ''}`} role="group" aria-label="按标签筛选" ref={tagRowRef}>
                        <button type="button" aria-pressed={tag === null} onClick={() => setView({ tag: '' })}>全部</button>
                        {tags.map((item) => (
                          <button key={item} type="button" aria-pressed={tag === item} onClick={() => setView({ tag: tag === item ? '' : item })}>
                            {item}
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
                  ) : (
                    <p className={styles.emptyTags}>暂无标签</p>
                  )}
                </section>
              </>
            )}
          </aside>

          <div>
            <section className={`v3-card ${styles.stageCard}`} data-view={viewMode} aria-label={viewMode === 'read' ? '笔记阅读' : '笔记预览'}>
              {viewMode === 'grid' && (pageItems.length > 0 || (showDrafts && (corruptedStorage !== null || unclaimedDrafts.length > 0 || quarantinedCount > 0))) ? (
                <div className={showDrafts && (corruptedStorage !== null || unclaimedDrafts.length > 0 || quarantinedCount > 0) ? styles.draftGroups : undefined}>
                  {showDrafts && corruptedStorage !== null && (
                    <section className={styles.corruptedBanner} role="alert" aria-label="本机草稿数据异常">
                      <div className={styles.unclaimedMeta}>
                        <strong className={styles.unclaimedTitle}>检测到本机草稿存储异常（{corruptedStorage.key}）</strong>
                        <p className={styles.unclaimedHint}>
                          为避免误覆盖可能可恢复的内容，已暂停自动迁移和草稿写入。请先导出异常数据备份后再排查处理。
                        </p>
                      </div>
                      <button type="button" className="bh-btn bh-btn-ghost" onClick={exportCorruptedData}>导出异常数据</button>
                    </section>
                  )}
                  {showDrafts && unclaimedDrafts.length > 0 && (
                    <section className={styles.unclaimedSection} aria-label="待认领的本机草稿">
                      <header className={styles.unclaimedHead}>
                        <h2>待认领的本机草稿</h2>
                        <span>{unclaimedDrafts.length} 篇</span>
                      </header>
                      <p className={styles.unclaimedHint}>
                        这些旧版本草稿缺少账号归属信息，系统无法自动验证原始归属。认领前不会进入当前账号列表，助手也无法读取；请仅在确认标题与时间属于当前账号时认领，迁移前副本已保留在本机。
                      </p>
                      <ul className={styles.unclaimedList}>
                        {unclaimedDrafts.map((draft) => {
                          const key = draft.legacyKey ?? draft.id
                          const date = recordDate(draft)
                          const title = draft.title.trim() || '无标题'
                          const chars = draftChars(draft)
                          return (
                            <li key={key} className={styles.unclaimedItem}>
                              <div className={styles.unclaimedMeta}>
                                <div className={styles.unclaimedTitleRow}>
                                  <strong className={styles.unclaimedTitle}>{title}</strong>
                                  <span className={styles.unclaimedTime}>
                                    {date}
                                    {draft.savedAt > 0 ? ` · ${format(draft.savedAt, 'yyyy-MM-dd HH:mm')}` : ''}
                                  </span>
                                </div>
                                <p className={styles.unclaimedStats}>
                                  约 {chars} 字{draft.photos.length > 0 ? ` · 含 ${draft.photos.length} 张图` : ''}
                                </p>
                              </div>
                              <button
                                type="button"
                                className="bh-btn bh-btn-grape"
                                onClick={() => setPendingClaim(draft)}
                              >
                                认领到当前账号
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    </section>
                  )}
                  {showDrafts && quarantinedCount > 0 && (
                    <p className={styles.unclaimedHint}>
                      另有 {quarantinedCount} 条归属字段异常的本机记录已隔离保护，不会开放认领。
                    </p>
                  )}
                  {visible.length > 0 ? (
                    <div className={styles.wall} data-reveal="split" aria-label={showDrafts ? '笔记草稿卡片墙' : '笔记卡片墙'}>
                      {pageItems.map((entry, index) => {
                        const date = recordDate(entry)
                        const title = entry.title || '无标题'
                        const isLatest = pagination.offset + index === 0
                        const entryTags = entry.tags ?? []
                        const shownTags = entryTags.slice(0, entryTagLimit)
                        const excerpt = plainText('savedAt' in entry ? entry.body : entry.excerpt)
                        return (
                          <article
                            key={recordId(entry)}
                            className={styles.wallCard}
                            data-paper={entry.paper ?? 'cream'}
                            style={paperColorStyle(entry.paperColor)}
                            onClick={() => {
                              setMonth(startOfMonth(parseISO(date)))
                              openRecord(entry)
                            }}
                          >
                            <div className={styles.wallCardTop}>
                              <div className={styles.wallCardDate}>
                                {isLatest && <span className={styles.latestBadge}>最新</span>}
                                <time dateTime={date}>{format(parseISO(date), 'M/d · EEE', { locale: zhCN })}</time>
                              </div>
                              {entry.mood && (
                                <span className={styles.wallMood}>{moodIcons[entry.mood] ? `${moodIcons[entry.mood]} ` : ''}{entry.mood}</span>
                              )}
                            </div>
                            <h3 className={styles.wallCardTitle}>
                              <button type="button" className={styles.wallCardOpen} aria-label={`阅读「${title}」`}>{title}</button>
                            </h3>
                            <p className={styles.wallCardExcerpt}>{excerpt}</p>
                            <div className={styles.wallCardFoot}>
                              <div className={styles.wallTags}>
                                {shownTags.map((item) => (
                                  <span key={item} className={tagChipStyles.chip} data-tone="blue" title={item}>{item}</span>
                                ))}
                                {entryTags.length > entryTagLimit && (
                                  <span className={tagChipStyles.overflow}>+{entryTags.length - entryTagLimit}</span>
                                )}
                              </div>
                              <DeleteIconButton
                                title={showDeleted ? '永久删除' : '删除'}
                                aria-label={`${showDeleted ? '永久删除' : '删除'}「${title}」`}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  if ('savedAt' in entry) setPendingDraftDelete(entry)
                                  else requestDelete(entry)
                                }}
                              />
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  ) : (
                    <p className={styles.unclaimedEmptyOwn}>
                      {query || tag ? '没有匹配的草稿' : '当前账号暂无已归属草稿'}
                    </p>
                  )}
                </div>
              ) : current && currentDate ? (
                <article className={styles.paperInline} data-reveal="item">
                  <header className={styles.paperHead}>
                    <time dateTime={currentDate}>
                      {format(parseISO(currentDate), 'yyyy 年 M 月 d 日 · EEEE', { locale: zhCN })} {current.time}
                    </time>
                    <div className={styles.paperActions}>
                      {'savedAt' in current ? (
                        <>
                          <button type="button" className={styles.paperTextAction} onClick={() => {
                            const path = current.at === null ? writeHref(currentDate) : `/notes/write/${current.at}?day=${currentDate}`
                            openEditor(`${path}&draft=${encodeURIComponent(current.id)}`)
                          }}>继续编辑</button>
                          <button type="button" className={styles.paperTextAction} onClick={() => setPendingDraftDelete(current)}>删除草稿</button>
                        </>
                      ) : showDeleted ? (
                        <>
                          <button type="button" className={styles.paperTextAction} onClick={() => setDeleted(current, false)}>恢复</button>
                          <button type="button" className={styles.paperTextAction} onClick={() => requestDelete(current)}>永久删除</button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className={cardIconStyles.button}
                            title="编辑笔记"
                            aria-label="编辑笔记"
                            onClick={() => openEditor(`/notes/write/${current.at}`)}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
                              <path d="m15 5 4 4" />
                            </svg>
                          </button>
                          <DeleteIconButton title="删除笔记" aria-label="删除笔记" onClick={() => requestDelete(current)} />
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
                      {current.tags?.map((item) => <button key={item} type="button" className={tagChipStyles.chip} data-tone="blue" title={item} onClick={() => setView({ tag: item, at: null })}>{item}</button>)}
                    </div>
                  )}

                  {html
                    ? <div ref={readingRef} className={`${styles.md} ${styles.readingSurface}`} data-paper={current.paper ?? 'cream'} style={paperColorStyle(current.paperColor)} dangerouslySetInnerHTML={{ __html: html }} />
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
                loading && !showDrafts && !invalidLink ? <div className={styles.empty} aria-busy="true" /> : loadError && !showDrafts && !invalidLink ? (
                <div className={styles.empty} data-reveal="item">
                  <h2>暂时读不到笔记</h2>
                  <button type="button" className="bh-btn bh-btn-grape" onClick={() => void loadError.refetch()}>重试</button>
                </div>
                ) : (
                <div className={styles.empty} data-reveal="item">
                  <h2>{invalidLink ? '笔记链接无效' : at ? '这篇笔记不存在或无法查看' : query || tag ? '没有匹配的笔记' : showDrafts ? '暂无草稿' : showDeleted ? '最近删除是空的' : day ? '这天还没写' : '开始第一篇笔记'}</h2>
                  {viewMode === 'read' && <button type="button" className="bh-btn bh-btn-grape" onClick={backToList}>返回笔记列表</button>}
                  {viewMode === 'grid' && !query && !tag && scope === 'all' && (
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
                  {viewMode === 'grid' && scope === 'all' && (
                    <button type="button" className="bh-btn bh-btn-grape" onClick={() => openEditor(writeHref())}>写一篇</button>
                  )}
                </div>
                )
              )}
            </section>
            {viewMode === 'grid' && (<Pagination page={pagination.page} pageCount={pagination.pageCount} label="笔记列表分页" onChange={pagination.setPage} />)}
          </div>
        </div>
      </div>

      <Modal
        open={pendingDelete !== null}
        title={pendingDelete?.deleted ? '永久删除笔记？' : '删除笔记？'}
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
      <Modal
        open={pendingClaim !== null}
        title="确认认领本机旧草稿？"
        onClose={() => setPendingClaim(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPendingClaim(null)}>取消</button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={confirmClaim}>确认认领</button>
          </>
        }
      >
        {pendingClaim && (
          <>
            <p className="bh-modal-text">
              旧版本草稿缺少账号归属信息，系统无法自动验证原始归属。请确认「{pendingClaim.title.trim() || '无标题'}」属于{user?.username ? `账号「${user.username}」` : '当前账号'}后再认领；认领后将移入当前账号草稿箱，其他账号将不可见，迁移前副本仍保留在本机。
            </p>
            <p className={styles.claimMeta}>
              日期：{recordDate(pendingClaim)}
              {pendingClaim.savedAt > 0 ? ` · 保存于 ${format(pendingClaim.savedAt, 'yyyy-MM-dd HH:mm')}` : ''}
              {` · 约 ${draftChars(pendingClaim)} 字`}
              {pendingClaim.photos.length > 0 ? ` · 含 ${pendingClaim.photos.length} 张图` : ''}
            </p>
          </>
        )}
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
