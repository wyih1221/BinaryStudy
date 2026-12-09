import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import type MindElixir from 'mind-elixir'
import type { MindElixirData, NodeObj } from 'mind-elixir'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Modal } from '../../components/Modal'
import {
  MINDMAP_SUBJECTS,
  mindMapApi,
  mindMapDetailQuery,
  mindMapListQuery,
  type MindMapDetail,
  type MindMapSummary,
} from '../../api/mindmap'
import { toast } from '../../lib/toast'
import { useTheme } from '../../lib/theme'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import styles from './MindMapPage.module.css'

const palette = ['#8165e6', '#0eaa98', '#e7785f', '#398dec', '#cc69a1', '#c58d21']

const NODE_COLOR_PRESETS = [
  { label: '默认', bg: '', text: '' },
  { label: '淡紫', bg: '#ede9fe', text: '#4c1d95' },
  { label: '深紫', bg: '#5142ba', text: '#ffffff' },
  { label: '薄荷', bg: '#d1fae5', text: '#065f46' },
  { label: '天青', bg: '#dbeafe', text: '#1e40af' },
  { label: '暖杏', bg: '#fef3c7', text: '#92400e' },
  { label: '珊瑚', bg: '#fee2e2', text: '#991b1b' },
  { label: '玫粉', bg: '#fce7f3', text: '#9d174d' },
] as const

const LINE_COLOR_PRESETS = [
  { label: '默认', color: '' },
  { label: '藤紫', color: '#8165e6' },
  { label: '碧青', color: '#0eaa98' },
  { label: '珊瑚', color: '#e7785f' },
  { label: '晴蓝', color: '#398dec' },
  { label: '绛粉', color: '#cc69a1' },
  { label: '琥珀', color: '#c58d21' },
  { label: '墨灰', color: '#475569' },
] as const

const CANVAS_BG_PRESETS = [
  { label: '默认', color: '' },
  { label: '纯白', color: '#ffffff' },
  { label: '米纸', color: '#fdfbf7' },
  { label: '淡紫', color: '#f3f1ff' },
  { label: '浅荷', color: '#f0fdf9' },
  { label: '晴空', color: '#f0f7ff' },
  { label: '浅灰', color: '#f1f5f9' },
  { label: '夜幕', color: '#19192c' },
] as const

