import type { EdgeGeom, PlacedNode } from './layout'
import { DEFAULT_LINE, type HandleSide, type LineBend, type LineShape, type NodeLine } from './model'

const BEND_FACTOR: Record<LineBend, number> = { S: 0.34, M: 0.58, L: 0.92 }

export interface EdgeStyle {
  color: string
  width: number
  dash: string | undefined
  shape: LineShape
  bend: LineBend
  arrow: NodeLine['arrow']
  start: { x: number; y: number }
  end: { x: number; y: number }
  c1: { x: number; y: number }
  c2: { x: number; y: number }
  baseC1: { x: number; y: number }
  baseC2: { x: number; y: number }
  d: string
  tapered: string | null
}

export function resolveLine(line: NodeLine | undefined): Required<Omit<NodeLine, 'color' | 'cp1' | 'cp2'>> & { color: string } {
  return {
    color: line?.color ?? DEFAULT_LINE.color,
    width: line?.width ?? DEFAULT_LINE.width,
    dash: line?.dash ?? DEFAULT_LINE.dash,
    shape: line?.shape ?? DEFAULT_LINE.shape,
    bend: line?.bend ?? DEFAULT_LINE.bend,
    arrow: line?.arrow ?? DEFAULT_LINE.arrow,
  }
}

export function dashArray(dash: NodeLine['dash'], width: number): string | undefined {
  if (dash === 'dashed') return `${Math.max(6, width * 3.4)} ${Math.max(4, width * 2.4)}`
  if (dash === 'dotted') return `0.1 ${Math.max(4, width * 2.6)}`
  return undefined
}

/** 从父节点朝子节点一侧的边缘中点，到子节点朝向父节点一侧的边缘中点。 */
export function edgeAnchors(edge: EdgeGeom) {
  const { parent, child } = edge
  const py = parent.y + parent.box.height / 2
  const cy = child.y + child.box.height / 2
  const dx = child.x + child.box.width / 2 - (parent.x + parent.box.width / 2)
  const side = Math.abs(dx) > 12 ? (dx >= 0 ? 1 : 0) : child.side
  if (side === 1) {
    return {
      start: { x: parent.x + parent.box.width, y: py },
      end: { x: child.x, y: cy },
      forward: 1,
    }
  }
  return {
    start: { x: parent.x, y: py },
    end: { x: child.x + child.box.width, y: cy },
    forward: -1,
  }
}

const SIDE_NORMALS: Record<HandleSide, { x: number; y: number }> = {
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
}

export function handleAnchor(placed: PlacedNode, side: HandleSide): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: placed.x + placed.box.width / 2, y: placed.y }
    case 'bottom':
      return { x: placed.x + placed.box.width / 2, y: placed.y + placed.box.height }
    case 'left':
      return { x: placed.x, y: placed.y + placed.box.height / 2 }
    case 'right':
      return { x: placed.x + placed.box.width, y: placed.y + placed.box.height / 2 }
  }
}

export function buildFreeLink(
  start: { x: number; y: number },
  fromSide: HandleSide,
  end: { x: number; y: number },
  toSide: HandleSide | null,
  rawLine?: NodeLine,
): EdgeStyle {
  const line = resolveLine(rawLine)
  const color = line.color || '#3b82f6'
  const n1 = SIDE_NORMALS[fromSide]
  const n2 = toSide ? SIDE_NORMALS[toSide] : null
  const dist = Math.min(180, Math.max(40, Math.hypot(end.x - start.x, end.y - start.y) * BEND_FACTOR[line.bend]))
  let baseC1 = { x: start.x + n1.x * dist, y: start.y + n1.y * dist }
  let baseC2 = n2
    ? { x: end.x + n2.x * dist, y: end.y + n2.y * dist }
    : { x: end.x - (end.x - start.x) * 0.2, y: end.y - (end.y - start.y) * 0.2 }
  // 同一节点上下或左右对向自连时，控制点若与线段共线会压扁成直线，向外侧偏移形成圆弧
  if (n2 && n1.x + n2.x === 0 && n1.y + n2.y === 0) {
    if (n1.x !== 0 && Math.abs(start.y - end.y) < 4) {
      baseC1 = { x: start.x + n1.x * 56, y: start.y - 52 }
      baseC2 = { x: end.x + n2.x * 56, y: end.y - 52 }
    } else if (n1.y !== 0 && Math.abs(start.x - end.x) < 4) {
      baseC1 = { x: start.x + 56, y: start.y + n1.y * 56 }
      baseC2 = { x: end.x + 56, y: end.y + n2.y * 56 }
    }
  }
  const c1 = { x: baseC1.x + (rawLine?.cp1?.x ?? 0), y: baseC1.y + (rawLine?.cp1?.y ?? 0) }
  const c2 = { x: baseC2.x + (rawLine?.cp2?.x ?? 0), y: baseC2.y + (rawLine?.cp2?.y ?? 0) }
  const midX = (start.x + end.x) / 2
  const midY = (start.y + end.y) / 2
  let d = ''
  let tapered: string | null = null

  switch (line.shape) {
    case 'straight':
      d = `M ${start.x} ${start.y} L ${end.x} ${end.y}`
      break
    case 'elbow':
      d = fromSide === 'left' || fromSide === 'right'
        ? `M ${start.x} ${start.y} H ${midX} V ${end.y} H ${end.x}`
        : `M ${start.x} ${start.y} V ${midY} H ${end.x} V ${end.y}`
      break
    case 'step':
      d = `M ${start.x} ${start.y} L ${c1.x} ${c1.y} L ${c2.x} ${c2.y} L ${end.x} ${end.y}`
      break
    case 'wave': {
      const len = Math.max(1, Math.hypot(end.x - start.x, end.y - start.y))
      const nx = -(end.y - start.y) / len
      const ny = (end.x - start.x) / len
      const amp = Math.min(18, Math.max(8, len * 0.08))
      const q1 = { x: start.x + (end.x - start.x) * 0.25 + nx * amp, y: start.y + (end.y - start.y) * 0.25 + ny * amp }
      const q2 = { x: start.x + (end.x - start.x) * 0.75 - nx * amp, y: start.y + (end.y - start.y) * 0.75 - ny * amp }
      d = `M ${start.x} ${start.y} C ${q1.x} ${q1.y}, ${q2.x} ${q2.y}, ${end.x} ${end.y}`
      break
    }
    case 'taper': {
      const len = Math.max(1, Math.hypot(end.x - start.x, end.y - start.y))
      const nx = (-(end.y - start.y) / len) * 5
      const ny = ((end.x - start.x) / len) * 5
      tapered = `M ${start.x + nx} ${start.y + ny} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y} C ${c2.x} ${c2.y}, ${c1.x} ${c1.y}, ${start.x - nx} ${start.y - ny} Z`
      d = tapered
      break
    }
    case 'curve':
    default:
      d = `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`
      break
  }

  return {
    color,
    width: line.width,
    dash: dashArray(line.dash, line.width),
    shape: line.shape,
    bend: line.bend,
    arrow: line.arrow,
    start,
    end,
    c1,
    c2,
    baseC1,
    baseC2,
    d,
    tapered,
  }
}

