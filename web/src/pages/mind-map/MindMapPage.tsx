import { DropdownSelect } from '../../components/DropdownSelect'
import { SearchInput } from '../../components/SearchInput'
import { Pagination, useQueryListPagination } from '../../components/Pagination'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMatch, useNavigate, useSearchParams } from 'react-router-dom'
import { mindMapMinePath, mindMapOfficialPath, withSearch } from '../../lib/studyRoutes'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Modal } from '../../components/Modal'
import { TagInput } from '../diary/TagInput'
import { DeleteIconButton } from '../../components/DeleteIconButton'
import cardIconStyles from '../../components/CardIconButton.module.css'
import {
  MINDMAP_SUBJECTS,
  mindMapApi,
  mindMapDetailQuery,
  mindMapListQuery,
  type MindMapSummary,
} from '../../api/mindmap'
import { toast } from '../../lib/toast'
import { queryClient } from '../../lib/queryClient'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import { MindMapThumbnail } from './MindMapThumbnail'
import { displayMindMapTitle } from './mindMapTitle'
import { mindMapTags, subjectLabel } from './mindMapTags'
import styles from './MindMapPage.module.css'

type ScopeFilter = 'official' | 'mine'
type SubjectFilter = typeof MINDMAP_SUBJECTS[number]

const SUBJECT_PARAM: Record<SubjectFilter, string> = {
  数据结构: 'data-structure',
  计算机组成原理: 'computer-organization',
  操作系统: 'operating-systems',
  计算机网络: 'computer-networks',
  自定义: 'other',
}

const SUBJECT_DOT_COLOR: Record<string, string> = {
  '': '#6366f1',
  数据结构: '#f43f5e',
  计算机组成原理: '#14b8a6',
  操作系统: '#eab308',
  计算机网络: '#8b5cf6',
  自定义: '#94a3b8',
}

function subjectGroup(subject: string) {
  return MINDMAP_SUBJECTS.some((value) => value === subject) ? subject : '自定义'
}

function describeMindMap(item: MindMapSummary) {
  const title = displayMindMapTitle(item)
  return { item, title, tags: mindMapTags(item, title) }
}

