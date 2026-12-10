import { buildBox, type MindNode, type NodeBox } from './model'

export const GAP_X = 72
export const GAP_Y = 14

export interface PlacedNode {
  node: MindNode
  parentId: string | null
  depth: number
  side: 0 | 1
  x: number
  y: number
  box: NodeBox
}

export interface EdgeGeom {
  parent: PlacedNode
  child: PlacedNode
}

export interface LayoutResult {
  nodes: PlacedNode[]
  byId: Map<string, PlacedNode>
  edges: EdgeGeom[]
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
}

function visibleChildren(node: MindNode): MindNode[] {
  if (node.expanded === false) return []
  return node.children ?? []
}

function subtreeSpan(node: MindNode, depth: number, cache: Map<string, number>): number {
  const cached = cache.get(node.id)
  if (cached !== undefined) return cached
  const box = buildBox(node, depth)
  const kids = visibleChildren(node)
  let span = box.height
  if (kids.length) {
    let stack = 0
    for (const kid of kids) stack += subtreeSpan(kid, depth + 1, cache)
    stack += GAP_Y * (kids.length - 1)
    span = Math.max(box.height, stack)
  }
  cache.set(node.id, span)
  return span
}

function layoutSingleTree(
  root: MindNode,
  offsetY: number,
  liveDrag?: { id: string; dx: number; dy: number } | null,
): LayoutResult {
  const cache = new Map<string, number>()
  const placed: PlacedNode[] = []
  const byId = new Map<string, PlacedNode>()

  const rootBox = buildBox(root, 0)
  const rootPlaced: PlacedNode = {
    node: root,
    parentId: null,
    depth: 0,
    side: 1,
    x: 0,
    y: offsetY - rootBox.height / 2,
    box: rootBox,
  }
  placed.push(rootPlaced)
  byId.set(root.id, rootPlaced)

  const sides: Array<{ side: 0 | 1; nodes: MindNode[] }> = [
    { side: 0, nodes: [] },
    { side: 1, nodes: [] },
  ]
  for (const child of visibleChildren(root)) {
    sides[child.direction === 0 ? 0 : 1].nodes.push(child)
  }

  function placeSide(side: 0 | 1, list: MindNode[]) {
    if (!list.length) return
    const spans = list.map((node) => subtreeSpan(node, 1, cache))
    const total = spans.reduce((sum, span) => sum + span, 0) + GAP_Y * (list.length - 1)
    let cursor = offsetY - total / 2
    const parentStack: PlacedNode[] = [rootPlaced]

    const walk = (node: MindNode, depth: number, centerY: number) => {
      const box = buildBox(node, depth)
      const parent = parentStack[parentStack.length - 1]
      const x = side === 1 ? parent.x + parent.box.width + GAP_X : parent.x - GAP_X - box.width
      const item: PlacedNode = {
        node,
        parentId: parent.node.id,
        depth,
        side,
        x,
        y: centerY - box.height / 2,
        box,
      }
      placed.push(item)
      byId.set(node.id, item)

      const kids = visibleChildren(node)
      if (!kids.length) return
      let kidsTotal = 0
      for (const kid of kids) kidsTotal += subtreeSpan(kid, depth + 1, cache)
      kidsTotal += GAP_Y * (kids.length - 1)
      let kidCursor = centerY - kidsTotal / 2
      parentStack.push(item)
      for (const kid of kids) {
        const kidSpan = subtreeSpan(kid, depth + 1, cache)
        walk(kid, depth + 1, kidCursor + kidSpan / 2)
        kidCursor += kidSpan + GAP_Y
      }
      parentStack.pop()
    }

    for (let index = 0; index < list.length; index++) {
      const span = spans[index]
      walk(list[index], 1, cursor + span / 2)
      cursor += span + GAP_Y
    }
  }

  placeSide(1, sides[1].nodes)
  placeSide(0, sides[0].nodes)

  for (const item of placed) {
    const ox = item.node.offset?.x ?? 0
    const oy = item.node.offset?.y ?? 0
    const lx = liveDrag && liveDrag.id === item.node.id ? liveDrag.dx : 0
    const ly = liveDrag && liveDrag.id === item.node.id ? liveDrag.dy : 0
    if (ox || oy || lx || ly) {
      item.x += ox + lx
      item.y += oy + ly
    }
  }

  const edges: EdgeGeom[] = []
  for (const item of placed) {
    if (!item.parentId) continue
    const parent = byId.get(item.parentId)
    if (parent) edges.push({ parent, child: item })
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const item of placed) {
    minX = Math.min(minX, item.x)
    minY = Math.min(minY, item.y)
    maxX = Math.max(maxX, item.x + item.box.width)
    maxY = Math.max(maxY, item.y + item.box.height)
  }

  return { nodes: placed, byId, edges, bounds: { minX, minY, maxX, maxY } }
}

/**
 * 双侧树布局：主根节点在原点，额外自由根节点依次向下独立排布。
 */
export function layoutTree(
  root: MindNode,
  liveDrag?: { id: string; dx: number; dy: number } | null,
  extraRoots?: MindNode[],
): LayoutResult {
  const main = layoutSingleTree(root, 0, liveDrag)
  if (!extraRoots?.length) return main

  const nodes = [...main.nodes]
  const byId = new Map(main.byId)
  const edges = [...main.edges]
  const bounds = { ...main.bounds }
  let nextCenterY = main.bounds.maxY + 110

  for (const extra of extraRoots) {
    const sub = layoutSingleTree(extra, nextCenterY, liveDrag)
    nodes.push(...sub.nodes)
    for (const [k, v] of sub.byId) byId.set(k, v)
    edges.push(...sub.edges)
    bounds.minX = Math.min(bounds.minX, sub.bounds.minX)
    bounds.minY = Math.min(bounds.minY, sub.bounds.minY)
    bounds.maxX = Math.max(bounds.maxX, sub.bounds.maxX)
    bounds.maxY = Math.max(bounds.maxY, sub.bounds.maxY)
    nextCenterY = sub.bounds.maxY + 110
  }

  return { nodes, byId, edges, bounds }
}
