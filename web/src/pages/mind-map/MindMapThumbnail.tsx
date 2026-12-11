import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { mindMapDetailQuery, type MindMapSummary } from '../../api/mindmap'
import { buildEdge, buildFreeLink, handleAnchor } from './editor/edges'
import { layoutTree } from './editor/layout'
import { canvasBackground, IRREGULAR_SHAPES, nodeSurface, type MindDoc } from './editor/model'
import { readMindMapDocument } from './mindMapAppearance'
import styles from './MindMapPage.module.css'

function previewStroke(width: number) {
  return Math.max(0.85, Math.min(2.5, width * 0.55))
}

function MiniMap({ doc }: { doc: MindDoc }) {
  const idPrefix = useId()
  const layout = useMemo(() => layoutTree(doc.nodeData, null, doc.extraRoots), [doc])
  const { minX, minY, maxX, maxY } = layout.bounds
  const width = Math.max(240, maxX - minX + 30)
  const height = Math.max(80, maxY - minY + 20)
  const viewBox = `${(minX + maxX - width) / 2} ${(minY + maxY - height) / 2} ${width} ${height}`

  return (
    <svg className={styles.thumbSvg} viewBox={viewBox} aria-hidden="true">
      {layout.edges.map((edge) => {
        const line = buildEdge(edge)
        const color = line.color || 'var(--map-edge, #0b0c0e)'
        return <path key={edge.child.node.id} d={line.d} fill={line.tapered ? color : 'none'} fillOpacity=".16" stroke={color} strokeWidth={previewStroke(line.width)} vectorEffect="non-scaling-stroke" strokeDasharray={line.dash} strokeOpacity={line.tapered ? 0.9 : 0.65} strokeLinecap="round" />
      })}
      {doc.links?.map((link) => {
        const from = layout.byId.get(link.fromId)
        const to = layout.byId.get(link.toId)
        if (!from || !to) return null
        const line = buildFreeLink(handleAnchor(from, link.fromSide), link.fromSide, handleAnchor(to, link.toSide), link.toSide, link.line)
        return <path key={link.id} d={line.d} fill={line.tapered ? line.color : 'none'} fillOpacity=".16" stroke={line.color} strokeWidth={previewStroke(line.width)} vectorEffect="non-scaling-stroke" strokeDasharray={line.dash} strokeOpacity={line.tapered ? 0.9 : 0.85} strokeLinecap="round" />
      })}
      {layout.nodes.map(({ node, box, x, y, depth }, index) => {
        const clipId = `${idPrefix}-${index}`
        const shape = node.style?.shape
        const path = shape === 'cloud' || shape === 'blob' ? IRREGULAR_SHAPES[shape] : undefined
        const radius = Math.min(Number.parseFloat(box.radius), box.height / 2, box.width / 2)
        const { background, border, color } = nodeSurface(node, box, depth)
        const imageHeight = node.image?.url ? (box.lines.length ? node.image.height ?? 96 : box.height) : 0
        const lineHeight = box.fontSize * box.lineHeight
        const firstLineY = (box.height + imageHeight + (imageHeight ? 6 : 0) - (box.lines.length - 1) * lineHeight) / 2
        const textX = box.align === 'center' ? box.width / 2 : box.align === 'right' ? box.width - box.padX : box.padX
        const textAnchor = box.align === 'center' ? 'middle' : box.align === 'right' ? 'end' : 'start'
        const silhouette = path
          ? <path d={path} transform={`scale(${box.width} ${box.height})`} vectorEffect="non-scaling-stroke" />
          : <rect width={box.width} height={box.height} rx={radius} vectorEffect="non-scaling-stroke" />
        return (
          <g key={node.id} transform={`translate(${x} ${y})${shape === 'tilt' ? ` rotate(-2 ${box.width / 2} ${box.height / 2})` : ''}`}>
            <g fill={background} stroke={box.borderWidth ? border : 'none'} strokeWidth={previewStroke(box.borderWidth)} strokeLinejoin="round" paintOrder="stroke fill">
              {silhouette}
            </g>
            {node.image?.url && (
              <>
                <clipPath id={clipId}>{silhouette}</clipPath>
                <image
                  href={node.image.url}
                  x={box.padX}
                  y={box.padY}
                  width={box.width - 2 * box.padX}
                  height={imageHeight}
                  preserveAspectRatio="xMidYMid slice"
                  clipPath={`url(#${clipId})`}
                />
              </>
            )}
            {box.lines.length > 0 && (
              <text x={textX} fill={color} fontFamily={box.fontStack} fontSize={box.fontSize} fontWeight={box.bold ? 700 : 500} fontStyle={box.italic ? 'italic' : 'normal'} textAnchor={textAnchor} dominantBaseline="central">
                {box.lines.map((line, lineIndex) => (
                  <tspan key={lineIndex} x={textX} y={firstLineY + lineIndex * lineHeight}>{line}</tspan>
                ))}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function MindMapThumbnail({ item, userId }: { item: MindMapSummary; userId: number | undefined }) {
  const thumbRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const detail = useQuery({ ...mindMapDetailQuery(userId, item.id), enabled: visible && userId !== undefined })
  const map = detail.data
  const doc = useMemo(() => map ? readMindMapDocument(map, userId) : undefined, [map, userId])
  const { canvasBg, canvasPattern } = canvasBackground(doc?.meta)

  useEffect(() => {
    if (visible || !thumbRef.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisible(true)
    })
    observer.observe(thumbRef.current)
    return () => observer.disconnect()
  }, [visible])

  return (
    <div
      ref={thumbRef}
      className={styles.hubThumb}
      data-bg-pattern={canvasPattern !== 'blank' ? canvasPattern : undefined}
      style={canvasBg ? ({ '--map-bg': canvasBg } as React.CSSProperties) : undefined}
    >
      {doc ? <MiniMap doc={doc} />
        : <span className={styles.thumbStatus}>{detail.isError ? '缩略图暂不可用' : '加载缩略图…'}</span>}
      <span className={styles.nodeCount}>{item.nodeCount} 节点</span>
    </div>
  )
}
