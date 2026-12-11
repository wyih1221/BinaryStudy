import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useBeforeUnload, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { TagInput } from '../diary/TagInput'
import { diaryApi } from '../../api/diary'
import { USE_MOCK } from '../../api/http'
import {
  MINDMAP_SUBJECTS,
  mindMapApi,
  mindMapDetailQuery,
  type MindMapDetail,
} from '../../api/mindmap'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'
import { preparePhoto } from '../diary/diaryStore'
import { displayMindMapTitle, shortenMindMapTitle } from './mindMapTitle'
import { mindMapTags } from './mindMapTags'
import { MindCanvas, type MindCanvasHandle } from './editor/MindCanvas'
import { MindMapOutline } from './editor/MindMapOutline'
import { MindMapEditorTags } from './editor/MindMapEditorTags'
import { buildEdge, buildFreeLink, handleAnchor, resolveLine } from './editor/edges'
import { layoutTree } from './editor/layout'
import {
  canvasBackground,
  countNodes,
  findNode,
  insertChild,
  makeId,
  parseDoc,
  pruneLinks,
  toggleCollapse,
  toMarkdown,
  updateNode,
  walkTree,
  type CanvasBgPattern,
  type MindDoc,
  type MindLink,
  type MindNode,
} from './editor/model'
import styles from './MindMapPage.module.css'

const CANVAS_BG_PRESETS = [
  { label: '纯白', color: '#ffffff' },
  { label: '米纸', color: '#fdfbf7' },
  { label: '淡雾', color: '#f7f7f8' },
  { label: '淡紫', color: '#f6f5ff' },
  { label: '浅荷', color: '#f2fbf7' },
] as const

const CANVAS_BG_PATTERNS: ReadonlyArray<{ key: CanvasBgPattern; label: string }> = [
  { key: 'blank', label: '空白' },
  { key: 'dots', label: '点阵' },
  { key: 'grid', label: '网格' },
  { key: 'ruled', label: '线装' },
]

const MAX_HISTORY = 50