export function buildEdge(edge: EdgeGeom): EdgeStyle {
  const line = resolveLine(edge.child.node.line)
  const { start, end, forward } = edgeAnchors(edge)
  const span = Math.abs(end.x - start.x)
  const dx = Math.max(18, span * BEND_FACTOR[line.bend])
  const baseC1 = { x: start.x + forward * dx, y: start.y }
  const baseC2 = { x: end.x - forward * dx, y: end.y }
  const c1 = { x: baseC1.x + (edge.child.node.line?.cp1?.x ?? 0), y: baseC1.y + (edge.child.node.line?.cp1?.y ?? 0) }
  const c2 = { x: baseC2.x + (edge.child.node.line?.cp2?.x ?? 0), y: baseC2.y + (edge.child.node.line?.cp2?.y ?? 0) }
  const midX = (start.x + end.x) / 2
  const midY = (start.y + end.y) / 2
  let d = ''
  let tapered: string | null = null

  switch (line.shape) {
    case 'straight':
      d = `M ${start.x} ${start.y} L ${end.x} ${end.y}`
      break
    case 'elbow':
      d = `M ${start.x} ${start.y} H ${midX} V ${end.y} H ${end.x}`
      break
    case 'step': {
      const rise = Math.max(10, Math.abs(end.y - start.y) / 2)
      const dir = end.y >= start.y ? 1 : -1
      d = `M ${start.x} ${start.y} H ${start.x + forward * dx * 0.6} V ${midY - dir * rise * 0.4} H ${end.x - forward * dx * 0.6} V ${end.y} H ${end.x}`
      break
    }
    case 'wave': {
      const amp = Math.min(11, Math.max(5, Math.abs(end.y - start.y) / 3))
      const q1 = { x: start.x + forward * span * 0.18, y: start.y - amp }
      const q2 = { x: start.x + forward * span * 0.3, y: start.y + amp }
      const q3 = { x: end.x - forward * span * 0.24, y: end.y - amp }
      d = `M ${start.x} ${start.y} C ${q1.x} ${q1.y}, ${q2.x} ${q2.y}, ${midX} ${midY} S ${q3.x} ${q3.y}, ${end.x} ${end.y}`
      break
    }
    case 'taper': {
      const half = Math.max(4, edge.parent.box.height * 0.22)
      const top = start.y - half
      const bottom = start.y + half
      tapered = `M ${start.x} ${top} C ${start.x + forward * dx} ${top}, ${end.x - forward * dx} ${end.y}, ${end.x} ${end.y} C ${end.x - forward * dx} ${end.y}, ${start.x + forward * dx} ${bottom}, ${start.x} ${bottom} Z`
      d = tapered
      break
    }
    case 'curve':
    default:
      d = `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`
      break
  }

  return {
    color: line.color,
    width: line.width,
    dash: dashArray(line.dash, line.width),
    shape: line.shape,
    bend: line.bend,
    arrow: line.arrow,
    start,
    end,
    c1,
    c2,
    baseC1,
    baseC2,
    d,
    tapered,
  }
}
