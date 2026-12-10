import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { diaryApi } from '../../../api/diary'
import { USE_MOCK } from '../../../api/http'
import { DiaryPhotoEditor } from '../../diary/DiaryPhotoEditor'
import { buildEdge, buildFreeLink, handleAnchor, resolveLine } from './edges'
import { layoutTree, type EdgeGeom, type PlacedNode } from './layout'
import { Icon } from './icons'
import { LineToolbar } from './LineToolbar'
import { NodeToolbar } from './NodeToolbar'
import {
  createNode,
  insertChild,
  insertSibling,
  makeId,
  removeSubtree,
  toggleCollapse,
  updateNode,
  type HandleSide,
  type MindLink,
  type MindNode,
  type NodeLine,
  type NodeStyle,
} from './model'
import s from './MindCanvas.module.css'

const MIN_SCALE = 0.2
const MAX_SCALE = 2.5
const HANDLE_SIDES: readonly HandleSide[] = ['top', 'bottom', 'left', 'right']

export interface MindCanvasHandle {
  fit: () => void
  zoomBy: (factor: number) => void
  getScale: () => number
  getViewportSize: () => { width: number; height: number }
  focus: (id: string) => void
  selectNode: (id: string) => void
  addChildToSelection: () => void
  editSelected: () => void
  removeSelected: () => void
}

interface MindCanvasProps {
  root: MindNode
  links: MindLink[]
  readOnly: boolean
  onRootChange: (root: MindNode) => void
  onLinksChange: (links: MindLink[]) => void
  onToggleCollapse?: (id: string) => void
  onSelectionChange?: (id: string | null) => void
  onScaleChange?: (scale: number) => void
  onRequestLink: (node: MindNode) => void
  onRequestImage: (node: MindNode) => void
}

type Selection =
  | { kind: 'node'; id: string }
  | { kind: 'line'; id: string }
  | { kind: 'link'; id: string }
  | null

