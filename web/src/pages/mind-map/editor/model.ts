/**
 * 思维导图数据模型。
 *
 * 读入兼容 mind-elixir 的 nodeData 结构（官方 408 导图就是这个格式），
 * 写出使用同一棵树，附加的节点/连线样式留在 node.style / node.line 上，
 * 旧字段（topic / id / children / direction / expanded / hyperLink / image / note）保持原义。
 */

export type AlignKey = 'left' | 'center' | 'right'
export type BulletKey = 'none' | 'disc' | 'decimal'
export type ShapeKey = 'rect' | 'tilt' | 'cloud' | 'blob'
export type FontKey = 'inter' | 'serif' | 'mono' | 'hand'

export type LineShape = 'curve' | 'taper' | 'wave' | 'elbow' | 'step' | 'straight'
export type LineDash = 'solid' | 'dashed' | 'dotted'
export type LineArrow = 'none' | 'start' | 'end' | 'both'
export type LineBend = 'S' | 'M' | 'L'
export type HandleSide = 'top' | 'bottom' | 'left' | 'right'

export interface NodeOffset {
  x: number
  y: number
}

export interface MindLink {
  id: string
  fromId: string
  fromSide: HandleSide
  toId: string
  toSide: HandleSide
  line?: NodeLine
}

export interface NodeStyle {
  background?: string
  color?: string
  fontSize?: number
  fontFamily?: FontKey
  bold?: boolean
  italic?: boolean
  /** 圆角像素值，999 表示胶囊 */
  radius?: number
  borderColor?: string
  borderWidth?: number
  shape?: ShapeKey
  align?: AlignKey
  bullet?: BulletKey
}

export interface NodeLine {
  color?: string
  width?: number
  dash?: LineDash
  shape?: LineShape
  bend?: LineBend
  arrow?: LineArrow
  cp1?: { x: number; y: number }
  cp2?: { x: number; y: number }
}

export interface MindNode {
  id: string
  topic: string
  children?: MindNode[]
  /** 0 = 左侧，1 = 右侧；读入旧数据时用它决定分支朝向 */
  direction?: 0 | 1
  expanded?: boolean
  style?: NodeStyle
  line?: NodeLine
  offset?: NodeOffset
  note?: string
  hyperLink?: string
  image?: { url: string; width?: number; height?: number }
}

export interface MindDoc {
  version?: number
  direction?: number
  nodeData: MindNode
  extraRoots?: MindNode[]
  links?: MindLink[]
  meta?: Record<string, unknown>
}

export type CanvasBgPattern = 'blank' | 'dots' | 'grid' | 'ruled'

export function canvasBackground(meta: MindDoc['meta']): { canvasBg?: string; canvasPattern: CanvasBgPattern } {
  const pattern = meta?.canvasPattern
  return {
    canvasBg: typeof meta?.canvasBg === 'string' ? meta.canvasBg : undefined,
    canvasPattern: pattern === 'dots' || pattern === 'grid' || pattern === 'ruled' ? pattern : 'blank',
  }
}

export const DEFAULT_LINE: Required<Pick<NodeLine, 'color' | 'width' | 'dash' | 'shape' | 'bend' | 'arrow'>> = {
  color: '',
  width: 1.5,
  dash: 'solid',
  shape: 'curve',
  bend: 'M',
  arrow: 'none',
}

export const RADIUS_STEPS = [
  { label: 'Square', value: 0 },
  { label: 'Tight', value: 2 },
  { label: 'Small', value: 6 },
  { label: 'Soft', value: 12 },
  { label: 'Round', value: 20 },
  { label: 'Pill', value: 999 },
] as const