function filterMindMaps(items: ReturnType<typeof describeMindMap>[], scope: ScopeFilter, subject: string, keyword: string) {
  const q = keyword.trim().replace(/^#+/, '').toLocaleLowerCase()
  return items.filter(({ item, title, tags }) => {
    if (item.isOfficial !== (scope === 'official')) return false
    if (subject && subjectGroup(item.subject) !== subject) return false
    return !q || [item.title, title, item.chapter, item.subject, ...tags.map(({ tag }) => tag)]
      .some((value) => value.toLocaleLowerCase().includes(q))
  })
}

export async function preloadMindMapPage(userId: number, scope: ScopeFilter, params: URLSearchParams) {
  const maps = await queryClient.ensureQueryData(mindMapListQuery(userId))
  const subject = MINDMAP_SUBJECTS.find((value) => SUBJECT_PARAM[value] === params.get('subject')) ?? ''
  const items = filterMindMaps(maps.map(describeMindMap), scope, subject, params.get('q') ?? '')
  const rawPage = params.get('page')
  const requested = rawPage && /^\d+$/.test(rawPage) ? Math.max(1, Number(rawPage)) : 1
  // 网格挂载后才知道实际列数，覆盖当前页在各可能列数下显示的卡片。
  const maxColumns = Math.max(1, Math.floor(window.innerWidth / 250))
  const ids = new Set<number>()
  for (let columns = 1; columns <= maxColumns; columns++) {
    const size = columns * 3
    const page = Math.min(Math.max(1, Math.ceil(items.length / size)), requested)
    for (const { item } of items.slice((page - 1) * size, page * size)) ids.add(item.id)
  }
  await Promise.all([...ids].map((id) => queryClient.ensureQueryData(mindMapDetailQuery(userId, id))))
}

export function MindMapPage() {
  const contentRef = useReveal()
  const navigate = useNavigate()
  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()

  const [searchParams, setSearchParams] = useSearchParams()
  const keyword = searchParams.get('q') ?? ''
  const scope: ScopeFilter = useMatch(mindMapMinePath) ? 'mine' : 'official'
  const subjectFilter = MINDMAP_SUBJECTS.find((subject) => SUBJECT_PARAM[subject] === searchParams.get('subject')) ?? ''

  function setSubjectFilter(subject: SubjectFilter | '') {
    if (subject === subjectFilter) return
    const params = new URLSearchParams(searchParams)
    params.delete('page')
    if (subject) params.set('subject', SUBJECT_PARAM[subject])
    else params.delete('subject')
    setSearchParams(params)
  }

  function editorPath(id: number) {
    const params = new URLSearchParams(searchParams)
    if (scope === 'mine') params.set('view', 'my')
    return withSearch(`/mind-map/${id}`, params)
  }

  function setKeyword(value: string) {
    if (value === keyword) return
    const params = new URLSearchParams(searchParams)
    if (value) params.set('q', value)
    else params.delete('q')
    params.delete('page')
    setSearchParams(params, { replace: true })
  }

  const [createOpen, setCreateOpen] = useState(false)
  const [formTitle, setFormTitle] = useState('')
  const [formSubject, setFormSubject] = useState<string>('数据结构')
  const [formTags, setFormTags] = useState<string[]>([])
  const [submittingCreate, setSubmittingCreate] = useState(false)
  const [copyingId, setCopyingId] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; title: string } | null>(null)
  const [deleting, setDeleting] = useState(false)

  const listQuery = useQuery(mindMapListQuery(userId))
  const allItems = useMemo(() => (listQuery.data ?? []).map(describeMindMap), [listQuery.data])

  const tagSuggestions = useMemo(() => {
    const set = new Set<string>(['408', ...MINDMAP_SUBJECTS.map(subjectLabel)])
    for (const { item } of allItems) {
      for (const tag of item.tags ?? []) set.add(tag)
    }
    return [...set]
  }, [allItems])

  const subjectCounts = useMemo(() => {
    const scoped = allItems.filter(({ item }) => (scope === 'official' ? item.isOfficial : !item.isOfficial))
    const counts: Record<string, number> = {}
    for (const subject of MINDMAP_SUBJECTS) counts[subject] = 0
    for (const { item } of scoped) {
      const group = subjectGroup(item.subject)
      counts[group] += 1
    }
    return { total: scoped.length, bySubject: counts }
  }, [allItems, scope])

  const subjectGroupRef = useRef<HTMLDivElement>(null)
  const subjectPillRef = useRef<HTMLSpanElement>(null)

  const syncSubjectPill = useCallback((instant = false) => {
    const group = subjectGroupRef.current
    const pill = subjectPillRef.current
    const active = group?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
    if (!pill || !active) return

    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = active
    const transform = `translate3d(${offsetLeft}px, ${offsetTop}px, 0px)`
    const width = `${offsetWidth}px`
    const height = `${offsetHeight}px`
    if (pill.style.transform === transform && pill.style.width === width && pill.style.height === height) return

    const snap = instant || !pill.style.width
    if (snap) pill.style.transition = 'none'
    pill.style.transform = transform
    pill.style.width = width
    pill.style.height = height
    if (snap) {
      void pill.offsetHeight
      pill.style.transition = ''
    }
  }, [])

  useLayoutEffect(() => {
    syncSubjectPill()
  }, [subjectFilter, scope, subjectCounts, syncSubjectPill])

  useLayoutEffect(() => {
    const group = subjectGroupRef.current
    if (!group) return

    const syncLayout = () => syncSubjectPill(true)
    const observer = new ResizeObserver(syncLayout)
    observer.observe(group)
    group.querySelectorAll('button').forEach((button) => observer.observe(button))
    window.addEventListener('resize', syncLayout)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', syncLayout)
    }
  }, [syncSubjectPill])

  const filteredItems = useMemo(() => filterMindMaps(allItems, scope, subjectFilter, keyword), [allItems, keyword, scope, subjectFilter])
  const [hubGrid, setHubGrid] = useState<HTMLDivElement | null>(null)
  const [columns, setColumns] = useState<number | null>(null)

  useLayoutEffect(() => {
    if (!hubGrid) {
      setColumns(null)
      return
    }

    const measureColumns = () => {
      const tracks = getComputedStyle(hubGrid).gridTemplateColumns
      setColumns(tracks.split(' ').length)
    }
    measureColumns()
    const observer = new ResizeObserver(measureColumns)
    observer.observe(hubGrid)
    return () => observer.disconnect()
  }, [hubGrid])

  const pagination = useQueryListPagination(
    filteredItems, (columns ?? 1) * 3, searchParams, setSearchParams,
    listQuery.isSuccess && (columns !== null || filteredItems.length === 0),
  )

  function openCreateModal() {
    setFormTitle('')
    const subject = subjectFilter || '自定义'
    setFormSubject(subject)
    setFormTags([subjectLabel(subject)])
    setCreateOpen(true)
  }

  // 科目标签跟随科目：换科目时替换上一个科目标签
  function changeSubject(next: string) {
    const previous = subjectLabel(formSubject)
    setFormSubject(next)
    setFormTags((tags) => {
      const rest = tags.filter((tag) => tag !== previous)
      return [subjectLabel(next), ...rest.filter((tag) => tag !== subjectLabel(next))]
    })
  }

  async function submitCreate(event: React.FormEvent) {
    event.preventDefault()
    if (submittingCreate) return
    const title = formTitle.trim()
    if (!title) {
      toast('请填写标题', 'error')
      return
    }
    setSubmittingCreate(true)
    try {
      const { item } = await mindMapApi.create({
        title,
        subject: formSubject,
        chapter: '',
        tags: formTags,
      })
      await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      queryClient.setQueryData(['mind-map', userId, item.id], item)
      setCreateOpen(false)
      toast('已创建新导图', 'ok')
      navigate(editorPath(item.id))
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败，请重试', 'error')
    } finally {
      setSubmittingCreate(false)
    }
  }

  async function copyMap(item: MindMapSummary, title: string) {
    if (copyingId !== null) return
    setCopyingId(item.id)
    try {
      const { item: created } = await mindMapApi.create({
        title: item.isOfficial ? title : `${title}（副本）`,
        subject: item.subject,
        chapter: item.chapter,
        tags: [...new Set((item.tags ?? []).filter((tag) => tag !== '官方'))],
        sourceId: item.id,
      })
      await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      queryClient.setQueryData(['mind-map', userId, created.id], created)
      toast(item.isOfficial ? '已复制到「我的」导图' : '已复制导图', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '复制失败，请重试', 'error')
    } finally {
      setCopyingId(null)
    }
  }

  async function confirmDeleteMap() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      await mindMapApi.remove(deleteTarget.id)
      queryClient.removeQueries({ queryKey: ['mind-map', userId, deleteTarget.id] })
      await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      setDeleteTarget(null)
      toast('已删除导图', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败，请重试', 'error')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div ref={contentRef} className={`app-page-content ${styles.hubPage}`}>
        <header className="v3-page-head">
          <h1 className="v41-page-title flex items-center gap-2">
            <PageTitleIcon route="/mind-map" />{scope === 'mine' ? '我的导图' : '官方导图'}
          </h1>
          <button type="button" className="bh-btn bh-btn-grape" onClick={openCreateModal}>
            ＋ 新建导图
          </button>
        </header>

        <div className={styles.hubLayout}>
          <aside className={`v3-card ${styles.hubSide}`} aria-label="导图筛选">
            <div className={styles.sideHead}>
              <span className={styles.sideTitle}>
                导图索引
              </span>
            </div>

            <SearchInput
              aria-label="搜索导图名称或标签"
              placeholder="搜索导图或标签…"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onClear={() => setKeyword('')}
            />

            <SegmentedSlider variant="gray" className={styles.scopeDock} role="group" aria-label="导图来源筛选">
              {([
                ['official', '官方'],
                ['mine', '我的'],
              ] as const).map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  className={styles.scopeDockBtn}
                  aria-pressed={scope === value}
                  onClick={() => {
                    if (scope === value) return
                    const params = new URLSearchParams(searchParams)
                    params.delete('page')
                    navigate(withSearch(value === 'mine' ? mindMapMinePath : mindMapOfficialPath, params))
                  }}
                >
                  <span>{text}</span>
                </button>
              ))}
            </SegmentedSlider>

            <div ref={subjectGroupRef} className={styles.sideGroup} role="group" aria-label="科目筛选">
              <span ref={subjectPillRef} className={styles.sideNavPill} aria-hidden="true" />
              <span className={styles.sideLabel}>科目</span>
              <button
                type="button"
                className={styles.sideNavBtn}
                aria-pressed={subjectFilter === ''}
                data-empty={subjectCounts.total === 0 ? 'true' : undefined}
                onClick={() => setSubjectFilter('')}
              >
                <span className={styles.sideNavName}>
                  <span className={styles.sideDot} style={{ background: SUBJECT_DOT_COLOR[''] }} aria-hidden="true" />
                  <span>全部科目</span>
                </span>
                <small>{subjectCounts.total}</small>
              </button>
              {MINDMAP_SUBJECTS.map((subject) => {
                const count = subjectCounts.bySubject[subject] ?? 0
                return (
                  <button
                    key={subject}
                    type="button"
                    className={styles.sideNavBtn}
                    aria-pressed={subjectFilter === subject}
                    data-empty={count === 0 ? 'true' : undefined}
                    onClick={() => setSubjectFilter(subject)}
                  >
                    <span className={styles.sideNavName}>
                      <span className={styles.sideDot} style={{ background: SUBJECT_DOT_COLOR[subject] ?? '#9ca3af' }} aria-hidden="true" />
                      <span>{subjectLabel(subject)}</span>
                    </span>
                    <small>{count}</small>
                  </button>
                )
              })}
            </div>
          </aside>

          <div>
            <section className={`v3-card ${styles.hubMain}`} aria-label="思维导图列表">
              {listQuery.isError && !listQuery.data ? (
                <div className={styles.hubEmpty}>
                  <p role="alert">暂时无法读取导图列表</p>
                  <button type="button" className="bh-btn bh-btn-ghost mt-2" onClick={() => void listQuery.refetch()}>
                    重试
                  </button>
                </div>
              ) : listQuery.isPending ? (
                <div className={styles.hubEmpty} aria-busy="true">
                  正在读取导图…
                </div>
              ) : filteredItems.length === 0 ? (
                <div className={styles.hubEmpty}>
                  {scope === 'mine' ? '还没有自建导图，点右上角「新建导图」或复制官方 408 导图吧' : '没有匹配的导图'}
                </div>
              ) : (
                <div ref={setHubGrid} className={styles.hubGrid}>
                  {pagination.items.map(({ item, title, tags }) => {
                    const accent = SUBJECT_DOT_COLOR[subjectGroup(item.subject)] ?? '#9ca3af'
                    const visibleTags = tags.slice(0, 2)
                    const extraCount = tags.length - visibleTags.length
                    const targetPath = editorPath(item.id)
                    return (
                      <article
                        key={item.id}
                        role="link"
                        tabIndex={0}
                        aria-label={`打开导图：${title}`}
                        className={styles.hubCard}
                        onClick={() => navigate(targetPath)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            navigate(targetPath)
                          }
                        }}
                      >
                        <div className={styles.hubCardBar} style={{ background: accent }} aria-hidden="true" />
                        <div className={styles.hubCardInner}>
                          <MindMapThumbnail item={item} userId={userId} />
                          <span className={styles.hubCardTitle} title={title}>{title}</span>
                          <div className={styles.hubCardMeta}>
                            <div className={styles.hubCardTags} aria-label="导图标签" title={tags.map(({ tag }) => tag).join('、')}>
                              {visibleTags.map(({ tag, builtIn }) => (
                                <span key={tag} className={styles.hubTagChip} data-built-in={builtIn || undefined}>{tag}</span>
                              ))}
                              {extraCount > 0 && <span className={styles.hubTagOverflow}>+{extraCount}</span>}
                            </div>
                            <div className={styles.hubCardActions}>
                              <button
                                type="button"
                                className={cardIconStyles.button}
                                title="复制导图"
                                aria-label={`复制「${title}」`}
                                disabled={copyingId === item.id}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void copyMap(item, title)
                                }}
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <rect x="9" y="9" width="13" height="13" rx="2" />
                                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                                </svg>
                              </button>
                              <DeleteIconButton
                                title={item.isOfficial ? '官方 408 导图不可删除' : '删除导图'}
                                aria-label={item.isOfficial ? `官方导图「${title}」不可删除` : `删除「${title}」`}
                                disabled={item.isOfficial}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  if (!item.isOfficial) setDeleteTarget({ id: item.id, title })
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>
            <Pagination page={pagination.page} pageCount={pagination.pageCount} label="思维导图列表分页" onChange={pagination.setPage} />
          </div>
        </div>
      </div>

      <Modal
        open={createOpen}
        disablePointerDismissal
        title="新建思维导图"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setCreateOpen(false)}>
              取消
            </button>
            <button type="submit" form="mindmap-create-form" className="bh-btn bh-btn-grape" disabled={submittingCreate}>
              {submittingCreate ? '提交中…' : '创建'}
            </button>
          </>
        }
      >
        <form id="mindmap-create-form" className={styles.modalForm} onSubmit={(e) => void submitCreate(e)}>
          <div className="bh-field">
            <label htmlFor="mindmap-title-input">标题</label>
            <input
              id="mindmap-title-input"
              className="bh-input"
              maxLength={100}
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
            />
          </div>
          <div className="bh-field">
            <label htmlFor="mindmap-subject-select">科目</label>
            <DropdownSelect id="mindmap-subject-select" label="科目" className="w-full" value={formSubject}
              items={MINDMAP_SUBJECTS.map((s) => (
                ({ value: s, label: `${subjectLabel(s)}` })
              ))}
              onValueChange={(nextValue) => changeSubject(nextValue)} />
          </div>
          <div className="bh-field">
            <label>标签</label>
            <TagInput value={formTags} onChange={setFormTags} suggestions={tagSuggestions} />
          </div>
        </form>
      </Modal>

      <Modal
        open={deleteTarget !== null}
        title="删除思维导图"
        onClose={() => !deleting && setDeleteTarget(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" disabled={deleting} onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-danger" disabled={deleting} onClick={() => void confirmDeleteMap()}>
              {deleting ? '删除中…' : '确认删除'}
            </button>
          </>
        }
      >
        <p className={styles.deleteConfirmText}>
          确定要删除「{deleteTarget?.title}」吗？删除后将无法恢复。
        </p>
      </Modal>
    </main>
  )
}