interface ConnectState {
  fromId: string
  fromSide: HandleSide
  toX: number
  toY: number
  snap: { toId: string; toSide: HandleSide; x: number; y: number } | null
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function cloneWithNewIds(node: MindNode): MindNode {
  const copy: MindNode = { ...node, id: makeId() }
  if (node.style) copy.style = { ...node.style }
  if (node.line) copy.line = { ...node.line }
  if (node.offset) copy.offset = { ...node.offset }
  if (node.children) copy.children = node.children.map(cloneWithNewIds)
  return copy
}

export const MindCanvas = forwardRef<MindCanvasHandle, MindCanvasProps>(function MindCanvas(
  {
    root,
    links,
    readOnly,
    onRootChange,
    onLinksChange,
    onToggleCollapse,
    onSelectionChange,
    onScaleChange,
    onRequestLink,
    onRequestImage,
  },
  ref,
) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const initedRef = useRef(false)
  const dragDeltaRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 })
  const connectSnapRef = useRef<ConnectState['snap']>(null)
  const bezierDragRef = useRef<{ kind: 'line' | 'link'; id: string; which: 'cp1' | 'cp2'; cp: { x: number; y: number } } | null>(null)
  const fadeTimerRef = useRef<number | null>(null)
  const pointerInBarRef = useRef(false)

  const [view, setView] = useState({ x: 0, y: 0, scale: 1 })
  const viewRef = useRef(view)
  viewRef.current = view
  const [selection, setSelection] = useState<Selection>(null)
  const [barVisible, setBarVisible] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [panning, setPanning] = useState(false)
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null)
  const [connect, setConnect] = useState<ConnectState | null>(null)
  const [bezierDrag, setBezierDrag] = useState<{ kind: 'line' | 'link'; id: string; which: 'cp1' | 'cp2'; cp: { x: number; y: number } } | null>(null)
  const [viewportWidth, setViewportWidth] = useState(0)
  const [selectedImageEl, setSelectedImageEl] = useState<HTMLImageElement | null>(null)

  useLayoutEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const update = () => setViewportWidth(el.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  function clampBarLeft(centerX: number, estimatedWidth: number) {
    if (!viewportWidth) return centerX
    const half = Math.min(estimatedWidth, viewportWidth - 20) / 2
    return Math.max(half + 8, Math.min(viewportWidth - half - 8, centerX))
  }

  const layout = useMemo(() => layoutTree(root, drag), [root, drag])
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  const selectedNode = selection?.kind === 'node' ? layout.byId.get(selection.id) ?? null : null
  const selectedLine = selection?.kind === 'line' ? layout.byId.get(selection.id) ?? null : null
  const selectedLink = selection?.kind === 'link' ? links.find((item) => item.id === selection.id) ?? null : null
  const editingPlaced = editingId ? layout.byId.get(editingId) ?? null : null

  useEffect(() => {
    onSelectionChange?.(selection?.kind === 'node' ? selection.id : null)
  }, [selection, onSelectionChange])

  const clearFadeTimer = useCallback(() => {
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current)
      fadeTimerRef.current = null
    }
  }, [])

  const showBar = useCallback(() => {
    clearFadeTimer()
    setBarVisible(true)
  }, [clearFadeTimer])

  const hideBarImmediately = useCallback(() => {
    clearFadeTimer()
    pointerInBarRef.current = false
    setBarVisible(false)
  }, [clearFadeTimer])

  const scheduleFade = useCallback(() => {
    clearFadeTimer()
    fadeTimerRef.current = window.setTimeout(() => {
      fadeTimerRef.current = null
      if (!pointerInBarRef.current) setBarVisible(false)
    }, 260)
  }, [clearFadeTimer])

  useEffect(() => () => clearFadeTimer(), [clearFadeTimer])

  useEffect(() => {
    onScaleChange?.(view.scale)
  }, [onScaleChange, view.scale])

  const computeFit = useCallback(() => {
    const rect = viewportRef.current?.getBoundingClientRect()
    if (!rect?.width) return { x: 0, y: 0, scale: 1 }
    const pad = 72
    const width = layout.bounds.maxX - layout.bounds.minX + pad * 2
    const height = layout.bounds.maxY - layout.bounds.minY + pad * 2
    // 窄屏宁可让用户拖动，也不要把字缩到看不清
    const scale = clamp(Math.min(rect.width / width, rect.height / height, 1), 0.5, 1)
    const anchor = layout.nodes.find((item) => item.depth === 0) ?? layout.nodes[0]
    const cx = anchor.x + anchor.box.width / 2
    const cy = anchor.y + anchor.box.height / 2
    return { x: rect.width / 2 - cx * scale, y: rect.height / 2 - cy * scale, scale }
  }, [layout.bounds, layout.nodes])

  useLayoutEffect(() => {
    if (initedRef.current) return
    const rect = viewportRef.current?.getBoundingClientRect()
    if (!rect?.width) return
    initedRef.current = true
    setView(computeFit())
  }, [computeFit])

  const commitTopic = useCallback(
    (id: string, topic: string) => {
      const next = topic.trim()
      if (next) onRootChange(updateNode(root, id, (node) => ({ ...node, topic: next })))
      setEditingId(null)
    },
    [onRootChange, root],
  )

  const addChild = useCallback(
    (parentId: string) => {
      if (readOnly) return
      const child = createNode()
      onRootChange(insertChild(root, parentId, child))
      setSelection({ kind: 'node', id: child.id })
      setDraft('')
      setEditingId(child.id)
    },
    [onRootChange, readOnly, root],
  )

  const addSibling = useCallback(
    (siblingId: string) => {
      if (readOnly) return
      const child = createNode()
      const next = insertSibling(root, siblingId, child)
      if (next === root) return
      onRootChange(next)
      setSelection({ kind: 'node', id: child.id })
      setDraft('')
      setEditingId(child.id)
    },
    [onRootChange, readOnly, root],
  )

  useImperativeHandle(
    ref,
    () => ({
      fit: () => setView(computeFit()),
      zoomBy: (factor: number) => {
        setView((current) => {
          const rect = viewportRef.current?.getBoundingClientRect()
          if (!rect) return current
          const scale = clamp(current.scale * factor, MIN_SCALE, MAX_SCALE)
          return {
            scale,
            x: rect.width / 2 - ((rect.width / 2 - current.x) / current.scale) * scale,
            y: rect.height / 2 - ((rect.height / 2 - current.y) / current.scale) * scale,
          }
        })
      },
      getScale: () => view.scale,
      getViewportSize: () => {
        const rect = viewportRef.current?.getBoundingClientRect()
        return { width: rect?.width ?? 960, height: rect?.height ?? 600 }
      },
      focus: (id: string) => {
        const placed = layoutRef.current.byId.get(id)
        const rect = viewportRef.current?.getBoundingClientRect()
        if (!placed || !rect) return
        setSelection({ kind: 'node', id })
        setView((current) => ({
          ...current,
          x: rect.width / 2 - (placed.x + placed.box.width / 2) * current.scale,
          y: rect.height / 2 - (placed.y + placed.box.height / 2) * current.scale,
        }))
      },
      selectNode: (id: string) => {
        setSelection({ kind: 'node', id })
      },
      addChildToSelection: () => {
        addChild(selection?.kind === 'node' ? selection.id : root.id)
      },
      editSelected: () => {
        const targetId = selection?.kind === 'node' ? selection.id : root.id
        const placed = layoutRef.current.byId.get(targetId)
        if (!placed || (placed.box.hasImage && !placed.node.topic.trim())) return
        setSelection({ kind: 'node', id: targetId })
        setEditingId(targetId)
        setDraft(placed.node.topic)
      },
      removeSelected: () => {
        if (selection?.kind === 'node' && selection.id !== root.id) {
          if (readOnly) return
          onRootChange(removeSubtree(root, selection.id))
          setSelection(null)
          setEditingId(null)
        }
      },
    }),
    [addChild, computeFit, onRootChange, readOnly, root, selection, view.scale],
  )

  const toWorld = useCallback((clientX: number, clientY: number) => {
    const rect = viewportRef.current!.getBoundingClientRect()
    const current = viewRef.current
    return { x: (clientX - rect.left - current.x) / current.scale, y: (clientY - rect.top - current.y) / current.scale }
  }, [])

  const removeNode = useCallback(
    (id: string) => {
      if (readOnly || root.id === id) return
      onRootChange(removeSubtree(root, id))
      setSelection(null)
      setEditingId(null)
    },
    [onRootChange, readOnly, root],
  )

  const removeLink = useCallback(
    (id: string) => {
      if (readOnly) return
      onLinksChange(links.filter((item) => item.id !== id))
      setSelection(null)
    },
    [links, onLinksChange, readOnly],
  )

  const duplicateNode = useCallback(
    (id: string) => {
      if (readOnly) return
      const placed = layout.byId.get(id)
      if (!placed?.parentId) return
      const copy = cloneWithNewIds(placed.node)
      onRootChange(insertSibling(root, id, copy))
      setSelection({ kind: 'node', id: copy.id })
    },
    [layout, onRootChange, readOnly, root],
  )

  const patchStyle = useCallback(
    (patch: Partial<NodeStyle>) => {
      if (readOnly || selection?.kind !== 'node') return
      const id = selection.id
      onRootChange(updateNode(root, id, (node) => ({ ...node, style: { ...(node.style ?? {}), ...patch } })))
    },
    [onRootChange, readOnly, root, selection],
  )

  const patchLine = useCallback(
    (patch: Partial<NodeLine>) => {
      if (readOnly || !selection) return
      if (selection.kind === 'line') {
        const id = selection.id
        onRootChange(updateNode(root, id, (node) => ({ ...node, line: { ...(node.line ?? {}), ...patch } })))
        return
      }
      if (selection.kind === 'link') {
        const id = selection.id
        onLinksChange(links.map((item) => (item.id === id ? { ...item, line: { ...(item.line ?? {}), ...patch } } : item)))
      }
    },
    [links, onLinksChange, onRootChange, readOnly, root, selection],
  )

  // 键盘：Tab 子节点 / Enter 同级节点 / F2 编辑 / Delete 删除
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isEditableTarget(event.target)) return
      if (!selection) return
      if (readOnly) {
        if (event.key === 'Escape') setSelection(null)
        return
      }
      if (event.key === 'Tab' && selection.kind === 'node') {
        event.preventDefault()
        addChild(selection.id)
        return
      }
      if (event.key === 'Enter' && selection.kind === 'node') {
        event.preventDefault()
        addSibling(selection.id)
        return
      }
      if (event.key === 'F2' && selection.kind === 'node') {
        event.preventDefault()
        setEditingId(selection.id)
        setDraft(layout.byId.get(selection.id)?.node.topic ?? '')
        return
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (selection.kind === 'node') {
          event.preventDefault()
          removeNode(selection.id)
          return
        }
        if (selection.kind === 'link') {
          event.preventDefault()
          removeLink(selection.id)
          return
        }
      }
      if (event.key === 'Escape') setSelection(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [addChild, addSibling, layout, readOnly, removeLink, removeNode, selection])

  // 滚轮缩放（Shift + 滚轮横向平移）
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    function onWheel(event: WheelEvent) {
      event.preventDefault()
      const rect = el!.getBoundingClientRect()
      const mx = event.clientX - rect.left
      const my = event.clientY - rect.top
      if (event.shiftKey && !event.ctrlKey && !event.metaKey) {
        setView((current) => ({ ...current, x: current.x - event.deltaY }))
        return
      }
      setView((current) => {
        const factor = Math.exp(-event.deltaY * 0.0015)
        const scale = clamp(current.scale * factor, MIN_SCALE, MAX_SCALE)
        return {
          scale,
          x: mx - ((mx - current.x) / current.scale) * scale,
          y: my - ((my - current.y) / current.scale) * scale,
        }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  function isToolbarTarget(target: EventTarget | null): boolean {
    return target instanceof Element && Boolean(target.closest('[role="toolbar"]'))
  }

  function startBezierDrag(
    event: React.PointerEvent,
    kind: 'line' | 'link',
    id: string,
    which: 'cp1' | 'cp2',
    base: { x: number; y: number },
  ) {
    if (event.button !== 0 || readOnly) return
    event.stopPropagation()
    event.preventDefault()
    hideBarImmediately()

    function updateFromEvent(clientX: number, clientY: number) {
      const world = toWorld(clientX, clientY)
      const next = {
        kind,
        id,
        which,
        cp: { x: Math.round(world.x - base.x), y: Math.round(world.y - base.y) },
      }
      bezierDragRef.current = next
      setBezierDrag(next)
    }

    updateFromEvent(event.clientX, event.clientY)

    function onMove(moveEvent: PointerEvent) {
      updateFromEvent(moveEvent.clientX, moveEvent.clientY)
    }

    function onUp() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      const final = bezierDragRef.current
      bezierDragRef.current = null
      setBezierDrag(null)
      if (!final) return
      if (final.kind === 'line') {
        onRootChange(
          updateNode(root, final.id, (node) => ({
            ...node,
            line: { ...(node.line ?? {}), shape: 'curve', [final.which]: final.cp },
          })),
        )
      } else {
        onLinksChange(
          links.map((item) =>
            item.id === final.id ? { ...item, line: { ...(item.line ?? {}), shape: 'curve', [final.which]: final.cp } } : item,
          ),
        )
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function resetBezierHandles(kind: 'line' | 'link', id: string) {
    if (readOnly) return
    if (kind === 'line') {
      onRootChange(
        updateNode(root, id, (node) => {
          if (!node.line) return node
          const { cp1: _cp1, cp2: _cp2, ...rest } = node.line
          return { ...node, line: Object.keys(rest).length ? rest : undefined }
        }),
      )
    } else {
      onLinksChange(
        links.map((item) => {
          if (item.id !== id || !item.line) return item
          const { cp1: _cp1, cp2: _cp2, ...rest } = item.line
          return { ...item, line: Object.keys(rest).length ? rest : undefined }
        }),
      )
    }
  }

  function startPan(event: React.PointerEvent) {
    if (event.button !== 0) return
    if (isEditableTarget(event.target)) return
    if (isToolbarTarget(event.target)) return
    const startX = event.clientX
    const startY = event.clientY
    const origin = { ...view }
    let moved = false
    function onMove(moveEvent: PointerEvent) {
      const dx = moveEvent.clientX - startX
      const dy = moveEvent.clientY - startY
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true
      if (moved) setView({ ...origin, x: origin.x + dx, y: origin.y + dy })
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setPanning(false)
      if (!moved) setSelection(null)
    }
    setPanning(true)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function startNodeDrag(event: React.PointerEvent, placed: PlacedNode) {
    if (event.button !== 0) return
    event.stopPropagation()
    const id = placed.node.id
    const startX = event.clientX
    const startY = event.clientY

    if (readOnly) {
      setSelection({ kind: 'node', id })
      return
    }

    let moved = false
    dragDeltaRef.current = { dx: 0, dy: 0 }

    function onMove(moveEvent: PointerEvent) {
      const rawDx = moveEvent.clientX - startX
      const rawDy = moveEvent.clientY - startY
      if (!moved && Math.hypot(rawDx, rawDy) < 4) return
      moved = true
      const scale = viewRef.current.scale
      const dx = rawDx / scale
      const dy = rawDy / scale
      dragDeltaRef.current = { dx, dy }
      setDrag({ id, dx, dy })
    }

    function onUp() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      const { dx, dy } = dragDeltaRef.current
      dragDeltaRef.current = { dx: 0, dy: 0 }
      setDrag(null)
      if (!moved) {
        setSelection({ kind: 'node', id })
        showBar()
        return
      }
      hideBarImmediately()
      onRootChange(
        updateNode(root, id, (node) => ({
          ...node,
          offset: {
            x: Math.round((node.offset?.x ?? 0) + dx),
            y: Math.round((node.offset?.y ?? 0) + dy),
          },
        })),
      )
      setSelection({ kind: 'node', id })
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function startConnect(event: React.PointerEvent, placed: PlacedNode, fromSide: HandleSide) {
    if (event.button !== 0 || readOnly) return
    event.stopPropagation()
    event.preventDefault()
    hideBarImmediately()

    const fromId = placed.node.id
    const origin = handleAnchor(placed, fromSide)
    connectSnapRef.current = null
    setConnect({ fromId, fromSide, toX: origin.x, toY: origin.y, snap: null })

    function findSnap(world: { x: number; y: number }): ConnectState['snap'] {
      let best: { toId: string; toSide: HandleSide; x: number; y: number; dist: number } | null = null
      for (const item of layoutRef.current.nodes) {
        if (item.node.id === fromId) continue
        for (const side of HANDLE_SIDES) {
          const anchor = handleAnchor(item, side)
          const dist = Math.hypot(world.x - anchor.x, world.y - anchor.y)
          if (dist <= 24 && (!best || dist < best.dist)) {
            best = { toId: item.node.id, toSide: side, x: anchor.x, y: anchor.y, dist }
          }
        }
      }
      if (best) return { toId: best.toId, toSide: best.toSide, x: best.x, y: best.y }

      for (const item of layoutRef.current.nodes) {
        if (item.node.id === fromId) continue
        if (
          world.x >= item.x - 10 &&
          world.x <= item.x + item.box.width + 10 &&
          world.y >= item.y - 10 &&
          world.y <= item.y + item.box.height + 10
        ) {
          let sideBest: { toSide: HandleSide; x: number; y: number; dist: number } | null = null
          for (const side of HANDLE_SIDES) {
            const anchor = handleAnchor(item, side)
            const dist = Math.hypot(world.x - anchor.x, world.y - anchor.y)
            if (!sideBest || dist < sideBest.dist) {
              sideBest = { toSide: side, x: anchor.x, y: anchor.y, dist }
            }
          }
          if (sideBest) return { toId: item.node.id, toSide: sideBest.toSide, x: sideBest.x, y: sideBest.y }
        }
      }
      return null
    }

    function onMove(moveEvent: PointerEvent) {
      const world = toWorld(moveEvent.clientX, moveEvent.clientY)
      const snap = findSnap(world)
      connectSnapRef.current = snap
      setConnect({
        fromId,
        fromSide,
        toX: snap ? snap.x : world.x,
        toY: snap ? snap.y : world.y,
        snap,
      })
    }

    function onUp() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      const snap = connectSnapRef.current
      connectSnapRef.current = null
      setConnect(null)
      if (!snap || snap.toId === fromId) return

      const existing = links.find(
        (item) =>
          item.fromId === fromId &&
          item.fromSide === fromSide &&
          item.toId === snap.toId &&
          item.toSide === snap.toSide,
      )
      if (existing) {
        setSelection({ kind: 'link', id: existing.id })
        return
      }
      const created: MindLink = {
        id: makeId(),
        fromId,
        fromSide,
        toId: snap.toId,
        toSide: snap.toSide,
      }
      onLinksChange([...links, created])
      setSelection({ kind: 'link', id: created.id })
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <div
      ref={viewportRef}
      className={s.viewport}
      data-panning={panning || undefined}
      style={{
        '--bar-max': `${Math.max(240, viewportWidth - 16)}px`,
      } as React.CSSProperties}
      onPointerDown={startPan}
    >
      <div className={s.stage} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
        <svg className={s.edgeLayer} width={1} height={1} aria-hidden="true">
          {layout.edges.map((edge) => {
            const active = selection?.kind === 'line' && selection.id === edge.child.node.id
            const previewLine =
              active && bezierDrag?.kind === 'line' && bezierDrag.id === edge.child.node.id
                ? { ...(edge.child.node.line ?? {}), shape: 'curve' as const, [bezierDrag.which]: bezierDrag.cp }
                : edge.child.node.line
            const geo = buildEdge({ ...edge, child: { ...edge.child, node: { ...edge.child.node, line: previewLine } } })
            const line = resolveLine(previewLine)
            const color = line.color || 'var(--map-edge, #0b0c0e)'
            const markerId = `arw-${edge.child.node.id}`
            return (
              <g key={edge.child.node.id}>
                <defs>
                  <marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill={color} />
                  </marker>
                </defs>
                <path
                  className={s.edgeHit}
                  d={geo.d}
                  stroke="transparent"
                  strokeWidth={Math.max(14, geo.width * 5)}
                  onPointerDown={(event) => event.stopPropagation()}
                  onPointerEnter={() => {
                    if (active) clearFadeTimer()
                  }}
                  onPointerLeave={() => {
                    if (active && barVisible) scheduleFade()
                  }}
                  onClick={() => {
                    setSelection({ kind: 'line', id: edge.child.node.id })
                    showBar()
                  }}
                />
                <path
                  className={`${s.edgePath} ${active ? s.edgeSelected : ''}`}
                  d={geo.d}
                  stroke={color}
                  strokeWidth={active ? geo.width + 0.6 : geo.width}
                  strokeOpacity={geo.tapered ? 0.9 : 0.55}
                  strokeDasharray={geo.dash}
                  strokeLinecap="round"
                  fill={geo.tapered ? color : 'none'}
                  fillOpacity={geo.tapered ? 0.16 : undefined}
                  markerEnd={geo.arrow === 'end' || geo.arrow === 'both' ? `url(#${markerId})` : undefined}
                  markerStart={geo.arrow === 'start' || geo.arrow === 'both' ? `url(#${markerId})` : undefined}
                />
                {!readOnly && active && (
                  <>
                    <line className={s.bezierGuide} x1={geo.start.x} y1={geo.start.y} x2={geo.c1.x} y2={geo.c1.y} />
                    <line className={s.bezierGuide} x1={geo.end.x} y1={geo.end.y} x2={geo.c2.x} y2={geo.c2.y} />
                    <circle
                      className={s.bezierHandle}
                      cx={geo.c1.x}
                      cy={geo.c1.y}
                      r={5.5}
                      onPointerDown={(event) => startBezierDrag(event, 'line', edge.child.node.id, 'cp1', geo.baseC1)}
                      onDoubleClick={() => resetBezierHandles('line', edge.child.node.id)}
                    />
                    <circle
                      className={s.bezierHandle}
                      cx={geo.c2.x}
                      cy={geo.c2.y}
                      r={5.5}
                      onPointerDown={(event) => startBezierDrag(event, 'line', edge.child.node.id, 'cp2', geo.baseC2)}
                      onDoubleClick={() => resetBezierHandles('line', edge.child.node.id)}
                    />
                  </>
                )}
              </g>
            )
          })}

          {links.map((link) => {
            const fromPlaced = layout.byId.get(link.fromId)
            const toPlaced = layout.byId.get(link.toId)
            if (!fromPlaced || !toPlaced) return null
            const start = handleAnchor(fromPlaced, link.fromSide)
            const end = handleAnchor(toPlaced, link.toSide)
            const active = selection?.kind === 'link' && selection.id === link.id
            const previewLine =
              active && bezierDrag?.kind === 'link' && bezierDrag.id === link.id
                ? { ...(link.line ?? {}), shape: 'curve' as const, [bezierDrag.which]: bezierDrag.cp }
                : link.line
            const geo = buildFreeLink(start, link.fromSide, end, link.toSide, previewLine)
            const markerId = `arw-link-${link.id}`
            return (
              <g key={`link-${link.id}`}>
                <defs>
                  <marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill={geo.color} />
                  </marker>
                </defs>
                <path
                  className={s.edgeHit}
                  d={geo.d}
                  stroke="transparent"
                  strokeWidth={Math.max(14, geo.width * 5)}
                  onPointerDown={(event) => event.stopPropagation()}
                  onPointerEnter={() => {
                    if (active) clearFadeTimer()
                  }}
                  onPointerLeave={() => {
                    if (active && barVisible) scheduleFade()
                  }}
                  onClick={() => {
                    setSelection({ kind: 'link', id: link.id })
                    showBar()
                  }}
                />
                <path
                  className={`${s.edgePath} ${active ? s.edgeSelected : ''}`}
                  d={geo.d}
                  stroke={geo.color}
                  strokeWidth={active ? geo.width + 0.8 : geo.width}
                  strokeOpacity={geo.tapered ? 0.9 : 0.85}
                  strokeDasharray={geo.dash}
                  strokeLinecap="round"
                  fill={geo.tapered ? geo.color : 'none'}
                  fillOpacity={geo.tapered ? 0.16 : undefined}
                  markerEnd={geo.arrow === 'end' || geo.arrow === 'both' ? `url(#${markerId})` : undefined}
                  markerStart={geo.arrow === 'start' || geo.arrow === 'both' ? `url(#${markerId})` : undefined}
                />
                {!readOnly && active && (
                  <>
                    <line className={s.bezierGuide} x1={geo.start.x} y1={geo.start.y} x2={geo.c1.x} y2={geo.c1.y} />
                    <line className={s.bezierGuide} x1={geo.end.x} y1={geo.end.y} x2={geo.c2.x} y2={geo.c2.y} />
                    <circle
                      className={s.bezierHandle}
                      cx={geo.c1.x}
                      cy={geo.c1.y}
                      r={5.5}
                      onPointerDown={(event) => startBezierDrag(event, 'link', link.id, 'cp1', geo.baseC1)}
                      onDoubleClick={() => resetBezierHandles('link', link.id)}
                    />
                    <circle
                      className={s.bezierHandle}
                      cx={geo.c2.x}
                      cy={geo.c2.y}
                      r={5.5}
                      onPointerDown={(event) => startBezierDrag(event, 'link', link.id, 'cp2', geo.baseC2)}
                      onDoubleClick={() => resetBezierHandles('link', link.id)}
                    />
                  </>
                )}
              </g>
            )
          })}

          {connect &&
            (() => {
              const fromPlaced = layout.byId.get(connect.fromId)
              if (!fromPlaced) return null
              const start = handleAnchor(fromPlaced, connect.fromSide)
              const geo = buildFreeLink(
                start,
                connect.fromSide,
                { x: connect.toX, y: connect.toY },
                connect.snap?.toSide ?? null,
              )
              return (
                <path
                  className={s.edgePath}
                  d={geo.d}
                  stroke="#3b82f6"
                  strokeWidth={2}
                  strokeOpacity={0.85}
                  strokeLinecap="round"
                  fill="none"
                />
              )
            })()}
        </svg>

        {layout.nodes.map((placed) => {
          const { box } = placed
          const isRoot = placed.depth === 0
          const selected = selection?.kind === 'node' && selection.id === placed.node.id
          const dragging = drag?.id === placed.node.id
          const hasChildren = Boolean(placed.node.children?.length)
          const collapsed = placed.node.expanded === false
          return (
            <div
              key={placed.node.id}
              className={s.node}
              data-root={isRoot || undefined}
              data-draggable={!readOnly || undefined}
              data-dragging={dragging || undefined}
              data-connect-target={connect?.snap?.toId === placed.node.id || undefined}
              style={{
                left: placed.x,
                top: placed.y,
                width: box.width,
                height: box.height,
                padding: `${box.padY}px ${box.padX}px`,
                borderRadius: box.radius,
                transform: box.transform || undefined,
                background: !placed.node.style?.background && placed.depth > 0 ? 'var(--map-node-bg, #ffffff)' : box.background,
                color: !placed.node.style?.color && !placed.node.style?.background && placed.depth > 0 ? 'var(--map-node-ink, #18181b)' : box.color,
                fontSize: box.fontSize,
                lineHeight: box.lineHeight,
                fontFamily: box.fontStack,
                fontWeight: box.bold ? 700 : 500,
                fontStyle: box.italic ? 'italic' : 'normal',
                textAlign: box.align,
                border: box.borderWidth
                  ? `${box.borderWidth}px solid ${placed.node.style?.borderColor ? box.borderColor : 'var(--map-node-border, #e4e4e7)'}`
                  : '0 solid transparent',
                boxShadow: selected
                  ? '0 0 0 2px rgba(59, 130, 246, 0.55), 0 4px 14px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.08)'
                  : '0 4px 14px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.08)',
              }}
              onPointerDown={(event) => startNodeDrag(event, placed)}
              onPointerEnter={() => {
                if (selected) clearFadeTimer()
              }}
              onPointerLeave={() => {
                if (selected && barVisible) scheduleFade()
              }}
              onDoubleClick={() => {
                if (readOnly || (box.hasImage && !placed.node.topic.trim())) return
                setEditingId(placed.node.id)
                setDraft(placed.node.topic)
              }}
            >
              {box.hasImage && placed.node.image?.url && (
                <img
                  ref={selected && !placed.node.topic.trim() ? setSelectedImageEl : undefined}
                  className={`${s.nodeThumb} ${!placed.node.topic.trim() ? s.nodeThumbPure : ''}`}
                  src={placed.node.image.url}
                  alt=""
                  draggable={false}
                  style={!placed.node.topic.trim() ? undefined : { height: placed.node.image.height ?? 96 }}
                />
              )}
              {box.lines.map((line, index) => (
                <span key={index} className={s.nodeText}>
                  {line || '\u00a0'}
                </span>
              ))}
              {placed.node.hyperLink && (
                <span className={s.nodeBadges}>
                  <span className={s.nodeBadge} title="链接">
                    <Icon name="link" />
                  </span>
                </span>
              )}
              {!readOnly &&
                HANDLE_SIDES.map((side) => (
                  <span
                    key={side}
                    className={s.nodeHandle}
                    data-side={side}
                    data-snap={(connect?.snap?.toId === placed.node.id && connect.snap.toSide === side) || undefined}
                    aria-hidden="true"
                    onPointerDown={(event) => startConnect(event, placed, side)}
                  />
                ))}
              {hasChildren && (
                <button
                  type="button"
                  className={s.nodeCollapse}
                  data-collapsed={collapsed || undefined}
                  title={collapsed ? '展开' : '折叠'}
                  aria-label={collapsed ? '展开子节点' : '折叠子节点'}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => (onToggleCollapse ? onToggleCollapse(placed.node.id) : onRootChange(toggleCollapse(root, placed.node.id)))}
                >
                  {collapsed ? '+' : '−'}
                </button>
              )}
            </div>
          )
        })}

        {editingPlaced && (
          <textarea
            className={s.editInput}
            autoFocus
            value={draft}
            spellCheck={false}
            style={{
              left: editingPlaced.x,
              top: editingPlaced.y,
              width: editingPlaced.box.width,
              height: editingPlaced.box.height,
              padding: `${editingPlaced.box.padY}px ${editingPlaced.box.padX}px`,
              borderRadius: editingPlaced.box.radius,
              background:
                !editingPlaced.node.style?.background && editingPlaced.depth > 0
                  ? 'var(--map-node-bg, #ffffff)'
                  : editingPlaced.box.background,
              color:
                !editingPlaced.node.style?.color && !editingPlaced.node.style?.background && editingPlaced.depth > 0
                  ? 'var(--map-node-ink, #18181b)'
                  : editingPlaced.box.color,
              fontSize: editingPlaced.box.fontSize,
              lineHeight: editingPlaced.box.lineHeight,
              fontFamily: editingPlaced.box.fontStack,
              fontWeight: editingPlaced.box.bold ? 700 : 500,
              fontStyle: editingPlaced.box.italic ? 'italic' : 'normal',
              textAlign: editingPlaced.box.align,
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => commitTopic(editingPlaced.node.id, draft)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                setEditingId(null)
                return
              }
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                commitTopic(editingPlaced.node.id, draft)
                return
              }
              if (event.key === 'Tab') {
                event.preventDefault()
                commitTopic(editingPlaced.node.id, draft)
                addChild(editingPlaced.node.id)
              }
            }}
          />
        )}
      </div>

      {!readOnly && selectedNode && !editingId && !drag && !connect && (
        <button
          type="button"
          className={s.addFloat}
          style={{
            left: view.x + (selectedNode.x + selectedNode.box.width / 2) * view.scale,
            top: view.y + (selectedNode.y + selectedNode.box.height) * view.scale + 8,
          }}
          title="添加子节点 (Tab)"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => addChild(selectedNode.node.id)}
        >
          <span>
            <Icon name="plus" />
          </span>
          添加
        </button>
      )}

      {!readOnly && selectedNode && !editingId && !drag && !connect && (selectedNode.node.topic.trim() || !selectedNode.node.image?.url) && (() => {
        const centerX = view.x + (selectedNode.x + selectedNode.box.width / 2) * view.scale
        const barTop = view.y + selectedNode.y * view.scale - 18
        const below = barTop < 100
        return (
          <NodeToolbar
            node={selectedNode.node}
            depth={selectedNode.depth}
            left={clampBarLeft(centerX, 430)}
            top={below ? view.y + (selectedNode.y + selectedNode.box.height) * view.scale + 44 : barTop}
            below={below}
            hidden={!barVisible}
            readOnly={readOnly}
            onPointerEnter={() => {
              pointerInBarRef.current = true
              clearFadeTimer()
            }}
            onPointerLeave={() => {
              pointerInBarRef.current = false
              scheduleFade()
            }}
            onStyle={patchStyle}
            onAddChild={() => addChild(selectedNode.node.id)}
            onDuplicate={() => duplicateNode(selectedNode.node.id)}
            onRemove={() => removeNode(selectedNode.node.id)}
            onLink={() => onRequestLink(selectedNode.node)}
            onImage={() => onRequestImage(selectedNode.node)}
          />
        )
      })()}

      {!readOnly && selectedNode && !editingId && !drag && !connect && !selectedNode.node.topic.trim() && selectedNode.node.image?.url && selectedImageEl && (
        <DiaryPhotoEditor
          image={selectedImageEl}
          maxWidth={Math.max(320, Math.round((viewportWidth || 800) * 0.7))}
          onClose={() => setSelection(null)}
          onDelete={() => removeNode(selectedNode.node.id)}
          onApply={async (changes, source) => {
            const targetId = selectedNode.node.id
            const curImg = selectedNode.node.image!
            const curW = curImg.width ?? selectedNode.box.width
            const curH = curImg.height ?? selectedNode.box.height
            if (source) {
              let nextUrl = source
              if (!USE_MOCK && source.startsWith('data:')) {
                const res = await fetch(source)
                const blob = await res.blob()
                const uploaded = await diaryApi.uploadPhoto(blob, makeId())
                nextUrl = uploaded.url
              }
              const img = new Image()
              img.src = source
              await img.decode()
              const nextH = Math.max(48, Math.round(curW * (img.naturalHeight / Math.max(1, img.naturalWidth))))
              onRootChange(updateNode(root, targetId, (n) => ({ ...n, image: { url: nextUrl, width: curW, height: nextH } })))
              return
            }
            const maxW = Math.max(320, Math.round((viewportWidth || 800) * 0.7))
            const nextW = changes.width ? Math.max(60, Math.round((changes.width / 100) * maxW / view.scale)) : curW
            const nextH = changes.ratio ? Math.max(48, Math.round(nextW * changes.ratio)) : curH
            onRootChange(updateNode(root, targetId, (n) => ({ ...n, image: { ...curImg, width: nextW, height: nextH } })))
          }}
        />
      )}

      {!readOnly &&
        selectedLine &&
        !editingId &&
        !drag &&
        !connect &&
        (() => {
          const edge: EdgeGeom | undefined = layout.edges.find((item) => item.child.node.id === selectedLine.node.id)
          if (!edge) return null
          const geo = buildEdge(edge)
          const mid = { x: (geo.start.x + geo.end.x) / 2, y: (geo.start.y + geo.end.y) / 2 }
          const centerX = view.x + mid.x * view.scale
          const barTop = view.y + mid.y * view.scale - 14
          const below = barTop < 60
          return (
            <LineToolbar
              line={selectedLine.node.line ?? {}}
              left={clampBarLeft(centerX, 240)}
              top={below ? view.y + mid.y * view.scale + 18 : barTop}
              below={below}
              hidden={!barVisible}
              readOnly={readOnly}
              onPointerEnter={() => {
                pointerInBarRef.current = true
                clearFadeTimer()
              }}
              onPointerLeave={() => {
                pointerInBarRef.current = false
                scheduleFade()
              }}
              onChange={patchLine}
            />
          )
        })()}

      {!readOnly &&
        selectedLink &&
        !editingId &&
        !drag &&
        !connect &&
        (() => {
          const fromPlaced = layout.byId.get(selectedLink.fromId)
          const toPlaced = layout.byId.get(selectedLink.toId)
          if (!fromPlaced || !toPlaced) return null
          const start = handleAnchor(fromPlaced, selectedLink.fromSide)
          const end = handleAnchor(toPlaced, selectedLink.toSide)
          const geo = buildFreeLink(start, selectedLink.fromSide, end, selectedLink.toSide, selectedLink.line)
          const mid = { x: (geo.start.x + geo.end.x) / 2, y: (geo.start.y + geo.end.y) / 2 }
          const centerX = view.x + mid.x * view.scale
          const barTop = view.y + mid.y * view.scale - 14
          const below = barTop < 60
          return (
            <LineToolbar
              line={selectedLink.line ?? {}}
              left={clampBarLeft(centerX, 240)}
              top={below ? view.y + mid.y * view.scale + 18 : barTop}
              below={below}
              hidden={!barVisible}
              readOnly={readOnly}
              onPointerEnter={() => {
                pointerInBarRef.current = true
                clearFadeTimer()
              }}
              onPointerLeave={() => {
                pointerInBarRef.current = false
                scheduleFade()
              }}
              onChange={patchLine}
              onRemove={() => removeLink(selectedLink.id)}
            />
          )
        })()}

      {!readOnly && <div className={s.hint}>Tab 子节点 · Enter 编辑 · 拖拽节点移动位置 · 滚轮缩放 · Ctrl+Z 撤销</div>}
    </div>
  )
})