export const BORDER_COLORS = ['#e4e4e7', '#a1a1aa', '#52525b', '#1c1c1e', '#3b82f6', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#10b981'] as const

export const BORDER_WIDTHS = [0, 1, 1.5, 2, 3, 4] as const
export const MAX_BORDER_WIDTH = 16

export const BG_PRESETS = ['#ffffff', '#1c1c1e', '#fef3c7', '#dbeafe', '#dcfce7', '#fce7f3', '#f3e8ff'] as const

export const TEXT_PRESETS = ['#18181b', '#ffffff', '#3b82f6', '#ef4444', '#10b981', '#8b5cf6'] as const

export const FONT_SIZES = [12, 13, 14, 16, 18, 20, 24] as const

export const FONT_OPTIONS: Array<{ key: FontKey; label: string; stack: string }> = [
  { key: 'inter', label: 'Inter', stack: 'Inter, -apple-system, "Segoe UI", "PingFang SC", sans-serif' },
  { key: 'serif', label: 'Serif', stack: 'Georgia, "Songti SC", "SimSun", serif' },
  { key: 'mono', label: 'Mono', stack: '"JetBrains Mono", "Fira Code", ui-monospace, monospace' },
  { key: 'hand', label: 'Hand', stack: '"Segoe Script", "Bradley Hand", "Comic Sans MS", cursive' },
]

export const SHAPE_OPTIONS: Array<{ key: ShapeKey; label: string }> = [
  { key: 'rect', label: '直角矩形' },
  { key: 'tilt', label: '轻微倾斜' },
  { key: 'cloud', label: '云朵' },
  { key: 'blob', label: '豆形' },
]

export const IRREGULAR_SHAPES = {
  cloud: 'M.20 .86 C.10 .87 .025 .76 .025 .59 C.025 .47 .075 .40 .13 .37 C.13 .26 .20 .18 .29 .19 C.34 .09 .44 .08 .51 .15 C.59 .08 .68 .11 .74 .20 C.84 .19 .91 .29 .92 .41 C.99 .47 .99 .63 .96 .72 C.92 .83 .83 .87 .75 .85 C.68 .94 .56 .95 .48 .89 C.38 .94 .29 .91 .20 .86 Z',
  blob: 'M.035 .60 C.13 .35 .38 .22 .64 .22 C.79 .22 .90 .32 .975 .47 C.89 .68 .67 .80 .42 .82 C.24 .83 .09 .76 .035 .60 Z',
}

export const STYLE_PRESETS: Array<{ label: string; background: string; color: string }> = [
  { label: 'Minimal', background: '#ffffff', color: '#3f3f46' },
  { label: 'Ink', background: '#1c1c1e', color: '#ffffff' },
  { label: 'Blush', background: '#fce7f3', color: '#9d174d' },
  { label: 'Sky', background: '#dbeafe', color: '#1e40af' },
  { label: 'Mint', background: '#dcfce7', color: '#166534' },
  { label: 'Lavender', background: '#ede9ff', color: '#5b21b6' },
  { label: 'Honey', background: '#fef3c7', color: '#92400e' },
  { label: 'Ocean', background: '#1e3a5f', color: '#ffffff' },
]

export const LINE_WIDTHS = [1.5, 2, 3, 4] as const

export const LINE_COLORS = [
  { label: '墨灰', value: '' },
  { label: '晴蓝', value: '#3b82f6' },
  { label: '藤紫', value: '#8b5cf6' },
  { label: '碧青', value: '#10b981' },
  { label: '琥珀', value: '#f59e0b' },
  { label: '珊瑚', value: '#ef4444' },
] as const

export const NODE_COLORS = [
  { label: '深墨', bg: '#0b0c0e', fg: '#ffffff' },
  { label: '纯白', bg: '#ffffff', fg: '#0b0c0e' },
  { label: '淡紫', bg: '#ede9fe', fg: '#4c1d95' },
  { label: '薄荷', bg: '#d1fae5', fg: '#065f46' },
  { label: '天青', bg: '#dbeafe', fg: '#1e40af' },
  { label: '暖杏', bg: '#fef3c7', fg: '#92400e' },
  { label: '珊瑚', bg: '#fee2e2', fg: '#991b1b' },
  { label: '玫粉', bg: '#fce7f3', fg: '#9d174d' },
] as const

export const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'

export function makeId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

export function createNode(topic = '新想法'): MindNode {
  return { id: makeId(), topic }
}

export function createDoc(topic = '中心思想'): MindDoc {
  return { version: 2, direction: 2, nodeData: { id: makeId(), topic } }
}

/** 旧数据里 fontSize 是 '14px'，fontWeight 是 '600'，这里统一成新模型。 */
function normalizeStyle(raw: unknown): NodeStyle | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const src = raw as Record<string, unknown>
  const style: NodeStyle = {}
  if (typeof src.background === 'string' && src.background) style.background = src.background
  if (typeof src.color === 'string' && src.color) style.color = src.color
  if (typeof src.fontSize === 'number') style.fontSize = src.fontSize
  else if (typeof src.fontSize === 'string') {
    const n = Number.parseFloat(src.fontSize)
    if (Number.isFinite(n)) style.fontSize = n
  }
  const weight = String(src.fontWeight ?? '')
  if (weight === '600' || weight === '700' || weight === 'bold') style.bold = true
  if (String(src.fontStyle ?? '') === 'italic') style.italic = true
  if (typeof src.radius === 'number') style.radius = src.radius
  else if (src.radius === 'sharp') style.radius = 6
  else if (src.radius === 'round') style.radius = 12
  else if (src.radius === 'pill') style.radius = 999
  // 旧版「形状」是描边/实心/无底，映射到边框宽度
  if (src.variant === 'outline') {
    style.borderWidth = 1
    style.borderColor = '#e4e4e7'
  } else if (src.variant === 'solid') style.borderWidth = 0
  else if (src.variant === 'ghost') {
    style.borderWidth = 0
    style.background = 'transparent'
  }
  if (typeof src.borderWidth === 'number') style.borderWidth = src.borderWidth
  if (typeof src.borderColor === 'string' && src.borderColor) style.borderColor = src.borderColor
  if (src.shape === 'rect' || src.shape === 'tilt' || src.shape === 'cloud' || src.shape === 'blob') style.shape = src.shape
  if (src.fontFamily === 'inter' || src.fontFamily === 'serif' || src.fontFamily === 'mono' || src.fontFamily === 'hand') style.fontFamily = src.fontFamily
  const align = String(src.align ?? '')
  if (align === 'left' || align === 'center' || align === 'right') style.align = align
  const bullet = String(src.bullet ?? '')
  if (bullet === 'none' || bullet === 'disc' || bullet === 'decimal') style.bullet = bullet
  return Object.keys(style).length ? style : undefined
}