function downloadBlob(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 把当前布局画到 canvas 上导出，节点外观与画布内保持一致。 */
function renderDocToCanvas(root: MindNode, links?: MindLink[], extraRoots?: MindNode[]): HTMLCanvasElement {
  const map = layoutTree(root, null, extraRoots)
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

  for (const link of links ?? []) {
    const fromPlaced = map.byId.get(link.fromId)
    const toPlaced = map.byId.get(link.toId)
    if (!fromPlaced || !toPlaced) continue
    const geo = buildFreeLink(handleAnchor(fromPlaced, link.fromSide), link.fromSide, handleAnchor(toPlaced, link.toSide), link.toSide, link.line)
    ctx.save()
    ctx.strokeStyle = geo.color
    ctx.globalAlpha = geo.tapered ? 0.9 : 0.85
    ctx.lineWidth = geo.width
    ctx.lineCap = 'round'
    if (geo.dash) ctx.setLineDash(geo.dash.split(' ').map(Number))
    if (geo.tapered) {
      ctx.globalAlpha = 0.16
      ctx.fillStyle = geo.color
      ctx.fill(new Path2D(geo.d))
      ctx.globalAlpha = 0.85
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
    if (box.lines.length > 0) {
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
    }
    ctx.restore()
  }

  return canvas
}

export function MindMapEditorPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()

  const mapId = id && /^\d+$/.test(id) ? Number(id) : null
  const [deleted, setDeleted] = useState(false)
  const detailQuery = useQuery({
    ...mindMapDetailQuery(userId, mapId),
    enabled: userId !== undefined && mapId !== null && !deleted,
  })
  const activeDetail = detailQuery.data
  const [searchParams] = useSearchParams()
  const view = searchParams.get('view')
  const overviewParams = new URLSearchParams(searchParams)
  overviewParams.set('view', view === 'my' || (view !== 'official' && activeDetail?.isOfficial === false) ? 'my' : 'official')
  const overview = `/mind-map?${overviewParams}`

  const [dirty, setDirty] = useState(false)
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const bypassGuardRef = useRef(false)

  const [renameOpen, setRenameOpen] = useState(false)
  const [formTitle, setFormTitle] = useState('')
  const [formSubject, setFormSubject] = useState<string>('数据结构')
  const [formChapter, setFormChapter] = useState('')
  const [formTags, setFormTags] = useState<string[]>([])
  const [submittingRename, setSubmittingRename] = useState(false)

  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [forking, setForking] = useState(false)

  useEffect(() => {
    bypassGuardRef.current = false
    setDirty(false)
    setDeleted(false)
  }, [mapId])

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (bypassGuardRef.current) return false
    if (!dirtyRef.current || !activeDetail || activeDetail.isOfficial) return false
    return currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search
  })

  useBeforeUnload((event) => {
    if (bypassGuardRef.current) return
    if (!dirtyRef.current || !activeDetail || activeDetail.isOfficial) return
    event.preventDefault()
    event.returnValue = true
  })

  function openRenameModal() {
    if (!activeDetail || activeDetail.isOfficial) return
    setFormTitle(activeDetail.title)
    setFormSubject(activeDetail.subject)
    setFormChapter(activeDetail.chapter)
    setFormTags(activeDetail.tags ?? [])
    setRenameOpen(true)
  }

  async function submitRename(event: React.FormEvent) {
    event.preventDefault()
    if (!activeDetail || activeDetail.isOfficial || submittingRename) return
    const title = formTitle.trim()
    if (!title) {
      toast('请填写导图标题', 'error')
      return
    }
    setSubmittingRename(true)
    try {
      const { item } = await mindMapApi.update(activeDetail.id, {
        title,
        subject: formSubject,
        chapter: formChapter.trim(),
        tags: formTags,
        data: activeDetail.data,
      })
      queryClient.setQueryData(['mind-map', userId, item.id], item)
      await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      setRenameOpen(false)
      toast('已更新导图信息', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败，请重试', 'error')
    } finally {
      setSubmittingRename(false)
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
        tags: [...new Set(['408', ...(activeDetail.tags ?? []).filter((tag) => tag !== '官方'), '我的'])],
        sourceId: activeDetail.id,
      })
      await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      queryClient.setQueryData(['mind-map', userId, item.id], item)
      bypassGuardRef.current = true
      setDirty(false)
      const params = new URLSearchParams(overviewParams)
      params.set('view', 'my')
      navigate(`/mind-map/${item.id}?${params}`)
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
      bypassGuardRef.current = true
      setDeleted(true)
      setConfirmDelete(false)
      setDirty(false)
      queryClient.removeQueries({ queryKey: ['mind-map', userId, activeDetail.id] })
      await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      toast('已删除导图', 'ok')
      navigate(overview, { replace: true })
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败，请重试', 'error')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div className="app-page-content">
        <section className={`v3-card ${styles.focusShell}`} aria-label="导图编辑器">
          {mapId === null || detailQuery.isError ? (
            <div className={styles.focusFallback}>
              <button type="button" className={styles.backBtn} onClick={() => navigate(overview)}>
                <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M15 18l-6-6 6-6" />
                </svg>
                <span>返回</span>
              </button>
              <div className={styles.listEmpty}>
                <p role="alert">{mapId === null ? '思维导图地址无效或不存在' : '读取导图内容失败'}</p>
                {mapId !== null && (
                  <button type="button" className="bh-btn bh-btn-ghost mt-2" onClick={() => void detailQuery.refetch()}>
                    重试
                  </button>
                )}
              </div>
            </div>
          ) : activeDetail ? (
            <MapEditor
              key={activeDetail.id}
              detail={activeDetail}
              userId={userId}
              forking={forking}
              onBack={() => navigate(overview)}
              onDirtyChange={setDirty}
              onFork={() => void forkOfficialMap()}
              onRename={openRenameModal}
              onDelete={() => setConfirmDelete(true)}
            />
          ) : (
            <div className={styles.focusFallback}>
              <button type="button" className={styles.backBtn} onClick={() => navigate(overview)}>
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
      </div>

      <Modal
        open={renameOpen}
        title="编辑导图信息"
        onClose={() => setRenameOpen(false)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setRenameOpen(false)}>
              取消
            </button>
            <button type="submit" form="mindmap-rename-form" className="bh-btn bh-btn-grape" disabled={submittingRename}>
              {submittingRename ? '提交中…' : '保存信息'}
            </button>
          </>
        }
      >
        <form id="mindmap-rename-form" className={styles.modalForm} onSubmit={(e) => void submitRename(e)}>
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
          <div className="bh-field">
            <label>标签（选填）</label>
            <TagInput value={formTags} onChange={setFormTags} suggestions={['408', ...MINDMAP_SUBJECTS]} />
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
        <p className="bh-modal-text">确定要删除「{activeDetail && displayMindMapTitle(activeDetail)}」吗？删除后无法恢复。</p>
      </Modal>

      <Modal
        open={blocker.state === 'blocked'}
        title="当前导图有未保存修改"
        onClose={() => blocker.reset?.()}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => blocker.reset?.()}>
              留在这里
            </button>
            <button
              type="button"
              className="bh-btn bh-btn-grape"
              onClick={() => {
                bypassGuardRef.current = true
                setDirty(false)
                blocker.proceed?.()
              }}
            >
              放弃修改并离开
            </button>
          </>
        }
      >
        <p className="bh-modal-text">离开导图编辑页前请先点击「保存」，否则当前未保存的节点改动将丢失。</p>
      </Modal>
    </main>
  )
}