function contrastText(hex: string): string {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return '#1e1b4b'
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.62 ? '#1e1b4b' : '#ffffff'
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return false
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

const subjectAccent: Record<string, string> = {
  数据结构: '#6366f1',
  计算机组成原理: '#0eaa98',
  操作系统: '#e7785f',
  计算机网络: '#398dec',
  自定义: '#cc69a1',
}

type ScopeFilter = 'all' | 'official' | 'mine'

function toMarkdown(node: NodeObj, depth = 0): string {
  const prefix = depth === 0 ? '# ' : `${'  '.repeat(depth - 1)}- `
  const children = (node.children ?? []).map((child) => toMarkdown(child, depth + 1)).join('\n')
  return children ? `${prefix}${node.topic}\n${children}` : `${prefix}${node.topic}`
}

function countTreeNodes(node: NodeObj | null): number {
  if (!node) return 0
  return 1 + (node.children ?? []).reduce((sum, child) => sum + countTreeNodes(child), 0)
}

function flattenOutline(node: NodeObj | null, depth = 0, out: Array<{ node: NodeObj; depth: number }> = []) {
  if (!node) return out
  out.push({ node, depth })
  for (const child of node.children ?? []) flattenOutline(child, depth + 1, out)
  return out
}

function downloadBlob(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function formatUpdated(iso: string) {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return ''
  return format(date, 'MM-dd HH:mm')
}

export function MindMapPage() {
  const contentRef = useReveal()
  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()

  const [scope, setScope] = useState<ScopeFilter>('all')
  const [subjectFilter, setSubjectFilter] = useState('')
  const [keyword, setKeyword] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [dirty, setDirty] = useState(false)
  const [pendingLeave, setPendingLeave] = useState(false)

  const [formOpen, setFormOpen] = useState<'create' | 'rename' | null>(null)
  const [formTitle, setFormTitle] = useState('')
  const [formSubject, setFormSubject] = useState<string>('数据结构')
  const [formChapter, setFormChapter] = useState('')
  const [submittingForm, setSubmittingForm] = useState(false)

  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [forking, setForking] = useState(false)

  const listQuery = useQuery(mindMapListQuery(userId))
  const allItems = listQuery.data ?? []

  const officialCount = useMemo(() => allItems.filter((item) => item.isOfficial).length, [allItems])
  const mineCount = allItems.length - officialCount

  const subjectCounts = useMemo(() => {
    const scoped = allItems.filter((item) => {
      if (scope === 'official' && !item.isOfficial) return false
      if (scope === 'mine' && item.isOfficial) return false
      return true
    })
    const counts: Record<string, number> = {}
    for (const subject of MINDMAP_SUBJECTS) counts[subject] = 0
    for (const item of scoped) {
      counts[item.subject] = (counts[item.subject] ?? 0) + 1
    }
    return { total: scoped.length, bySubject: counts }
  }, [allItems, scope])

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLocaleLowerCase()
    return allItems.filter((item) => {
      if (scope === 'official' && !item.isOfficial) return false
      if (scope === 'mine' && item.isOfficial) return false
      if (subjectFilter && item.subject !== subjectFilter) return false
      if (!q) return true
      return [item.title, item.chapter, item.subject].some((text) => text.toLocaleLowerCase().includes(q))
    })
  }, [allItems, keyword, scope, subjectFilter])

  const detailQuery = useQuery(mindMapDetailQuery(userId, selectedId))
  const activeDetail = detailQuery.data

  function enterMap(nextId: number) {
    setDirty(false)
    setSelectedId(nextId)
  }

  function requestBack() {
    if (dirty && activeDetail && !activeDetail.isOfficial) {
      setPendingLeave(true)
      return
    }
    setDirty(false)
    setSelectedId(null)
  }

  function openCreateModal() {
    setFormTitle('')
    setFormSubject(subjectFilter || '自定义')
    setFormChapter('')
    setFormOpen('create')
  }

  function openRenameModal() {
    if (!activeDetail || activeDetail.isOfficial) return
    setFormTitle(activeDetail.title)
    setFormSubject(activeDetail.subject)
    setFormChapter(activeDetail.chapter)
    setFormOpen('rename')
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault()
    if (submittingForm) return
    const title = formTitle.trim()
    if (!title) {
      toast('请填写导图标题', 'error')
      return
    }
    setSubmittingForm(true)
    try {
      if (formOpen === 'create') {
        const { item } = await mindMapApi.create({
          title,
          subject: formSubject,
          chapter: formChapter.trim(),
        })
        await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
        queryClient.setQueryData(['mind-map', userId, item.id], item)
        setDirty(false)
        setSelectedId(item.id)
        setScope('all')
        setSubjectFilter('')
        setFormOpen(null)
        toast('已创建新导图', 'ok')
      } else if (formOpen === 'rename' && activeDetail && !activeDetail.isOfficial) {
        const { item } = await mindMapApi.update(activeDetail.id, {
          title,
          subject: formSubject,
          chapter: formChapter.trim(),
          data: activeDetail.data,
        })
        queryClient.setQueryData(['mind-map', userId, item.id], item)
        await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
        setFormOpen(null)
        toast('已更新导图信息', 'ok')
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败，请重试', 'error')
    } finally {
      setSubmittingForm(false)
    }
  }

  async function forkOfficialMap() {
    if (!activeDetail || forking) return
    setForking(true)
    try {
      const { item } = await mindMapApi.create({
        title: `${activeDetail.title}（我的笔记）`,
        subject: activeDetail.subject,
        chapter: activeDetail.chapter,
        sourceId: activeDetail.id,
      })
      await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      queryClient.setQueryData(['mind-map', userId, item.id], item)
      setDirty(false)
      setSelectedId(item.id)
      toast('已复制到我的导图，可以自由编辑并保存', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '复制失败，请重试', 'error')
    } finally {
      setForking(false)
    }
  }

  async function deleteActiveMap() {
    if (!activeDetail || activeDetail.isOfficial || deleting) return
    setDeleting(true)
    try {
      await mindMapApi.remove(activeDetail.id)
      setConfirmDelete(false)
      setDirty(false)
      setSelectedId(null)
      queryClient.removeQueries({ queryKey: ['mind-map', userId, activeDetail.id] })
      await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      toast('已删除导图', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败，请重试', 'error')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div ref={contentRef} className="app-page-content">
        {selectedId === null ? (
          <>
            <header className="v3-page-head">
              <h1 className="v41-page-title flex items-center gap-2">
                <PageTitleIcon route="/mind-map" />思维导图
              </h1>
              <button type="button" className="bh-btn bh-btn-grape" onClick={openCreateModal}>
                ＋ 新建导图
              </button>
            </header>

            <div className={styles.hubLayout}>
              <aside className={`v3-card ${styles.hubSide}`} aria-label="导图筛选">
                <input
                  className={`bh-input ${styles.hubSearch}`}
                  aria-label="搜索导图标题或章节"
                  placeholder="搜索标题或章节"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />

                <div className={styles.sideGroup} role="group" aria-label="导图来源筛选">
                  <span className={styles.sideLabel}>来源</span>
                  {([
                    ['all', '全部', allItems.length],
                    ['official', '官方 408', officialCount],
                    ['mine', '我的导图', mineCount],
                  ] as const).map(([value, text, count]) => (
                    <button
                      key={value}
                      type="button"
                      className={styles.sideNavBtn}
                      aria-pressed={scope === value}
                      onClick={() => setScope(value)}
                    >
                      <span>{text}</span>
                      <small>{count}</small>
                    </button>
                  ))}
                </div>

                <span className={styles.sideSep} aria-hidden="true" />

                <div className={styles.sideGroup} role="group" aria-label="科目筛选">
                  <span className={styles.sideLabel}>科目</span>
                  <button
                    type="button"
                    className={styles.sideNavBtn}
                    aria-pressed={subjectFilter === ''}
                    onClick={() => setSubjectFilter('')}
                  >
                    <span>全部科目</span>
                    <small>{subjectCounts.total}</small>
                  </button>
                  {MINDMAP_SUBJECTS.map((subject) => (
                    <button
                      key={subject}
                      type="button"
                      className={styles.sideNavBtn}
                      aria-pressed={subjectFilter === subject}
                      onClick={() => setSubjectFilter(subject)}
                    >
                      <span>{subject}</span>
                      <small>{subjectCounts.bySubject[subject] ?? 0}</small>
                    </button>
                  ))}
                </div>
              </aside>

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
                  <div className={styles.hubGrid}>
                {filteredItems.map((item: MindMapSummary) => {
                  const accent = subjectAccent[item.subject] ?? '#6366f1'
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={styles.hubCard}
                      onClick={() => enterMap(item.id)}
                    >
                      <div className={styles.hubThumb} style={{ '--card-accent': accent } as React.CSSProperties}>
                        <svg className={styles.thumbSvg} viewBox="0 0 180 64" aria-hidden="true">
                          <path d="M90 32 C 66 32, 62 16, 38 16 M90 32 C 66 32, 62 48, 38 48 M90 32 C 114 32, 118 16, 142 16 M90 32 C 114 32, 118 48, 142 48" stroke="currentColor" strokeWidth="1.8" fill="none" opacity=".55" />
                          <rect x="72" y="23" width="36" height="18" rx="6" fill="currentColor" opacity=".88" />
                          <rect x="16" y="10" width="24" height="12" rx="4" fill="currentColor" opacity=".28" />
                          <rect x="16" y="42" width="24" height="12" rx="4" fill="currentColor" opacity=".28" />
                          <rect x="140" y="10" width="24" height="12" rx="4" fill="currentColor" opacity=".28" />
                          <rect x="140" y="42" width="24" height="12" rx="4" fill="currentColor" opacity=".28" />
                        </svg>
                        <span className={styles.nodeCount}>{item.nodeCount} 节点</span>
                      </div>
                      <div className={styles.hubCardBody}>
                        <div className={styles.hubCardTop}>
                          <span className={styles.hubCardTitle}>{item.title}</span>
                          <span className={item.isOfficial ? styles.officialBadge : styles.mineBadge}>
                            {item.isOfficial ? '408' : '我的'}
                          </span>
                        </div>
                        <div className={styles.hubCardMeta}>
                          <span>
                            {item.subject} · {item.chapter || (item.isOfficial ? '408 官方章节' : formatUpdated(item.updatedAt))}
                          </span>
                          <span className={styles.openHint}>打开 →</span>
                        </div>
                      </div>
                    </button>
                  )
                })}
                  </div>
                )}
              </section>
            </div>
          </>
        ) : (
          <section className={`v3-card ${styles.focusShell}`} aria-label="导图编辑器">
            {activeDetail ? (
              <MapEditor
                key={activeDetail.id}
                detail={activeDetail}
                userId={userId}
                dirty={dirty}
                forking={forking}
                onBack={requestBack}
                onDirtyChange={setDirty}
                onFork={() => void forkOfficialMap()}
                onRename={openRenameModal}
                onDelete={() => setConfirmDelete(true)}
              />
            ) : detailQuery.isError ? (
              <div className={styles.focusFallback}>
                <button type="button" className={styles.backBtn} onClick={() => setSelectedId(null)}>
                  <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M15 18l-6-6 6-6" />
                  </svg>
                  <span>返回</span>
                </button>
                <div className={styles.listEmpty}>
                  <p role="alert">读取导图内容失败</p>
                  <button type="button" className="bh-btn bh-btn-ghost mt-2" onClick={() => void detailQuery.refetch()}>
                    重试
                  </button>
                </div>
              </div>
            ) : (
              <div className={styles.focusFallback}>
                <button type="button" className={styles.backBtn} onClick={() => setSelectedId(null)}>
                  <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M15 18l-6-6 6-6" />
                  </svg>
                  <span>返回</span>
                </button>
                <div className={styles.listEmpty} aria-busy="true">
                  正在载入思维导图…
                </div>
              </div>
            )}
          </section>
        )}
      </div>

      <Modal
        open={formOpen !== null}
        title={formOpen === 'rename' ? '编辑导图信息' : '新建思维导图'}
        onClose={() => setFormOpen(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setFormOpen(null)}>
              取消
            </button>
            <button type="submit" form="mindmap-meta-form" className="bh-btn bh-btn-grape" disabled={submittingForm}>
              {submittingForm ? '提交中…' : formOpen === 'rename' ? '保存信息' : '创建导图'}
            </button>
          </>
        }
      >
        <form id="mindmap-meta-form" className={styles.modalForm} onSubmit={(e) => void submitForm(e)}>
          <div className="bh-field">
            <label htmlFor="mindmap-title-input">导图标题</label>
            <input
              id="mindmap-title-input"
              className="bh-input"
              maxLength={100}
              placeholder="例如：树与二叉树错题总结"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
            />
          </div>
          <div className="bh-field">
            <label htmlFor="mindmap-subject-select">所属科目</label>
            <select
              id="mindmap-subject-select"
              className="bh-select"
              value={formSubject}
              onChange={(e) => setFormSubject(e.target.value)}
            >
              {MINDMAP_SUBJECTS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="bh-field">
            <label htmlFor="mindmap-chapter-input">章节（选填）</label>
            <input
              id="mindmap-chapter-input"
              className="bh-input"
              maxLength={64}
              placeholder="例如：第5章 树与二叉树"
              value={formChapter}
              onChange={(e) => setFormChapter(e.target.value)}
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={confirmDelete}
        title="删除思维导图"
        onClose={() => setConfirmDelete(false)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setConfirmDelete(false)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" disabled={deleting} onClick={() => void deleteActiveMap()}>
              {deleting ? '删除中…' : '确认删除'}
            </button>
          </>
        }
      >
        <p className="bh-modal-text">确定要删除「{activeDetail?.title}」吗？删除后无法恢复。</p>
      </Modal>

      <Modal
        open={pendingLeave}
        title="当前导图有未保存修改"
        onClose={() => setPendingLeave(false)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPendingLeave(false)}>
              留在这里
            </button>
            <button
              type="button"
              className="bh-btn bh-btn-grape"
              onClick={() => {
                setPendingLeave(false)
                setDirty(false)
                setSelectedId(null)
              }}
            >
              放弃修改并返回
            </button>
          </>
        }
      >
        <p className="bh-modal-text">返回导图库前请先点击「保存」，否则当前未保存的节点改动将丢失。</p>
      </Modal>
    </main>
  )
}