function normalizeLine(raw: unknown): NodeLine | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const src = raw as Record<string, unknown>
  const line: NodeLine = {}
  if (typeof src.color === 'string' && src.color) line.color = src.color
  if (typeof src.width === 'number') line.width = src.width
  const dash = String(src.dash ?? '')
  if (dash === 'solid' || dash === 'dashed' || dash === 'dotted') line.dash = dash
  const shape = String(src.shape ?? '')
  if (shape === 'curve' || shape === 'taper' || shape === 'wave' || shape === 'elbow' || shape === 'step' || shape === 'straight') line.shape = shape
  const bend = String(src.bend ?? '')
  if (bend === 'S' || bend === 'M' || bend === 'L') line.bend = bend
  const arrow = String(src.arrow ?? '')
  if (arrow === 'none' || arrow === 'start' || arrow === 'end' || arrow === 'both') line.arrow = arrow
  for (const key of ['cp1', 'cp2'] as const) {
    const rawCp = src[key]
    if (rawCp && typeof rawCp === 'object') {
      const cp = rawCp as Record<string, unknown>
      const x = typeof cp.x === 'number' && Number.isFinite(cp.x) ? cp.x : 0
      const y = typeof cp.y === 'number' && Number.isFinite(cp.y) ? cp.y : 0
      if (x !== 0 || y !== 0) line[key] = { x, y }
    }
  }
  return Object.keys(line).length ? line : undefined
}

