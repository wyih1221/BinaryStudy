import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { buildEdge, resolveLine } from './edges'
import { layoutTree, type EdgeGeom, type PlacedNode } from './layout'
import { Icon } from './icons'
import { LineToolbar } from './LineToolbar'
import { NodeToolbar } from './NodeToolbar'
import {
  createNode,
  insertChild,
  insertSibling,
  isDescendant,
  makeId,
  moveNode,
  removeSubtree,
  toggleCollapse,
  updateNode,
  type MindNode,
  type NodeLine,
  type NodeStyle,
} from './model'
import s from './MindCanvas.module.css'

const MIN_SCALE = 0.2
const MAX_SCALE = 2.5

export interface MindCanvasHandle {
  fit: () => void
  zoomBy: (factor: number) => void
  getScale: () => number
  focus: (id: string) => void
  addChildToSelection: () => void
}

interface MindCanvasProps {
  root: MindNode
  readOnly: boolean
  onRootChange: (root: MindNode) => void
  onToggleCollapse?: (id: string) => void
  onSelectionChange?: (id: string | null) => void
  onScaleChange?: (scale: number) => void
  onRequestNote: (node: MindNode) => void
  onRequestLink: (node: MindNode) => void
  onRequestImage: (node: MindNode) => void
}

type Selection = { kind: 'node'; id: string } | { kind: 'line'; id: string } | null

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
  if (node.children) copy.children = node.children.map(cloneWithNewIds)
  return copy
}