function MapEditor({
  detail,
  userId,
  dirty,
  forking,
  onBack,
  onDirtyChange,
  onFork,
  onRename,
  onDelete,
}: {
  detail: MindMapDetail
  userId: number | undefined
  dirty: boolean
  forking: boolean
  onBack: () => void
  onDirtyChange: (dirty: boolean) => void
  onFork: () => void
  onRename: () => void
  onDelete: () => void
}) {
  const queryClient = useQueryClient()
  const canvas = useRef<HTMLDivElement>(null)
  const instance = useRef<MindElixir>()
  const moreMenuRef = useRef<HTMLDivElement>(null)
  const applyThemeRef = useRef<(() => void) | null>(null)
  const canvasBgRef = useRef('')

  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'dirty' | 'error'>('saved')
  const [selection, setSelection] = useState({
    editable: false,
    removable: false,
    nodeCount: 0,
    hasArrow: false,
    nodeBg: '',
    lineColor: '',
  })
  const [selectedTarget, setSelectedTarget] = useState<'none' | 'node' | 'line'>('none')
  const [history, setHistory] = useState({ undo: false, redo: false })
  const [scale, setScale] = useState(100)
  const [exporting, setExporting] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [styleOpen, setStyleOpen] = useState(false)
  const [canvasBg, setCanvasBg] = useState<string>(() => {
    try {
      const parsed = JSON.parse(detail.data) as MindElixirData
      const savedBg = typeof parsed.meta?.canvasBg === 'string' ? parsed.meta.canvasBg : ''
      canvasBgRef.current = savedBg
      return savedBg
    } catch {
      return ''
    }
  })
  const [outlineRoot, setOutlineRoot] = useState<NodeObj | null>(() => {
    try {
      return (JSON.parse(detail.data) as MindElixirData).nodeData
    } catch {
      return null
    }
  })
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null)

  const readOnly = detail.isOfficial
  const outlineItems = useMemo(() => flattenOutline(outlineRoot), [outlineRoot])
  const outlineNodeCount = useMemo(() => countTreeNodes(outlineRoot), [outlineRoot])

  const saveToServer = useCallback(async () => {
    const editor = instance.current
    if (!editor || readOnly || saving) return
    setSaving(true)
    try {
      const payload = editor.getData()
      delete payload.theme
      const nextMeta: Record<string, unknown> = { ...(payload.meta ?? {}) }
      if (canvasBg) nextMeta.canvasBg = canvasBg
      else delete nextMeta.canvasBg
      payload.meta = Object.keys(nextMeta).length ? nextMeta : undefined
      const { item } = await mindMapApi.update(detail.id, {
        title: detail.title,
        subject: detail.subject,
        chapter: detail.chapter,
        data: JSON.stringify(payload),
      })
      queryClient.setQueryData(['mind-map', userId, item.id], item)
      void queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      setSaveStatus('saved')
      onDirtyChange(false)
      toast('导图已保存', 'ok')
    } catch (error) {
      setSaveStatus('error')
      toast(error instanceof Error ? error.message : '保存失败，请重试', 'error')
    } finally {
      setSaving(false)
    }
  }, [canvasBg, detail.chapter, detail.id, detail.subject, detail.title, onDirtyChange, queryClient, readOnly, saving, userId])

  useEffect(() => {
    const el = canvas.current!
    let disposed = false
    let mind: MindElixir | undefined
    let initialized = false
    let unsubscribeTheme: (() => void) | undefined

    async function init() {
      const [{ default: Editor }] = await Promise.all([import('mind-elixir'), import('mind-elixir/style.css')])
      if (disposed) return

      const theme = (dark: boolean) => {
        const base = dark ? Editor.DARK_THEME : Editor.THEME
        return {
          ...base,
          palette,
          cssVar: {
            ...base.cssVar,
            '--bgcolor': 'transparent',
            '--root-bgcolor': '#5142ba',
            '--root-color': '#fff',
            '--root-border-color': '#8c80ec',
            '--root-radius': '14px',
            '--main-radius': '10px',
            '--main-bgcolor': dark ? '#292842' : '#fff',
            '--selected': dark ? '#aaa0ff' : '#6b55dc',
            '--topic-padding': '7px 12px',
          },
        }
      }
      const effectiveDark = () => useTheme.getState().dark || (!!canvasBgRef.current && isDarkHex(canvasBgRef.current))
      const currentTheme = () => theme(effectiveDark())
      const parsed = JSON.parse(detail.data) as MindElixirData
      const initialBg = typeof parsed.meta?.canvasBg === 'string' ? parsed.meta.canvasBg : ''
      canvasBgRef.current = initialBg
      setCanvasBg(initialBg)

      const editor = new Editor({
        el,
        theme: currentTheme(),
        direction: Editor.SIDE,
        newTopicName: '新主题',
        editable: !readOnly,
        keypress: !readOnly,
        mouseSelectionButton: 2,
        selectionContainer: document.body,
        toolBar: false,
        contextMenu: false,
        allowUndo: !readOnly,
        scaleMin: 0.15,
        handleWheel(event) {
          if (!event.ctrlKey && !event.metaKey) return
          event.preventDefault()
          editor.scale(editor.scaleVal * (event.deltaY < 0 ? 1.1 : 1 / 1.1))
        },
      })
      mind = editor
      const error = await editor.init({ ...structuredClone(parsed), theme: currentTheme() })
      initialized = true
      if (disposed) {
        editor.destroy()
        return
      }
      if (error) throw error

      const updateSelection = (kind?: 'node' | 'line') => {
        const curNode = editor.currentNode
        const curArrow = editor.currentArrow
        const nodeCount = editor.currentNodes.length
        setSelection({
          editable: !readOnly && !!curNode,
          removable: !readOnly && editor.currentNodes.some((node) => node.nodeObj.id !== editor.nodeData.id),
          nodeCount,
          hasArrow: !!curArrow,
          nodeBg: curNode?.nodeObj.style?.background ?? '',
          lineColor: curArrow?.arrowObj.style?.stroke ?? curNode?.nodeObj.branchColor ?? '',
        })
        setActiveNodeId(curNode?.nodeObj.id ?? null)
        if (kind) setSelectedTarget(kind)
        else if (curArrow) setSelectedTarget('line')
        else if (nodeCount > 0) setSelectedTarget((prev) => (prev === 'line' ? 'line' : 'node'))
        else setSelectedTarget('none')
      }
      const syncOutline = () => setOutlineRoot(structuredClone(editor.getData().nodeData))
      const updateHistory = () =>
        setHistory({
          undo: !readOnly && !!editor.historyStack?.canUndo,
          redo: !readOnly && !!editor.historyStack?.canRedo,
        })
      const markDirty = () => {
        syncOutline()
        updateSelection()
        if (readOnly) return
        setSaveStatus('dirty')
        onDirtyChange(true)
      }
      const handleBranchLineClick = (event: MouseEvent) => {
        if (readOnly) return
        const target = event.target as Element | null
        const path = target?.closest('.lines path, .subLines path')
        if (!path) return
        const mainWrappers = Array.from(editor.map.querySelectorAll('.me-main > .me-wrapper'))
        let matchedTopic: ReturnType<typeof editor.findEle> | null = null
        if (path.closest('.lines')) {
          const paths = Array.from(editor.lines.querySelectorAll('path'))
          const idx = paths.indexOf(path as SVGPathElement)
          const tpc = mainWrappers[idx]?.querySelector('.me-tpc')
          if (tpc) matchedTopic = tpc as ReturnType<typeof editor.findEle>
        } else {
          const wrapper = path.closest('.me-wrapper')
          if (wrapper) {
            const topics = Array.from(wrapper.querySelectorAll('.me-tpc'))
            let bestDist = Infinity
            for (const tpc of topics) {
              const rect = tpc.getBoundingClientRect()
              const dist = Math.hypot(
                event.clientX - (rect.left + rect.width / 2),
                event.clientY - (rect.top + rect.height / 2),
              )
              if (dist < bestDist) {
                bestDist = dist
                matchedTopic = tpc as ReturnType<typeof editor.findEle>
              }
            }
          }
        }
        if (!matchedTopic) return
        editor.selectNode(matchedTopic)
        updateSelection('line')
        setStyleOpen(true)
      }

      el.addEventListener('click', handleBranchLineClick)
      editor.disposable.push(() => el.removeEventListener('click', handleBranchLineClick))
      editor.bus.addListener('operation', markDirty)
      editor.bus.addListener('selectNodes', () => updateSelection('node'))
      editor.bus.addListener('unselectNodes', () => updateSelection())
      editor.bus.addListener('selectArrow', () => {
        updateSelection('line')
        if (!readOnly) setStyleOpen(true)
      })
      editor.bus.addListener('unselectArrow', () => updateSelection())
      editor.bus.addListener('scale', (value) => setScale(Math.round(value * 100)))
      const unsubscribeHistory = editor.historyStack?.subscribe(() => {
        updateHistory()
        updateSelection()
        syncOutline()
      })
      if (unsubscribeHistory) editor.disposable.push(unsubscribeHistory)
      unsubscribeTheme = useTheme.subscribe((state, previous) => {
        if (state.dark !== previous.dark) editor.changeTheme(currentTheme())
      })
      applyThemeRef.current = () => editor.changeTheme(currentTheme())
      instance.current = editor
      editor.clearHistory?.()
      syncOutline()
      const needsFit =
        editor.nodes.offsetWidth > editor.container.offsetWidth * 0.92 ||
        editor.nodes.offsetHeight > editor.container.offsetHeight * 0.92
      if (needsFit) editor.scaleFit()
      else editor.toCenter()
      if (el.clientWidth < 500 && editor.scaleVal < 0.65) {
        editor.scale(0.65)
        editor.toCenter()
      }
      setScale(Math.round(editor.scaleVal * 100))
      setReady(true)
    }

    void init().catch(() => {
      if (!disposed) setFailed(true)
    })
    return () => {
      disposed = true
      instance.current = undefined
      applyThemeRef.current = null
      unsubscribeTheme?.()
      if (initialized) mind?.destroy()
      else el.innerHTML = ''
    }
  }, [detail.data, detail.id, onDirtyChange, readOnly])

  useEffect(() => {
    if (readOnly) return
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 's') {
        event.preventDefault()
        void saveToServer()
        return
      }
      if (key !== 'z' && key !== 'y') return
      if (isEditableElement(event.target)) return
      const editor = instance.current
      if (!editor) return
      event.preventDefault()
      // MindElixir's own container keydown listener already handles Ctrl+Z/Y when focus is inside canvas
      if (event.target instanceof Node && canvas.current?.contains(event.target)) return
      if (key === 'z' && !event.shiftKey) editor.undo()
      else editor.redo()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [readOnly, saveToServer])

  useEffect(() => {
    if (!menuOpen) return
    function onPointerDown(event: PointerEvent) {
      if (!moreMenuRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  function focusNode(nodeId: string) {
    const editor = instance.current
    if (!editor) return
    const ele = editor.findEle(nodeId)
    if (!ele) return
    editor.selectNode(ele)
    editor.scrollIntoView(ele, true)
    setActiveNodeId(nodeId)
  }

  function applyNodeColor(bg: string, text?: string) {
    const editor = instance.current
    if (!editor || readOnly || editor.currentNodes.length === 0) return
    const nextText = bg ? text ?? contrastText(bg) : ''
    for (const tpc of editor.currentNodes) {
      void editor.reshapeNode(tpc, { style: { background: bg, color: nextText } })
    }
  }

  function applyLineColor(color: string) {
    const editor = instance.current
    if (!editor || readOnly) return
    if (editor.currentArrow) {
      editor.reshapeArrow(editor.currentArrow.arrowObj, {
        style: { stroke: color || '#8165e6' },
      })
      return
    }
    if (editor.currentNodes.length === 0) return
    const nonRoot = editor.currentNodes.filter((n) => n.nodeObj.id !== editor.nodeData.id)
    const targets =
      nonRoot.length > 0
        ? nonRoot
        : (editor.nodeData.children ?? [])
            .map((child) => editor.findEle(child.id))
            .filter((el): el is NonNullable<typeof el> => Boolean(el))
    for (const tpc of targets) {
      void editor.reshapeNode(tpc, { branchColor: color || undefined })
    }
  }

  function applyCanvasBg(color: string) {
    if (readOnly) return
    canvasBgRef.current = color
    setCanvasBg(color)
    const editor = instance.current
    if (editor) {
      const nextMeta: Record<string, unknown> = { ...(editor.meta ?? {}) }
      if (color) nextMeta.canvasBg = color
      else delete nextMeta.canvasBg
      editor.meta = Object.keys(nextMeta).length ? nextMeta : undefined
    }
    applyThemeRef.current?.()
    setSaveStatus('dirty')
    onDirtyChange(true)
  }

  function addChild() {
    const editor = instance.current
    if (editor && !readOnly) void editor.addChild(editor.currentNode ?? editor.findEle(editor.nodeData.id))
  }

  function removeNodes() {
    const editor = instance.current
    if (editor && !readOnly) {
      void editor.removeNodes(editor.currentNodes.filter((node) => node.nodeObj.id !== editor.nodeData.id))
    }
  }

  async function exportPng() {
    const editor = instance.current
    if (!editor) return
    setMenuOpen(false)
    setExporting(true)
    try {
      const { downloadImage } = await import('@mind-elixir/export-mindmap')
      if (instance.current === editor) await downloadImage(editor, 'png')
    } catch {
      toast('导出 PNG 失败，请重试', 'error')
    } finally {
      setExporting(false)
    }
  }

  function exportJson() {
    const editor = instance.current
    if (!editor) return
    setMenuOpen(false)
    const payload = editor.getData()
    delete payload.theme
    downloadBlob(`${detail.title}.json`, JSON.stringify(payload, null, 2), 'application/json')
  }

  function exportMarkdown() {
    const editor = instance.current
    if (!editor) return
    setMenuOpen(false)
    downloadBlob(`${detail.title}.md`, toMarkdown(editor.getData().nodeData), 'text/markdown;charset=utf-8')
  }

  return (
    <div className={styles.focusWrap} data-outline={outlineOpen || undefined}>
      <div className={styles.focusTop}>
        <div className={styles.floatLeft}>
          <button type="button" className={styles.backBtn} onClick={onBack}>
            <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            <span>返回</span>
          </button>
          <h1 className={styles.focusTitle}>{detail.title}</h1>
          <span className={readOnly ? styles.officialBadge : styles.mineBadge}>
            {readOnly ? '408' : '我的'}
          </span>
        </div>

        <div className={styles.floatRight}>
          <button
            type="button"
            className={styles.outlineBtn}
            aria-pressed={outlineOpen}
            aria-controls="mindmap-outline-panel"
            onClick={() => setOutlineOpen((open) => !open)}
          >
            <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
              <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
            </svg>
            <span>大纲</span>
          </button>

          {readOnly ? (
            <button type="button" className="bh-btn bh-btn-grape" disabled={forking} onClick={onFork}>
              {forking ? '复制中…' : '复制为我的导图'}
            </button>
          ) : (
            <button
              type="button"
              className="bh-btn bh-btn-grape"
              disabled={!ready || saving}
              title={saveStatus === 'error' ? '上次保存失败，点击重试' : dirty ? '有未保存修改 (Ctrl/Cmd + S)' : '已保存'}
              onClick={() => void saveToServer()}
            >
              {saving ? '保存中…' : dirty ? '保存*' : '保存'}
            </button>
          )}

          <div className={styles.exportWrap} ref={moreMenuRef}>
            <button
              type="button"
              className={styles.moreBtn}
              aria-label="更多操作"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              disabled={exporting}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
                <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
                <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
              </svg>
            </button>
            {menuOpen && (
              <div className={styles.exportMenu} role="menu" aria-label="导图操作">
                {!readOnly && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onRename()
                    }}
                  >
                    重命名导图
                  </button>
                )}
                <button type="button" role="menuitem" disabled={!ready || exporting} onClick={() => void exportPng()}>
                  导出 PNG 图片
                </button>
                <button type="button" role="menuitem" disabled={!ready || exporting} onClick={exportMarkdown}>
                  导出 Markdown
                </button>
                <button type="button" role="menuitem" disabled={!ready || exporting} onClick={exportJson}>
                  导出 JSON
                </button>
                {!readOnly && (
                  <>
                    <span className={styles.menuSep} aria-hidden="true" />
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuDanger}
                      onClick={() => {
                        setMenuOpen(false)
                        onDelete()
                      }}
                    >
                      删除导图
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className={`${styles.stageBody} ${outlineOpen ? styles.withOutline : ''}`}>
        <div
          className={styles.stage}
          data-custom-dark={canvasBg && isDarkHex(canvasBg) ? 'true' : undefined}
          style={canvasBg ? ({ '--map-bg': canvasBg } as React.CSSProperties) : undefined}
        >
          <div
            ref={canvas}
            className={styles.canvas}
            aria-label="思维导图画布"
            onContextMenu={(e) => e.preventDefault()}
          />
          {failed && (
            <div className={styles.message}>
              <p role="alert">导图打开失败，请刷新重试</p>
            </div>
          )}

          {!readOnly ? (
            <>
              <div className={styles.vRail} role="group" aria-label="编辑节点">
                <button
                  type="button"
                  className={`${styles.vRailBtn} ${styles.vRailPrimary}`}
                  title="添加子节点"
                  aria-label="添加子节点"
                  disabled={!ready}
                  onClick={addChild}
                >
                  ＋
                </button>
                <button
                  type="button"
                  className={styles.vRailBtn}
                  title="编辑节点"
                  aria-label="编辑节点"
                  disabled={!selection.editable}
                  onClick={() => void instance.current?.beginEdit()}
                >
                  ✎
                </button>
                <button
                  type="button"
                  className={styles.vRailBtn}
                  title="删除节点"
                  aria-label="删除节点"
                  disabled={!selection.removable}
                  onClick={removeNodes}
                >
                  ⌫
                </button>
                <span className={styles.vRailSep} aria-hidden="true" />
                <button
                  type="button"
                  className={styles.vRailBtn}
                  title="撤销 (Ctrl+Z)"
                  aria-label="撤销"
                  disabled={!history.undo}
                  onClick={() => instance.current?.undo()}
                >
                  ↶
                </button>
                <button
                  type="button"
                  className={styles.vRailBtn}
                  title="重做 (Ctrl+Y)"
                  aria-label="重做"
                  disabled={!history.redo}
                  onClick={() => instance.current?.redo()}
                >
                  ↷
                </button>
                <span className={styles.vRailSep} aria-hidden="true" />
                <button
                  type="button"
                  className={`${styles.vRailBtn} ${styleOpen ? styles.vRailActive : ''}`}
                  title="节点颜色 / 连线颜色 / 画布背景"
                  aria-label="外观与配色"
                  aria-pressed={styleOpen}
                  disabled={!ready}
                  onClick={() => setStyleOpen((open) => !open)}
                >
                  <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 3a9 9 0 0 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h4.5A4.5 4.5 0 0 0 12 3Z" />
                    <circle cx="7.5" cy="10.5" r="1" fill="currentColor" stroke="none" />
                    <circle cx="10.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
                    <circle cx="15.5" cy="8.5" r="1" fill="currentColor" stroke="none" />
                  </svg>
                </button>
              </div>

              {styleOpen && (
                <div className={styles.stylePanel} role="region" aria-label="外观与配色">
                  <div className={styles.stylePanelHead}>
                    <b>外观配色</b>
                    <div className={styles.outlineHeadRight}>
                      <small>
                        {selectedTarget === 'line'
                          ? '已选连线'
                          : selection.nodeCount > 0
                            ? `已选 ${selection.nodeCount} 节点`
                            : '画布背景'}
                      </small>
                      <button
                        type="button"
                        className={styles.outlineClose}
                        aria-label="关闭配色面板"
                        onClick={() => setStyleOpen(false)}
                      >
                        ×
                      </button>
                    </div>
                  </div>

                  <div className={styles.styleGroup}>
                    <div className={styles.styleGroupHead}>
                      <span>节点颜色</span>
                      {selection.nodeCount === 0 && <small>请先选中节点</small>}
                    </div>
                    <div className={styles.swatchRow}>
                      {NODE_COLOR_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          className={`${styles.swatchBtn} ${!preset.bg ? styles.swatchReset : ''}`}
                          title={preset.label}
                          aria-label={`节点颜色：${preset.label}`}
                          disabled={selection.nodeCount === 0}
                          aria-pressed={selection.nodeCount > 0 && selection.nodeBg === preset.bg}
                          style={preset.bg ? { background: preset.bg } : undefined}
                          onClick={() => applyNodeColor(preset.bg, preset.text)}
                        >
                          {!preset.bg ? '∅' : ''}
                        </button>
                      ))}
                      <label
                        className={`${styles.swatchPicker} ${selection.nodeCount === 0 ? styles.swatchDisabled : ''}`}
                        title="自定义节点颜色"
                      >
                        <span>＋</span>
                        <input
                          type="color"
                          aria-label="自定义节点颜色"
                          disabled={selection.nodeCount === 0}
                          value={selection.nodeBg.startsWith('#') ? selection.nodeBg : '#ede9fe'}
                          onChange={(e) => applyNodeColor(e.target.value)}
                        />
                      </label>
                    </div>
                  </div>

                  <div className={styles.styleGroup}>
                    <div className={styles.styleGroupHead}>
                      <span>连线颜色</span>
                      {selection.nodeCount === 0 && !selection.hasArrow && <small>点击节点或连线</small>}
                    </div>
                    <div className={styles.swatchRow}>
                      {LINE_COLOR_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          className={`${styles.swatchBtn} ${!preset.color ? styles.swatchReset : ''}`}
                          title={preset.label}
                          aria-label={`连线颜色：${preset.label}`}
                          disabled={selection.nodeCount === 0 && !selection.hasArrow}
                          aria-pressed={(selection.nodeCount > 0 || selection.hasArrow) && selection.lineColor === preset.color}
                          style={preset.color ? { background: preset.color } : undefined}
                          onClick={() => applyLineColor(preset.color)}
                        >
                          {!preset.color ? '∅' : ''}
                        </button>
                      ))}
                      <label
                        className={`${styles.swatchPicker} ${selection.nodeCount === 0 && !selection.hasArrow ? styles.swatchDisabled : ''}`}
                        title="自定义连线颜色"
                      >
                        <span>＋</span>
                        <input
                          type="color"
                          aria-label="自定义连线颜色"
                          disabled={selection.nodeCount === 0 && !selection.hasArrow}
                          value={selection.lineColor.startsWith('#') ? selection.lineColor : '#8165e6'}
                          onChange={(e) => applyLineColor(e.target.value)}
                        />
                      </label>
                    </div>
                  </div>

                  <div className={styles.styleGroup}>
                    <div className={styles.styleGroupHead}>
                      <span>画布背景</span>
                    </div>
                    <div className={styles.swatchRow}>
                      {CANVAS_BG_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          className={`${styles.swatchBtn} ${!preset.color ? styles.swatchReset : ''}`}
                          title={preset.label}
                          aria-label={`画布背景：${preset.label}`}
                          aria-pressed={canvasBg === preset.color}
                          style={preset.color ? { background: preset.color } : undefined}
                          onClick={() => applyCanvasBg(preset.color)}
                        >
                          {!preset.color ? '∅' : ''}
                        </button>
                      ))}
                      <label className={styles.swatchPicker} title="自定义画布背景色">
                        <span>＋</span>
                        <input
                          type="color"
                          aria-label="自定义画布背景色"
                          value={canvasBg.startsWith('#') ? canvasBg : '#f8f7fe'}
                          onChange={(e) => applyCanvasBg(e.target.value)}
                        />
                      </label>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className={styles.readOnlyHint}>
              官方 408 章节导图（只读）· 点击右上「复制为我的导图」即可自由编辑
            </div>
          )}

          {!readOnly && (
            <div className={styles.shortcutHint}>左键拖动画布 · 右键框选 · 双击编辑 · Ctrl+Z 撤销 · Ctrl+S 保存</div>
          )}

          <div className={styles.zoom} role="group" aria-label="画布缩放">
            <button
              type="button"
              className={styles.zoomBtn}
              aria-label="缩小"
              disabled={!ready}
              onClick={() => {
                const editor = instance.current
                if (editor) editor.scale(editor.scaleVal / 1.2)
              }}
            >
              −
            </button>
            <span>{scale}%</span>
            <button
              type="button"
              className={styles.zoomBtn}
              aria-label="放大"
              disabled={!ready}
              onClick={() => {
                const editor = instance.current
                if (editor) editor.scale(editor.scaleVal * 1.2)
              }}
            >
              ＋
            </button>
            <button
              type="button"
              className={`${styles.zoomBtn} ${styles.zoomFit}`}
              disabled={!ready}
              onClick={() => instance.current?.scaleFit()}
            >
              适应画布
            </button>
          </div>
        </div>

        <aside
          id="mindmap-outline-panel"
          className={styles.outlineDrawer}
          aria-label="导图大纲"
          aria-hidden={!outlineOpen}
        >
          <div className={styles.outlineHead}>
            <b>导图大纲</b>
            <div className={styles.outlineHeadRight}>
              <small>{outlineNodeCount} 节点</small>
              <button
                type="button"
                className={styles.outlineClose}
                aria-label="收起大纲"
                onClick={() => setOutlineOpen(false)}
              >
                ×
              </button>
            </div>
          </div>
          <div className={styles.outlineScroll}>
            {outlineItems.map(({ node, depth }) => (
              <button
                key={node.id}
                type="button"
                className={styles.outlineItem}
                data-root={depth === 0 || undefined}
                data-active={activeNodeId === node.id || undefined}
                style={{ paddingLeft: `${8 + Math.min(depth, 5) * 14}px` }}
                onClick={() => focusNode(node.id)}
              >
                <span className={styles.outlineMark} aria-hidden="true">
                  {depth === 0 ? '•' : '└'}
                </span>
                <span className={styles.outlineTopic}>{node.topic || '未命名节点'}</span>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}
