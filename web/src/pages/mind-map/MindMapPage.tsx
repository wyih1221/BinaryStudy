import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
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
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import { MindCanvas, type MindCanvasHandle } from './editor/MindCanvas'
import { buildEdge, resolveLine } from './editor/edges'
import { layoutTree } from './editor/layout'
import {
  countNodes,
  isDarkBackground,
  parseDoc,
  toMarkdown,
  updateNode,
  walkTree,
  type MindDoc,
  type MindNode,
} from './editor/model'
import styles from './MindMapPage.module.css'

const CANVAS_BG_PRESETS = [
  { label: '纯白', color: '#ffffff' },
  { label: '米纸', color: '#fdfbf7' },
  { label: '淡雾', color: '#f7f7f8' },
  { label: '淡紫', color: '#f6f5ff' },
  { label: '浅荷', color: '#f2fbf7' },
  { label: '夜幕', color: '#141418' },
] as const

const subjectAccent: Record<string, string> = {
  数据结构: '#6366f1',
  计算机组成原理: '#0eaa98',
  操作系统: '#e7785f',
  计算机网络: '#398dec',
  自定义: '#cc69a1',
}

type ScopeFilter = 'all' | 'official' | 'mine'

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

/** 把当前布局画到 canvas 上导出，节点外观与画布内保持一致。 */
function renderDocToCanvas(root: MindNode): HTMLCanvasElement {
  const map = layoutTree(root)
  const { bounds } = map
  const pad = 56
  const scale = 2
  const width = bounds.maxX - bounds.minX + pad * 2
  const height = bounds.maxY - bounds.minY + pad * 2
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.translate(pad - bounds.minX, pad - bounds.minY)

  for (const edge of map.edges) {
    const geo = buildEdge(edge)
    const line = resolveLine(edge.child.node.line)
    const color = line.color || '#0b0c0e'
    ctx.save()
    ctx.strokeStyle = color
    ctx.globalAlpha = geo.tapered ? 0.9 : 0.55
    ctx.lineWidth = geo.width
    ctx.lineCap = 'round'
    if (geo.dash) ctx.setLineDash(geo.dash.split(' ').map(Number))
    if (geo.tapered) {
      ctx.globalAlpha = 0.16
      ctx.fillStyle = color
      ctx.fill(new Path2D(geo.d))
      ctx.globalAlpha = 0.7
    }
    ctx.stroke(new Path2D(geo.d))
    ctx.restore()
  }

  for (const placed of map.nodes) {
    const box = placed.box
    ctx.save()
    const radius = Math.min(box.height / 2, Number.parseFloat(box.radius) || 999)
    ctx.beginPath()
    ctx.roundRect(placed.x, placed.y, box.width, box.height, radius)
    if (box.background && box.background !== 'transparent') {
      ctx.fillStyle = box.background
      ctx.fill()
    }
    if (box.borderWidth) {
      ctx.strokeStyle = box.borderColor
      ctx.lineWidth = box.borderWidth
      ctx.stroke()
    }
    ctx.fillStyle = box.color
    ctx.font = `${box.italic ? 'italic ' : ''}${box.bold ? 700 : 500} ${box.fontSize}px ${'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'}`
    ctx.textBaseline = 'middle'
    const lineHeight = box.fontSize * box.lineHeight
    const startY = placed.y + box.height / 2 - ((box.lines.length - 1) * lineHeight) / 2
    box.lines.forEach((text, index) => {
      const metrics = ctx.measureText(text)
      let x = placed.x + box.padX
      if (box.align === 'center') x = placed.x + (box.width - metrics.width) / 2
      if (box.align === 'right') x = placed.x + box.width - box.padX - metrics.width
      ctx.fillText(text, x, startY + index * lineHeight)
    })
    ctx.restore()
  }

  return canvas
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
  const canvasRef = useRef<MindCanvasHandle>(null)
  const moreMenuRef = useRef<HTMLDivElement>(null)

  const [doc, setDoc] = useState<MindDoc>(() => parseDoc(detail.data))
  const [saving, setSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'dirty' | 'error'>('saved')
  const [scale, setScale] = useState(100)
  const [menuOpen, setMenuOpen] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ kind: 'note' | 'link' | 'image'; nodeId: string } | null>(null)
  const [dialogValue, setDialogValue] = useState('')

  const readOnly = detail.isOfficial
  const canvasBg = typeof doc.meta?.canvasBg === 'string' ? doc.meta.canvasBg : ''

  const outlineItems = useMemo(() => {
    const out: Array<{ node: MindNode; depth: number }> = []
    walkTree(doc.nodeData, (node, _parent, depth) => out.push({ node, depth }))
    return out
  }, [doc.nodeData])
  const nodeCount = useMemo(() => countNodes(doc.nodeData), [doc.nodeData])

  function updateRoot(next: MindNode) {
    if (readOnly) return
    setDoc((current) => ({ ...current, nodeData: next }))
    setSaveStatus('dirty')
    onDirtyChange(true)
  }

  function applyCanvasBg(color: string) {
    if (readOnly) return
    setDoc((current) => {
      const meta = { ...(current.meta ?? {}) }
      meta.canvasBg = color
      return { ...current, meta }
    })
    setSaveStatus('dirty')
    onDirtyChange(true)
  }

  const saveToServer = useCallback(async () => {
    if (readOnly || saving) return
    setSaving(true)
    try {
      const { item } = await mindMapApi.update(detail.id, {
        title: detail.title,
        subject: detail.subject,
        chapter: detail.chapter,
        data: JSON.stringify({ ...doc, version: 2 }),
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
  }, [detail.chapter, detail.id, detail.subject, detail.title, doc, onDirtyChange, queryClient, readOnly, saving, userId])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      if (event.key.toLowerCase() !== 's') return
      event.preventDefault()
      void saveToServer()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [saveToServer])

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

  function openDialog(kind: 'note' | 'link' | 'image', node: MindNode) {
    if (readOnly) return
    setDialog({ kind, nodeId: node.id })
    setDialogValue(kind === 'note' ? node.note ?? '' : kind === 'link' ? node.hyperLink ?? '' : node.image?.url ?? '')
  }

  function submitDialog() {
    if (!dialog) return
    const value = dialogValue.trim()
    const { kind, nodeId } = dialog
    setDoc((current) => {
      const next = updateNode(current.nodeData, nodeId, (node) => {
        if (kind === 'note') return { ...node, note: value || undefined }
        if (kind === 'link') return { ...node, hyperLink: value || undefined }
        return { ...node, image: value ? { url: value, height: 96 } : undefined }
      })
      return { ...current, nodeData: next }
    })
    setSaveStatus('dirty')
    onDirtyChange(true)
    setDialog(null)
  }

  function exportPng() {
    setMenuOpen(false)
    const canvas = renderDocToCanvas(doc.nodeData)
    canvas.toBlob((blob) => {
      if (!blob) {
        toast('导出 PNG 失败，请重试', 'error')
        return
      }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${detail.title}.png`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }, 'image/png')
  }

  function exportJson() {
    setMenuOpen(false)
    downloadBlob(`${detail.title}.json`, JSON.stringify({ ...doc, version: 2 }, null, 2), 'application/json')
  }

  function exportMarkdown() {
    setMenuOpen(false)
    downloadBlob(`${detail.title}.md`, toMarkdown(doc.nodeData), 'text/markdown;charset=utf-8')
  }

  const dialogTitle = dialog?.kind === 'note' ? '节点备注' : dialog?.kind === 'link' ? '节点链接' : '节点图片'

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
          <span className={readOnly ? styles.officialBadge : styles.mineBadge}>{readOnly ? '408' : '我的'}</span>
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
              disabled={saving}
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
                <button type="button" role="menuitem" onClick={exportPng}>
                  导出 PNG 图片
                </button>
                <button type="button" role="menuitem" onClick={exportMarkdown}>
                  导出 Markdown
                </button>
                <button type="button" role="menuitem" onClick={exportJson}>
                  导出 JSON
                </button>
                {!readOnly && (
                  <>
                    <span className={styles.menuSep} aria-hidden="true" />
                    <div className={styles.menuSwatches} role="group" aria-label="画布背景">
                      <span>画布背景</span>
                      <div>
                        {CANVAS_BG_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            className={styles.menuSwatch}
                            title={preset.label}
                            aria-label={`画布背景：${preset.label}`}
                            aria-pressed={canvasBg === preset.color}
                            style={{ background: preset.color }}
                            onClick={() => {
                              applyCanvasBg(preset.color)
                              setMenuOpen(false)
                            }}
                          />
                        ))}
                      </div>
                    </div>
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
          data-custom-dark={canvasBg && isDarkBackground(canvasBg) ? 'true' : undefined}
          style={canvasBg ? ({ '--map-bg': canvasBg } as React.CSSProperties) : undefined}
        >
          <MindCanvas
            ref={canvasRef}
            root={doc.nodeData}
            readOnly={readOnly}
            onRootChange={updateRoot}
            onSelectionChange={setActiveNodeId}
            onScaleChange={(value) => setScale(Math.round(value * 100))}
            onRequestNote={(node) => openDialog('note', node)}
            onRequestLink={(node) => openDialog('link', node)}
            onRequestImage={(node) => openDialog('image', node)}
          />

          <div className={styles.zoom} role="group" aria-label="画布缩放">
            <button type="button" className={styles.zoomBtn} aria-label="缩小" onClick={() => canvasRef.current?.zoomBy(1 / 1.2)}>
              −
            </button>
            <span>{scale}%</span>
            <button type="button" className={styles.zoomBtn} aria-label="放大" onClick={() => canvasRef.current?.zoomBy(1.2)}>
              ＋
            </button>
            <button type="button" className={`${styles.zoomBtn} ${styles.zoomFit}`} onClick={() => canvasRef.current?.fit()}>
              适应画布
            </button>
          </div>
        </div>

        <aside id="mindmap-outline-panel" className={styles.outlineDrawer} aria-label="导图大纲" aria-hidden={!outlineOpen}>
          <div className={styles.outlineHead}>
            <b>导图大纲</b>
            <div className={styles.outlineHeadRight}>
              <small>{nodeCount} 节点</small>
              <button type="button" className={styles.outlineClose} aria-label="收起大纲" onClick={() => setOutlineOpen(false)}>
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
                onClick={() => canvasRef.current?.focus(node.id)}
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

      <Modal
        open={dialog !== null}
        title={dialogTitle}
        onClose={() => setDialog(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setDialog(null)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={submitDialog}>
              保存
            </button>
          </>
        }
      >
        <div className="bh-field">
          <label htmlFor="mindmap-node-dialog">
            {dialog?.kind === 'note' ? '备注内容' : dialog?.kind === 'link' ? '链接地址' : '图片地址'}
          </label>
          {dialog?.kind === 'note' ? (
            <textarea
              id="mindmap-node-dialog"
              className="bh-input"
              rows={4}
              placeholder="给这个节点补充说明，会显示在节点右上角的备注标记里"
              value={dialogValue}
              onChange={(event) => setDialogValue(event.target.value)}
            />
          ) : (
            <input
              id="mindmap-node-dialog"
              className="bh-input"
              placeholder={dialog?.kind === 'link' ? 'https://' : 'https://example.com/image.png'}
              value={dialogValue}
              onChange={(event) => setDialogValue(event.target.value)}
            />
          )}
        </div>
        <p className="bh-modal-text" style={{ marginTop: 10 }}>
          {dialog?.kind === 'note'
            ? '备注只在节点上显示一个小标记，汇总查看还在规划中。'
            : dialog?.kind === 'link'
              ? '留空可以移除链接。'
              : '留空可以移除图片，图片会显示在节点文字上方。'}
        </p>
      </Modal>
    </div>
  )
}