function normalizeNode(raw: unknown, depth = 0): MindNode | null {
  if (!raw || typeof raw !== 'object') return null
  const src = raw as Record<string, unknown>
  const topic = typeof src.topic === 'string' ? src.topic : ''
  const node: MindNode = {
    id: typeof src.id === 'string' && src.id ? src.id : makeId(),
    topic,
  }
  if (src.direction === 0 || src.direction === 1) node.direction = src.direction
  if (src.expanded === false) node.expanded = false
  if (typeof src.note === 'string' && src.note) node.note = src.note
  if (typeof src.hyperLink === 'string' && src.hyperLink) node.hyperLink = src.hyperLink
  if (src.image && typeof src.image === 'object') {
    const img = src.image as Record<string, unknown>
    if (typeof img.url === 'string') {
      node.image = {
        url: img.url,
        width: typeof img.width === 'number' ? img.width : undefined,
        height: typeof img.height === 'number' ? img.height : undefined,
      }
    }
  }
  const style = normalizeStyle(src.style)
  if (style) node.style = style
  const line = normalizeLine(src.line)
  if (line) node.line = line
  if (src.offset && typeof src.offset === 'object') {
    const off = src.offset as Record<string, unknown>
    const ox = typeof off.x === 'number' && Number.isFinite(off.x) ? off.x : 0
    const oy = typeof off.y === 'number' && Number.isFinite(off.y) ? off.y : 0
    if (ox !== 0 || oy !== 0) node.offset = { x: ox, y: oy }
  }
  if (Array.isArray(src.children)) {
    const children = src.children.map((child) => normalizeNode(child, depth + 1)).filter((child): child is MindNode => Boolean(child))
    if (children.length) node.children = children
  }
  return node
}

function isHandleSide(value: unknown): value is HandleSide {
  return value === 'top' || value === 'bottom' || value === 'left' || value === 'right'
}

export function pruneLinks(root: MindNode, links: MindLink[] | undefined, extraRoots?: MindNode[]): MindLink[] | undefined {
  if (!links?.length) return undefined
  const ids = new Set<string>()
  walkTree(root, (node) => ids.add(node.id))
  for (const extra of extraRoots ?? []) walkTree(extra, (node) => ids.add(node.id))
  const filtered = links.filter(
    (link) => ids.has(link.fromId) && ids.has(link.toId) && (link.fromId !== link.toId || link.fromSide !== link.toSide),
  )
  return filtered.length ? filtered : undefined
}

export function parseDoc(raw: string | undefined): MindDoc {
  if (!raw) return createDoc()
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const node = normalizeNode(parsed.nodeData)
    if (node) {
      const extraRoots = Array.isArray(parsed.extraRoots)
        ? parsed.extraRoots.map((item) => normalizeNode(item, 0)).filter((item): item is MindNode => Boolean(item))
        : undefined
      let links: MindLink[] | undefined
      if (Array.isArray(parsed.links)) {
        const parsedLinks: MindLink[] = []
        for (const item of parsed.links) {
          if (!item || typeof item !== 'object') continue
          const src = item as Record<string, unknown>
          if (
            typeof src.id === 'string' &&
            src.id &&
            typeof src.fromId === 'string' &&
            src.fromId &&
            typeof src.toId === 'string' &&
            src.toId &&
            isHandleSide(src.fromSide) &&
            isHandleSide(src.toSide)
          ) {
            const link: MindLink = {
              id: src.id,
              fromId: src.fromId,
              fromSide: src.fromSide,
              toId: src.toId,
              toSide: src.toSide,
            }
            const line = normalizeLine(src.line)
            if (line) link.line = line
            parsedLinks.push(link)
          }
        }
        links = pruneLinks(node, parsedLinks, extraRoots)
      }
      return {
        version: 2,
        direction: typeof parsed.direction === 'number' ? parsed.direction : 2,
        nodeData: node,
        extraRoots: extraRoots?.length ? extraRoots : undefined,
        links,
        meta: (parsed.meta as Record<string, unknown> | undefined) ?? undefined,
      }
    }
  } catch {
    /* 脏数据落到默认中心节点 */
  }
  return createDoc()
}