function MapEditor({
  detail,
  userId,
  forking,
  onBack,
  onDirtyChange,
  onFork,
  onRename,
  onDelete,
}: {
  detail: MindMapDetail
  userId: number | undefined
  forking: boolean
  onBack: () => void
  onDirtyChange: (dirty: boolean) => void
  onFork: () => void
  onRename: () => void
  onDelete: () => void
}) {
  const queryClient = useQueryClient()
  const canvasRef = useRef<MindCanvasHandle>(null)
  const outlineButtonRef = useRef<HTMLButtonElement>(null)
  const focusWrapRef = useRef<HTMLDivElement>(null)
  const moreMenuRef = useRef<HTMLDivElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const imageTargetRef = useRef<string | null>(null)

  const [initialDoc] = useState<MindDoc>(() => parseDoc(detail.data))
  const [history, setHistory] = useState<{ past: MindDoc[]; present: MindDoc; future: MindDoc[] }>(() => ({
    past: [],
    present: initialDoc,
    future: [],
  }))
  const [savedDoc, setSavedDoc] = useState<MindDoc>(() => initialDoc)
  const [saving, setSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'dirty' | 'error'>('saved')
  const [scale, setScale] = useState(100)
  const [menuOpen, setMenuOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [pendingOutlineFocus, setPendingOutlineFocus] = useState<string | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchIndex, setSearchIndex] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ kind: 'link'; nodeId: string } | null>(null)
  const [dialogValue, setDialogValue] = useState('')

  const readOnly = detail.isOfficial
  const displayTitle = displayMindMapTitle(detail)
  const tags = useMemo(() => mindMapTags(detail, displayTitle), [detail, displayTitle])
  const doc = history.present
  const isDirty = !readOnly && doc !== savedDoc
  const { canvasBg, canvasPattern } = canvasBackground(doc.meta)
  const isCustomBg = Boolean(canvasBg && !CANVAS_BG_PRESETS.some((preset) => preset.color === canvasBg))

  useEffect(() => {
    onDirtyChange(isDirty)
  }, [isDirty, onDirtyChange])

  const outlineItems = useMemo(() => {
    const out: Array<{ node: MindNode; parent: MindNode | null }> = []
    walkTree(doc.nodeData, (node, parent) => out.push({ node, parent }))
    for (const extra of doc.extraRoots ?? []) {
      walkTree(extra, (node, parent) => out.push({ node, parent }))
    }
    return out
  }, [doc.extraRoots, doc.nodeData])
  const nodeCount = useMemo(
    () => countNodes(doc.nodeData) + (doc.extraRoots ?? []).reduce((sum, r) => sum + countNodes(r), 0),
    [doc.extraRoots, doc.nodeData],
  )
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase()
    if (!q) return []
    return outlineItems.filter((item) => item.node.topic.toLocaleLowerCase().includes(q)).map((item) => item.node.id)
  }, [outlineItems, searchQuery])

  const commitDoc = useCallback(
    (updater: (current: MindDoc) => MindDoc | null) => {
      if (readOnly) return
      setHistory((state) => {
        const next = updater(state.present)
        if (next === null || next === state.present) return state
        const past = state.past.length >= MAX_HISTORY ? [...state.past.slice(1), state.present] : [...state.past, state.present]
        return { past, present: next, future: [] }
      })
      setSaveStatus('dirty')
    },
    [readOnly],
  )

  const undo = useCallback(() => {
    if (readOnly) return
    setHistory((state) => {
      if (state.past.length === 0) return state
      const previous = state.past[state.past.length - 1]
      return { past: state.past.slice(0, -1), present: previous, future: [state.present, ...state.future] }
    })
  }, [readOnly])

  const redo = useCallback(() => {
    if (readOnly) return
    setHistory((state) => {
      if (state.future.length === 0) return state
      const next = state.future[0]
      const past = state.past.length >= MAX_HISTORY ? [...state.past.slice(1), state.present] : [...state.past, state.present]
      return { past, present: next, future: state.future.slice(1) }
    })
  }, [readOnly])

  function updateRoot(next: MindNode) {
    commitDoc((current) => ({ ...current, nodeData: next, links: pruneLinks(next, current.links, current.extraRoots) }))
  }

  function updateExtraRoots(nextExtras: MindNode[]) {
    commitDoc((current) => ({
      ...current,
      extraRoots: nextExtras.length ? nextExtras : undefined,
      links: pruneLinks(current.nodeData, current.links, nextExtras),
    }))
  }

  function updateTrees(nextRoot: MindNode, nextExtras: MindNode[]) {
    commitDoc((current) => ({
      ...current,
      nodeData: nextRoot,
      extraRoots: nextExtras.length ? nextExtras : undefined,
      links: pruneLinks(nextRoot, current.links, nextExtras),
    }))
  }

  function updateLinks(links: MindLink[]) {
    commitDoc((current) => ({ ...current, links: links.length ? links : undefined }))
  }

  function handleToggleCollapse(id: string) {
    const toggleDoc = (d: MindDoc): MindDoc => ({
      ...d,
      nodeData: toggleCollapse(d.nodeData, id),
      extraRoots: d.extraRoots?.map((r) => toggleCollapse(r, id)),
    })
    if (readOnly) {
      setHistory((state) => ({ ...state, present: toggleDoc(state.present) }))
      return
    }
    commitDoc(toggleDoc)
  }

  function closeOutline() {
    setOutlineOpen(false)
    outlineButtonRef.current?.focus({ preventScroll: true })
  }

  function locateOutlineNode(id: string) {
    const parents = new Map(outlineItems.map(({ node, parent }) => [node.id, parent]))
    const collapsed = new Set<string>()
    for (let parent = parents.get(id); parent; parent = parents.get(parent.id)) {
      if (parent.expanded === false) collapsed.add(parent.id)
    }

    if (window.matchMedia('(max-width: 720px)').matches) closeOutline()
    if (!collapsed.size) {
      canvasRef.current?.focus(id, { showToolbar: false })
      return
    }

    function reveal(node: MindNode): MindNode {
      let next = node
      for (const id of collapsed) {
        next = updateNode(next, id, (ancestor) => ({ ...ancestor, expanded: true }))
      }
      return next
    }
    const revealDoc = (current: MindDoc): MindDoc => ({
      ...current,
      nodeData: reveal(current.nodeData),
      extraRoots: current.extraRoots?.map(reveal),
    })
    if (readOnly) setHistory((current) => ({ ...current, present: revealDoc(current.present) }))
    else commitDoc(revealDoc)
    setPendingOutlineFocus(id)
  }

  useEffect(() => {
    if (pendingOutlineFocus === null) return
    canvasRef.current?.focus(pendingOutlineFocus, { showToolbar: false })
    setPendingOutlineFocus(null)
  }, [pendingOutlineFocus])

  function applyCanvasBg(color: string) {
    commitDoc((current) => {
      const meta = { ...(current.meta ?? {}) }
      meta.canvasBg = color
      return { ...current, meta }
    })
  }

  function applyCanvasPattern(pattern: CanvasBgPattern) {
    commitDoc((current) => {
      const meta = { ...(current.meta ?? {}) }
      meta.canvasPattern = pattern
      return { ...current, meta }
    })
  }

  const saveToServer = useCallback(async () => {
    if (readOnly || saving) return
    setSaving(true)
    try {
      const { item } = await mindMapApi.update(detail.id, {
        title: detail.title,
        subject: detail.subject,
        chapter: detail.chapter,
        tags: detail.tags,
        data: JSON.stringify({ ...doc, version: 2 }),
      })
      queryClient.setQueryData(['mind-map', userId, item.id], item)
      void queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      setSavedDoc(doc)
      setSaveStatus('saved')
      toast('导图已保存', 'ok')
    } catch (error) {
      setSaveStatus('error')
      toast(error instanceof Error ? error.message : '保存失败，请重试', 'error')
    } finally {
      setSaving(false)
    }
  }, [detail.chapter, detail.id, detail.subject, detail.title, doc, queryClient, readOnly, saving, userId])

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => !prev)
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && isFullscreen && !shortcutsOpen && !searchOpen && dialog === null) {
        setIsFullscreen(false)
        return
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 's') {
        event.preventDefault()
        void saveToServer()
        return
      }
      if (key === 'f') {
        event.preventDefault()
        setSearchOpen(true)
        window.setTimeout(() => searchInputRef.current?.focus(), 20)
        return
      }
      if (key === 'z' && !event.shiftKey) {
        if (readOnly || dialog !== null) return
        const target = event.target
        if (target instanceof HTMLElement) {
          const tag = target.tagName
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return
        }
        event.preventDefault()
        undo()
        return
      }
      if (key === 'y' || (key === 'z' && event.shiftKey)) {
        if (readOnly || dialog !== null) return
        const target = event.target
        if (target instanceof HTMLElement) {
          const tag = target.tagName
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return
        }
        event.preventDefault()
        redo()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [dialog, isFullscreen, readOnly, redo, saveToServer, searchOpen, shortcutsOpen, undo])

  function jumpSearch(step: number) {
    if (!searchMatches.length) return
    const nextIdx = (searchIndex + step + searchMatches.length) % searchMatches.length
    setSearchIndex(nextIdx)
    canvasRef.current?.focus(searchMatches[nextIdx])
  }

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

  function openLinkDialog(node: MindNode) {
    if (readOnly) return
    setDialog({ kind: 'link', nodeId: node.id })
    setDialogValue(node.hyperLink ?? '')
  }

  function submitDialog() {
    if (!dialog) return
    const value = dialogValue.trim()
    const { nodeId } = dialog
    commitDoc((current) => {
      const next = updateNode(current.nodeData, nodeId, (node) => ({ ...node, hyperLink: value || undefined }))
      return { ...current, nodeData: next }
    })
    setDialog(null)
  }

  function openImagePicker(node: MindNode) {
    if (readOnly) return
    imageTargetRef.current = node.id
    imageInputRef.current?.click()
  }

  async function handleImagePicked(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    const parentId = imageTargetRef.current
    if (!file || !parentId || readOnly) return
    try {
      const prepared = await preparePhoto(file)
      let url = prepared.src ?? ''
      if (!USE_MOCK && url) {
        const res = await fetch(url)
        const blob = await res.blob()
        const uploaded = await diaryApi.uploadPhoto(blob, prepared.id)
        url = uploaded.url
      }
      if (!url) throw new Error('图片读取失败')
      const vp = canvasRef.current?.getViewportSize() ?? { width: 960, height: 600 }
      const maxW = Math.min(340, Math.max(160, Math.round(vp.width * 0.32)))
      const maxH = Math.min(240, Math.max(120, Math.round(vp.height * 0.36)))
      const ratio = prepared.ratio || 0.75
      let width = maxW
      let height = Math.round(width * ratio)
      if (height > maxH) {
        height = maxH
        width = Math.max(80, Math.round(height / ratio))
      }
      const child: MindNode = { id: makeId(), topic: '', image: { url, width, height } }
      commitDoc((current) => {
        if (findNode(current.nodeData, parentId)) {
          return { ...current, nodeData: insertChild(current.nodeData, parentId, child) }
        }
        return {
          ...current,
          extraRoots: current.extraRoots?.map((r) => (findNode(r, parentId) ? insertChild(r, parentId, child) : r)),
        }
      })
      window.setTimeout(() => canvasRef.current?.selectNode(child.id), 30)
    } catch (error) {
      toast(error instanceof Error ? error.message : '导入图片失败，请重试', 'error')
    }
  }

  function exportPng() {
    setMenuOpen(false)
    const canvas = renderDocToCanvas(doc.nodeData, doc.links, doc.extraRoots)
    canvas.toBlob((blob) => {
      if (!blob) {
        toast('导出 PNG 失败，请重试', 'error')
        return
      }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${displayTitle}.png`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }, 'image/png')
  }

  function exportJson() {
    setMenuOpen(false)
    downloadBlob(`${displayTitle}.json`, JSON.stringify({ ...doc, version: 2 }, null, 2), 'application/json')
  }

  function exportMarkdown() {
    setMenuOpen(false)
    const md = [toMarkdown(doc.nodeData), ...(doc.extraRoots ?? []).map((r) => toMarkdown(r))].join('\n\n')
    downloadBlob(`${displayTitle}.md`, md, 'text/markdown;charset=utf-8')
  }

  const dialogTitle = '节点链接'

  return (
    <div ref={focusWrapRef} className={styles.focusWrap} data-outline={outlineOpen || undefined} data-fullscreen={isFullscreen || undefined}>
      <div className={styles.focusTop}>
        <div className={styles.floatLeft}>
          <button type="button" className={styles.backBtn} onClick={onBack}>
            <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            <span>返回</span>
          </button>
          <h1 className={styles.focusTitle} title={displayTitle}>{shortenMindMapTitle(displayTitle)}</h1>
          <MindMapEditorTags tags={tags} />
        </div>

        <div className={styles.floatRight}>
          <button
            ref={outlineButtonRef}
            type="button"
            className={styles.outlineBtn}
            aria-expanded={outlineOpen}
            aria-controls="mindmap-outline-panel"
            data-ignore-canvas-shortcuts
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
              title={saveStatus === 'error' ? '上次保存失败，点击重试' : isDirty ? '有未保存修改 (Ctrl/Cmd + S)' : '已保存'}
              onClick={() => void saveToServer()}
            >
              {saving ? '保存中…' : isDirty ? '保存*' : '保存'}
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
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    setShortcutsOpen(true)
                  }}
                >
                  快捷键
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
                            onClick={() => applyCanvasBg(preset.color)}
                          />
                        ))}
                        <label
                          className={`${styles.menuSwatch} ${styles.menuSwatchCustom}`}
                          title="自定义颜色"
                          data-active={isCustomBg || undefined}
                        >
                          <input
                            type="color"
                            aria-label="画布背景：自定义颜色"
                            value={canvasBg || '#ffffff'}
                            onChange={(event) => applyCanvasBg(event.target.value)}
                          />
                        </label>
                      </div>
                    </div>
                    <div className={styles.menuPatterns} role="group" aria-label="背景样式">
                      <span>背景样式</span>
                      <div className={styles.menuPatternGrid}>
                        {CANVAS_BG_PATTERNS.map((pat) => (
                          <button
                            key={pat.key}
                            type="button"
                            className={styles.menuPatternBtn}
                            aria-pressed={canvasPattern === pat.key}
                            onClick={() => applyCanvasPattern(pat.key)}
                          >
                            {pat.label}
                          </button>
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
          data-bg-pattern={canvasPattern !== 'blank' ? canvasPattern : undefined}
          style={canvasBg ? ({ '--map-bg': canvasBg } as React.CSSProperties) : undefined}
        >
          <MindCanvas
            ref={canvasRef}
            root={doc.nodeData}
            extraRoots={doc.extraRoots}
            links={doc.links ?? []}
            readOnly={readOnly}
            onRootChange={updateRoot}
            onExtraRootsChange={updateExtraRoots}
            onTreesChange={updateTrees}
            onLinksChange={updateLinks}
            onToggleCollapse={handleToggleCollapse}
            onSelectionChange={setActiveNodeId}
            onScaleChange={(value) => setScale(Math.round(value * 100))}
            onRequestLink={openLinkDialog}
            onRequestImage={openImagePicker}
          />

          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => void handleImagePicked(event)}
          />

          {searchOpen && (
            <div className={styles.searchFloat} role="search" aria-label="搜索导图节点">
              <input
                ref={searchInputRef}
                className={styles.searchFloatInput}
                placeholder="搜索节点内容..."
                value={searchQuery}
                onChange={(event) => {
                  const val = event.target.value
                  setSearchQuery(val)
                  setSearchIndex(0)
                  const q = val.trim().toLocaleLowerCase()
                  if (q) {
                    const hit = outlineItems.find((item) => item.node.topic.toLocaleLowerCase().includes(q))
                    if (hit) canvasRef.current?.focus(hit.node.id)
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    jumpSearch(event.shiftKey ? -1 : 1)
                  } else if (event.key === 'Escape') {
                    setSearchOpen(false)
                  }
                }}
              />
              <span className={styles.searchFloatCount}>
                {searchMatches.length ? `${(searchIndex % searchMatches.length) + 1}/${searchMatches.length}` : '0/0'}
              </span>
              <button type="button" className={styles.searchFloatBtn} aria-label="上一个" onClick={() => jumpSearch(-1)} disabled={!searchMatches.length}>
                ↑
              </button>
              <button type="button" className={styles.searchFloatBtn} aria-label="下一个" onClick={() => jumpSearch(1)} disabled={!searchMatches.length}>
                ↓
              </button>
              <button type="button" className={styles.searchFloatBtn} aria-label="关闭搜索" onClick={() => setSearchOpen(false)}>
                ×
              </button>
            </div>
          )}

          <div className={styles.sideRail} role="toolbar" aria-label="导图快捷操作">
            {!readOnly && (
              <>
                <button
                  type="button"
                  className={`${styles.sideRailBtn} ${styles.sideRailAdd}`}
                  title="添加根节点"
                  aria-label="添加根节点"
                  onClick={() => canvasRef.current?.addFloatingRoot()}
                >
                  <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="3" y="4" width="8" height="6" rx="2" />
                    <path d="M11 7h4a2 2 0 0 1 2 2v3M14 16h6M17 13v6" />
                  </svg>
                </button>
                <button
                  type="button"
                  className={styles.sideRailBtn}
                  title="添加子节点 (Tab)"
                  aria-label="添加子节点"
                  disabled={!activeNodeId}
                  onClick={() => canvasRef.current?.addChildToSelection()}
                >
                  <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </button>
                <button
                  type="button"
                  className={styles.sideRailBtn}
                  title="删除节点 (Delete)"
                  aria-label="删除节点"
                  disabled={!activeNodeId || activeNodeId === doc.nodeData.id}
                  onClick={() => canvasRef.current?.removeSelected()}
                >
                  <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2ZM18 9l-6 6M12 9l6 6" />
                  </svg>
                </button>
                <span className={styles.sideRailSep} aria-hidden="true" />
                <button
                  type="button"
                  className={styles.sideRailBtn}
                  title="撤销 (Ctrl+Z)"
                  aria-label="撤销"
                  disabled={history.past.length === 0}
                  onClick={undo}
                >
                  <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 14 4 9l5-5" />
                    <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
                  </svg>
                </button>
                <button
                  type="button"
                  className={styles.sideRailBtn}
                  title="重做 (Ctrl+Y)"
                  aria-label="重做"
                  disabled={history.future.length === 0}
                  onClick={redo}
                >
                  <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m15 14 5-5-5-5" />
                    <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5v0A5.5 5.5 0 0 0 9.5 20H13" />
                  </svg>
                </button>
                <button
                  type="button"
                  className={styles.sideRailBtn}
                  title="整理导图 (Ctrl+E)"
                  aria-label="整理导图"
                  onClick={() => canvasRef.current?.tidyLayout()}
                >
                  <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="3" y="4" width="6" height="4" rx="1" />
                    <rect x="15" y="4" width="6" height="4" rx="1" />
                    <rect x="15" y="10" width="6" height="4" rx="1" />
                    <rect x="15" y="16" width="6" height="4" rx="1" />
                    <path d="M9 6h6M12 6v12h3M12 12h3" />
                  </svg>
                </button>
                <span className={styles.sideRailSep} aria-hidden="true" />
              </>
            )}
            <button
              type="button"
              className={styles.sideRailBtn}
              title="搜索节点 (Ctrl+F)"
              aria-label="搜索节点"
              aria-pressed={searchOpen}
              onClick={() => {
                setSearchOpen((open) => {
                  const next = !open
                  if (next) window.setTimeout(() => searchInputRef.current?.focus(), 20)
                  return next
                })
              }}
            >
              <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </button>
            <button
              type="button"
              className={styles.sideRailBtn}
              title={isFullscreen ? '退出全屏 (Esc)' : '全屏'}
              aria-label={isFullscreen ? '退出全屏' : '全屏'}
              aria-pressed={isFullscreen}
              onClick={toggleFullscreen}
            >
              <svg className={styles.topIcon} viewBox="0 0 24 24" aria-hidden="true">
                {isFullscreen ? (
                  <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                ) : (
                  <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                )}
              </svg>
            </button>
          </div>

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

        <MindMapOutline
          root={doc.nodeData}
          extraRoots={doc.extraRoots}
          nodeCount={nodeCount}
          activeNodeId={activeNodeId}
          open={outlineOpen}
          onLocate={locateOutlineNode}
          onClose={closeOutline}
        />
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
          <label htmlFor="mindmap-node-dialog">链接地址</label>
          <input
            id="mindmap-node-dialog"
            className="bh-input"
            placeholder="https://"
            value={dialogValue}
            onChange={(event) => setDialogValue(event.target.value)}
          />
        </div>
        <p className="bh-modal-text" style={{ marginTop: 10 }}>
          留空可以移除链接。
        </p>
      </Modal>
      <Modal
        open={shortcutsOpen}
        title="快捷键"
        onClose={() => setShortcutsOpen(false)}
        footer={
          <button type="button" className="bh-btn bh-btn-grape" onClick={() => setShortcutsOpen(false)}>
            知道了
          </button>
        }
      >
        <div className={styles.shortcutList}>
          {[
            ['添加子节点', 'Tab'],
            ['添加同级节点', 'Enter'],
            ['换行', 'Shift+Enter'],
            ['多选节点', 'Ctrl+Click'],
            ['框选区域节点', 'Ctrl+Drag'],
            ['全选', 'Ctrl+A'],
            ['复制节点', 'Ctrl+C'],
            ['剪切节点', 'Ctrl+X'],
            ['粘贴节点', 'Ctrl+V'],
            ['撤销', 'Ctrl+Z'],
            ['重做', 'Ctrl+Y'],
            ['整理', 'Ctrl+E'],
            ['删除', 'Del'],
          ].map(([label, keys]) => (
            <div key={label} className={styles.shortcutRow}>
              <span>{label}</span>
              <kbd>{keys}</kbd>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  )
}