export const MindCanvas = forwardRef<MindCanvasHandle, MindCanvasProps>(function MindCanvas(
  { root, readOnly, onRootChange, onToggleCollapse, onSelectionChange, onScaleChange, onRequestNote, onRequestLink, onRequestImage },
  ref,
) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const initedRef = useRef(false)
  const dragOverRef = useRef<string | null>(null)

  const [view, setView] = useState({ x: 0, y: 0, scale: 1 })
  const [selection, setSelection] = useState<Selection>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [panning, setPanning] = useState(false)
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; over: string | null } | null>(null)
  const [viewportWidth, setViewportWidth] = useState(0)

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

  const layout = useMemo(() => layoutTree(root), [root])
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  const selectedNode = selection?.kind === 'node' ? layout.byId.get(selection.id) ?? null : null
  const selectedLine = selection?.kind === 'line' ? layout.byId.get(selection.id) ?? null : null
  const editingPlaced = editingId ? layout.byId.get(editingId) ?? null : null

  useEffect(() => {
    onSelectionChange?.(selection?.kind === 'node' ? selection.id : null)
  }, [selection, onSelectionChange])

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
      addChildToSelection: () => {
        if (selection?.kind === 'node') addChild(selection.id)
      },
    }),
    [addChild, computeFit, selection, view.scale],
  )

  const toWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = viewportRef.current!.getBoundingClientRect()
      return { x: (clientX - rect.left - view.x) / view.scale, y: (clientY - rect.top - view.y) / view.scale }
    },
    [view],
  )

  const removeNode = useCallback(
    (id: string) => {
      if (readOnly || root.id === id) return
      onRootChange(removeSubtree(root, id))
      setSelection(null)
      setEditingId(null)
    },
    [onRootChange, readOnly, root],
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
      if (readOnly || selection?.kind !== 'line') return
      const id = selection.id
      onRootChange(updateNode(root, id, (node) => ({ ...node, line: { ...(node.line ?? {}), ...patch } })))
    },
    [onRootChange, readOnly, root, selection],
  )

  // 键盘：Tab 子节点 / Enter 编辑 / Delete 删除
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isEditableTarget(event.target)) return
      if (!selection) return
      if (readOnly) {
        if (event.key === 'Escape') setSelection(null)
        return
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        addChild(selection.id)
        return
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        addSibling(selection.id)
        return
      }
      if (event.key === 'F2') {
        event.preventDefault()
        setEditingId(selection.id)
        setDraft(layout.byId.get(selection.id)?.node.topic ?? '')
        return
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selection.kind === 'node') {
        event.preventDefault()
        removeNode(selection.id)
        return
      }
      if (event.key === 'Escape') setSelection(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [addChild, layout, readOnly, removeNode, selection])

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

  function startPan(event: React.PointerEvent) {
    if (event.button !== 0) return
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
    function onMove(moveEvent: PointerEvent) {
      const dx = moveEvent.clientX - startX
      const dy = moveEvent.clientY - startY
      if (!moved && Math.hypot(dx, dy) < 5) return
      moved = true
      const world = toWorld(moveEvent.clientX, moveEvent.clientY)
      let over: string | null = null
      const ordered = [...layout.nodes].sort((a, b) => b.depth - a.depth)
      for (const item of ordered) {
        if (item.node.id === id) continue
        if (isDescendant(root, id, item.node.id)) continue
        if (world.x >= item.x && world.x <= item.x + item.box.width && world.y >= item.y && world.y <= item.y + item.box.height) {
          over = item.node.id
          break
        }
      }
      dragOverRef.current = over
      setDrag({ id, dx, dy, over })
    }

    function onUp() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      const over = dragOverRef.current
      dragOverRef.current = null
      setDrag(null)
      if (!moved) {
        setSelection({ kind: 'node', id })
        return
      }
      if (over) {
        onRootChange(moveNode(root, id, over))
        setSelection({ kind: 'node', id })
      }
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
            const geo = buildEdge(edge)
            const line = resolveLine(edge.child.node.line)
            const color = line.color || '#0b0c0e'
            const active = selection?.kind === 'line' && selection.id === edge.child.node.id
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
                  onClick={() => setSelection({ kind: 'line', id: edge.child.node.id })}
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
              </g>
            )
          })}
        </svg>

        {layout.nodes.map((placed) => {
          const { box } = placed
          const isRoot = placed.depth === 0
          const selected = selection?.kind === 'node' && selection.id === placed.node.id
          const dragging = drag?.id === placed.node.id
          const dropTarget = drag?.over === placed.node.id
          const hasChildren = Boolean(placed.node.children?.length)
          const collapsed = placed.node.expanded === false
          return (
            <div
              key={placed.node.id}
              className={`${s.node} ${dropTarget ? s.nodeDropTarget : ''}`}
              data-root={isRoot || undefined}
              style={{
                left: placed.x,
                top: placed.y,
                width: box.width,
                height: box.height,
                padding: `${box.padY}px ${box.padX}px`,
                borderRadius: box.radius,
                transform: box.transform || undefined,
                background: box.background,
                color: box.color,
                fontSize: box.fontSize,
                lineHeight: box.lineHeight,
                fontFamily: box.fontStack,
                fontWeight: box.bold ? 700 : 500,
                fontStyle: box.italic ? 'italic' : 'normal',
                textAlign: box.align,
                border: box.borderWidth ? `${box.borderWidth}px solid ${box.borderColor}` : '0 solid transparent',
                boxShadow: selected
                  ? '0 0 0 2px rgba(59, 130, 246, 0.55), 0 4px 14px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.08)'
                  : '0 4px 14px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.08)',
                opacity: dragging ? 0.3 : 1,
              }}
              onPointerDown={(event) => startNodeDrag(event, placed)}
              onDoubleClick={() => {
                if (readOnly) return
                setEditingId(placed.node.id)
                setDraft(placed.node.topic)
              }}
            >
              {box.hasImage && placed.node.image?.url && (
                <img
                  className={s.nodeThumb}
                  src={placed.node.image.url}
                  alt=""
                  draggable={false}
                  style={{ height: placed.node.image.height ?? 96 }}
                />
              )}
              {box.lines.map((line, index) => (
                <span key={index} className={s.nodeText}>
                  {line || '\u00a0'}
                </span>
              ))}
              {(placed.node.note || placed.node.hyperLink) && (
                <span className={s.nodeBadges}>
                  {placed.node.note && (
                    <span className={s.nodeBadge} title="备注">
                      <Icon name="note" />
                    </span>
                  )}
                  {placed.node.hyperLink && (
                    <span className={s.nodeBadge} title="链接">
                      <Icon name="link" />
                    </span>
                  )}
                </span>
              )}
              {!readOnly && (
                <>
                  <span className={s.nodeHandle} data-side="top" aria-hidden="true" />
                  <span className={s.nodeHandle} data-side="bottom" aria-hidden="true" />
                  <span className={s.nodeHandle} data-side="left" aria-hidden="true" />
                  <span className={s.nodeHandle} data-side="right" aria-hidden="true" />
                </>
              )}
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

        {drag &&
          (() => {
            const placed = layout.byId.get(drag.id)
            if (!placed) return null
            return (
              <div
                className={`${s.node} ${s.nodeGhost}`}
                style={{
                  left: placed.x + drag.dx / view.scale,
                  top: placed.y + drag.dy / view.scale,
                  width: placed.box.width,
                  height: placed.box.height,
                  padding: `${placed.box.padY}px ${placed.box.padX}px`,
                  borderRadius: placed.box.radius,
                  transform: placed.box.transform || undefined,
                  background: placed.box.background,
                  color: placed.box.color,
                  fontSize: placed.box.fontSize,
                  lineHeight: placed.box.lineHeight,
                  fontFamily: placed.box.fontStack,
                  fontWeight: placed.box.bold ? 700 : 500,
                  fontStyle: placed.box.italic ? 'italic' : 'normal',
                  textAlign: placed.box.align,
                  border: placed.box.borderWidth ? `${placed.box.borderWidth}px solid ${placed.box.borderColor}` : '0 solid transparent',
                  boxShadow: '0 14px 30px -12px rgba(9, 9, 11, 0.5)',
                }}
              >
                {placed.box.lines.map((line, index) => (
                  <span key={index} className={s.nodeText}>
                    {line || '\u00a0'}
                  </span>
                ))}
              </div>
            )
          })()}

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
              background: editingPlaced.box.background,
              color: editingPlaced.box.color,
              fontSize: editingPlaced.box.fontSize,
              lineHeight: editingPlaced.box.lineHeight,
              fontFamily: editingPlaced.box.fontStack,
              fontWeight: editingPlaced.box.bold ? 700 : 500,
              fontStyle: editingPlaced.box.italic ? 'italic' : 'normal',
              textAlign: editingPlaced.box.align,
            }}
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

      {!readOnly && selectedNode && !editingId && !drag && (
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

      {!readOnly && selectedNode && !editingId && !drag && (() => {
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
          readOnly={readOnly}
          onStyle={patchStyle}
          onAddChild={() => addChild(selectedNode.node.id)}
          onDuplicate={() => duplicateNode(selectedNode.node.id)}
          onRemove={() => removeNode(selectedNode.node.id)}
          onNote={() => onRequestNote(selectedNode.node)}
          onLink={() => onRequestLink(selectedNode.node)}
          onImage={() => onRequestImage(selectedNode.node)}
        />
        )
      })()}

      {!readOnly &&
        selectedLine &&
        !editingId &&
        !drag &&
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
              left={clampBarLeft(centerX, 640)}
              top={below ? view.y + mid.y * view.scale + 18 : barTop}
              below={below}
              readOnly={readOnly}
              onChange={patchLine}
            />
          )
        })()}

      {!readOnly && <div className={s.hint}>Tab 子节点 · Enter 编辑 · 拖拽节点调整层级 · 滚轮缩放 · Ctrl+Z 撤销</div>}
    </div>
  )
})