export function serializeDoc(doc: MindDoc): string {
  return JSON.stringify(doc)
}

export function walkTree(node: MindNode, visit: (node: MindNode, parent: MindNode | null, depth: number) => void, parent: MindNode | null = null, depth = 0) {
  visit(node, parent, depth)
  for (const child of node.children ?? []) walkTree(child, visit, node, depth + 1)
}

export function findNode(root: MindNode, id: string): MindNode | null {
  if (root.id === id) return root
  for (const child of root.children ?? []) {
    const hit = findNode(child, id)
    if (hit) return hit
  }
  return null
}

export function findParent(root: MindNode, id: string): MindNode | null {
  for (const child of root.children ?? []) {
    if (child.id === id) return root
    const hit = findParent(child, id)
    if (hit) return hit
  }
  return null
}

export function countNodes(node: MindNode): number {
  return 1 + (node.children ?? []).reduce((sum, child) => sum + countNodes(child), 0)
}

/** 返回新树：命中 id 的节点交给 patch 更新，沿途父节点浅拷贝。 */
export function updateNode(root: MindNode, id: string, patch: (node: MindNode) => MindNode): MindNode {
  if (root.id === id) return patch(root)
  if (!root.children?.length) return root
  let changed = false
  const children = root.children.map((child) => {
    const next = updateNode(child, id, patch)
    if (next !== child) changed = true
    return next
  })
  return changed ? { ...root, children } : root
}

export function insertChild(root: MindNode, parentId: string, child: MindNode): MindNode {
  return updateNode(root, parentId, (node) => {
    // 新节点跟着父节点所在的一侧，避免在左分支上长出右边子节点
    let next = node.direction === undefined ? child : { ...child, direction: node.direction }
    if (node.offset) next = { ...next, offset: { ...node.offset } }
    return { ...node, expanded: true, children: [...(node.children ?? []), next] }
  })
}

export function insertSibling(root: MindNode, siblingId: string, child: MindNode): MindNode {
  const parent = findParent(root, siblingId)
  if (!parent) return root
  const sibling = parent.children?.find((item) => item.id === siblingId)
  let next = sibling?.direction === undefined ? child : { ...child, direction: sibling.direction }
  if (sibling?.offset) next = { ...next, offset: { ...sibling.offset } }
  return updateNode(root, parent.id, (node) => {
    const index = (node.children ?? []).findIndex((item) => item.id === siblingId)
    const children = [...(node.children ?? [])]
    children.splice(index + 1, 0, next)
    return { ...node, children }
  })
}

export function removeSubtree(root: MindNode, id: string): MindNode {
  if (!root.children?.length) return root
  return { ...root, children: root.children.filter((child) => child.id !== id).map((child) => removeSubtree(child, id)) }
}

export function isDescendant(root: MindNode, ancestorId: string, targetId: string): boolean {
  const ancestor = findNode(root, ancestorId)
  if (!ancestor) return false
  let found = false
  walkTree(ancestor, (node) => {
    if (node.id === targetId) found = true
  })
  return found
}

/** 把 id 节点搬到 newParentId 下；不允许搬到自身或子孙节点。 */
export function moveNode(root: MindNode, id: string, newParentId: string): MindNode {
  if (id === newParentId || isDescendant(root, id, newParentId)) return root
  const moving = findNode(root, id)
  if (!moving) return root
  const source = findParent(root, id)
  if (!source) return root
  if (source.id === newParentId) return root
  const detached = removeSubtree(root, id)
  return updateNode(detached, newParentId, (node) => ({ ...node, expanded: true, children: [...(node.children ?? []), { ...moving }] }))
}

export function toggleCollapse(root: MindNode, id: string): MindNode {
  return updateNode(root, id, (node) => ({ ...node, expanded: node.expanded === false }))
}

export function clearNodeOffsets(node: MindNode, depth = 0): MindNode {
  const { offset: _off, line, ...rest } = node
  let nextLine = line
  if (line) {
    const { cp1: _cp1, cp2: _cp2, ...lineRest } = line
    nextLine = Object.keys(lineRest).length ? lineRest : undefined
  }
  const next: MindNode = nextLine ? { ...rest, line: nextLine } : rest
  if (!next.children?.length) return next
  return {
    ...next,
    children: next.children.map((child, index) => {
      const cleaned = clearNodeOffsets(child, depth + 1)
      if (depth === 0) return { ...cleaned, direction: index % 2 === 0 ? 1 : 0 }
      return cleaned
    }),
  }
}

export function cloneSubtree(node: MindNode): MindNode {
  const copy: MindNode = { ...node, id: makeId() }
  if (node.style) copy.style = { ...node.style }
  if (node.line) copy.line = { ...node.line }
  if (node.children) copy.children = node.children.map(cloneSubtree)
  return copy
}

export function toMarkdown(node: MindNode, depth = 0): string {
  const prefix = depth === 0 ? '# ' : `${'  '.repeat(depth - 1)}- `
  const children = (node.children ?? []).map((child) => toMarkdown(child, depth + 1)).join('\n')
  return children ? `${prefix}${node.topic}\n${children}` : `${prefix}${node.topic}`
}

/** 节点在 DOM 里的最终视觉参数，渲染与测量共用同一份。 */
export interface NodeBox {
  width: number
  height: number
  padX: number
  padY: number
  fontSize: number
  lineHeight: number
  lines: string[]
  radius: string
  transform: string
  fontStack: string
  background: string
  borderColor: string
  borderWidth: number
  color: string
  bold: boolean
  italic: boolean
  align: AlignKey
  hasImage: boolean
}

export function nodeSurface(node: MindNode, box: NodeBox, depth: number) {
  const isImageOnly = box.hasImage && !node.topic.trim()
  return {
    background: !isImageOnly && !node.style?.background && depth > 0 ? 'var(--map-node-bg, #ffffff)' : box.background,
    border: node.style?.borderColor ? box.borderColor : 'var(--map-node-border, #e4e4e7)',
    color: !node.style?.color && !node.style?.background && depth > 0 ? 'var(--map-node-ink, #18181b)' : box.color,
  }
}

const MAX_TEXT_WIDTH = 240
const MIN_TEXT_WIDTH = 40
const MIN_HEIGHT = 36
export const ROOT_DEFAULT_BG = '#3d5bd8'

let measureCtx: CanvasRenderingContext2D | null = null
function textContext(): CanvasRenderingContext2D | null {
  if (measureCtx) return measureCtx
  if (typeof document === 'undefined') return null
  measureCtx = document.createElement('canvas').getContext('2d')
  return measureCtx
}

function wrapText(text: string, maxWidth: number, font: string): string[] {
  const ctx = textContext()
  const source = text.split('\n')
  if (!ctx) return source
  ctx.font = font
  const out: string[] = []
  for (const paragraph of source) {
    if (!paragraph) {
      out.push('')
      continue
    }
    let line = ''
    for (const char of Array.from(paragraph)) {
      const next = line + char
      if (line && ctx.measureText(next).width > maxWidth) {
        out.push(line)
        line = char
      } else {
        line = next
      }
    }
    out.push(line)
  }
  return out.length ? out : ['']
}

function isDarkColor(hex: string): boolean {
  const clean = hex.replace('#', '')
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16)
    const g = parseInt(clean[1] + clean[1], 16)
    const b = parseInt(clean[2] + clean[2], 16)
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.55
  }
  if (clean.length !== 6) return false
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.55
}

export function isDarkBackground(hex: string): boolean {
  return isDarkColor(hex)
}

export function buildBox(node: MindNode, depth: number): NodeBox {
  const isRoot = depth === 0
  const style = node.style ?? {}
  const fontSize = style.fontSize ?? 14
  const bold = style.bold ?? isRoot
  const hasImage = Boolean(node.image?.url)
  const fontStack = FONT_OPTIONS.find((item) => item.key === style.fontFamily)?.stack ?? FONT_STACK
  const isImageOnly = hasImage && !node.topic.trim()
  const shape = style.shape ?? 'rect'
  const radius = `${style.radius ?? (style.shape === 'rect' ? 0 : isImageOnly ? 12 : 999)}px`
  const transform = shape === 'tilt' ? 'rotate(-2deg)' : ''

  if (isImageOnly) {
    return {
      width: node.image?.width ?? 220,
      height: node.image?.height ?? 160,
      padX: 0,
      padY: 0,
      fontSize,
      lineHeight: 1.4,
      lines: [],
      radius,
      transform,
      fontStack,
      background: 'transparent',
      borderColor: style.borderColor ?? '#e4e4e7',
      borderWidth: style.borderWidth ?? 0,
      color: '#18181b',
      bold,
      italic: Boolean(style.italic),
      align: style.align ?? 'center',
      hasImage: true,
    }
  }

  const lineHeight = 1.4
  const background = style.background ?? (isRoot ? ROOT_DEFAULT_BG : '#ffffff')
  const filled = background !== 'transparent' && isDarkColor(background)
  const color = style.color ?? (filled ? '#ffffff' : '#18181b')
  const borderWidth = style.borderWidth ?? (isRoot ? 0 : 1)
  const borderColor = style.borderColor ?? '#e4e4e7'
  const weight = bold ? 700 : 500
  const font = `${style.italic ? 'italic ' : ''}${weight} ${fontSize}px ${fontStack}`
  const bullet = style.bullet && style.bullet !== 'none' ? style.bullet : 'none'
  const rawLines = node.topic.length ? node.topic.split('\n') : ['']
  const bulletPrefix = (index: number) => (bullet === 'disc' ? '• ' : bullet === 'decimal' ? `${index + 1}. ` : '')
  const decorated = rawLines.map((line, index) => bulletPrefix(index) + line)

  const ctx = textContext()
  let textWidth = 0
  if (ctx) {
    ctx.font = font
    for (const line of decorated) textWidth = Math.max(textWidth, ctx.measureText(line).width)
  }
  // 将内容放在不规则轮廓中央能完整容纳的矩形内。
  const insetX = shape === 'cloud' ? 0.18 : shape === 'blob' ? 0.24 : 0
  const insetY = shape === 'cloud' ? 0.28 : shape === 'blob' ? 0.35 : 0
  const usableWidth = 1 - 2 * insetX
  const usableHeight = 1 - 2 * insetY
  const horizontalPadding = 20
  const widthAllowance = 3 // 留出 DOM 子像素取整的余量。
  const maxTextWidth = insetX
    ? Math.floor((MAX_TEXT_WIDTH + 2 * horizontalPadding) * usableWidth) - widthAllowance
    : MAX_TEXT_WIDTH
  const innerWidth = Math.min(maxTextWidth, Math.max(textWidth, MIN_TEXT_WIDTH))
  const lines = decorated.flatMap((line) => wrapText(line, maxTextWidth, font))

  const imageHeight = hasImage ? (node.image?.height ?? 96) + 8 : 0
  const contentHeight = lines.length * fontSize * lineHeight + imageHeight
  const contentWidth = innerWidth + widthAllowance
  const padX = Math.max(horizontalPadding, Math.ceil(contentWidth * insetX / usableWidth))
  const padY = Math.max(12, Math.ceil(contentHeight * insetY / usableHeight))
  const height = Math.max(MIN_HEIGHT, Math.round(contentHeight + padY * 2))
  const width = Math.round(contentWidth + padX * 2)

  return {
    width,
    height,
    padX,
    padY,
    fontSize,
    lineHeight,
    lines,
    radius,
    transform,
    fontStack,
    background,
    borderColor,
    borderWidth,
    color,
    bold,
    italic: Boolean(style.italic),
    align: style.align ?? 'center',
    hasImage,
  }
}
