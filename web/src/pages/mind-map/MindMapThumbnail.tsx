import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { mindMapDetailQuery, type MindMapSummary } from '../../api/mindmap'
import { buildEdge, buildFreeLink, handleAnchor } from './editor/edges'
import { layoutTree } from './editor/layout'
import { IRREGULAR_SHAPES, parseDoc } from './editor/model'
import styles from './MindMapPage.module.css'

function MiniMap({ data }: { data: string }) {
  const idPrefix = useId()
  const { doc, layout } = useMemo(() => {
    const doc = parseDoc(data)
    return { doc, layout: layoutTree(doc.nodeData, null, doc.extraRoots) }
  }, [data])
  const { minX, minY, maxX, maxY } = layout.bounds
  const width = Math.max(240, maxX - minX + 30)
  const height = Math.max(80, maxY - minY + 20)
  const viewBox = `${(minX + maxX - width) / 2} ${(minY + maxY - height) / 2} ${width} ${height}`

  return (
    <svg className={styles.thumbSvg} viewBox={viewBox} aria-hidden="true">
      {layout.edges.map((edge) => {
        const line = buildEdge(edge)
        const color = edge.child.node.line?.color ?? 'currentColor'
        return <path key={edge.child.node.id} d={line.d} fill={line.tapered ? color : 'none'} stroke={line.tapered ? 'none' : color} strokeWidth={line.width} strokeDasharray={line.dash} opacity=".6" />
      })}
      {doc.links?.map((link) => {
        const from = layout.byId.get(link.fromId)
        const to = layout.byId.get(link.toId)
        if (!from || !to) return null
        const line = buildFreeLink(handleAnchor(from, link.fromSide), link.fromSide, handleAnchor(to, link.toSide), link.toSide, link.line)
        const color = link.line?.color ?? 'currentColor'
        return <path key={link.id} d={line.d} fill={line.tapered ? color : 'none'} stroke={line.tapered ? 'none' : color} strokeWidth={line.width} strokeDasharray={line.dash} opacity=".6" />
      })}
      {layout.nodes.map(({ node, box, x, y, depth }, index) => {
        const clipId = `${idPrefix}-${index}`
        const shape = node.style?.shape
        const path = shape === 'cloud' || shape === 'blob' ? IRREGULAR_SHAPES[shape] : undefined
        const radius = Math.min(Number.parseFloat(box.radius), box.height / 2, box.width / 2)
        const silhouette = path
          ? <path d={path} transform={`scale(${box.width} ${box.height})`} />
          : <rect width={box.width} height={box.height} rx={radius} />
        return (
          <g key={node.id} transform={`translate(${x} ${y})${shape === 'tilt' ? ` rotate(-2 ${box.width / 2} ${box.height / 2})` : ''}`}>
            <g fill={node.style?.background ?? 'currentColor'} opacity={node.style?.background ? 1 : depth === 0 ? 0.9 : 0.28}>
              {silhouette}
            </g>
            {node.image?.url && (
              <>
                <clipPath id={clipId}>{silhouette}</clipPath>
                <image href={node.image.url} width={box.width} height={node.topic.trim() ? node.image.height ?? 96 : box.height} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clipId})`} />
              </>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function MindMapThumbnail({ item, userId, accent }: { item: MindMapSummary; userId: number | undefined; accent: string }) {
  const thumbRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const detail = useQuery({ ...mindMapDetailQuery(userId, item.id), enabled: visible && userId !== undefined })

  useEffect(() => {
    if (visible || !thumbRef.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisible(true)
    })
    observer.observe(thumbRef.current)
    return () => observer.disconnect()
  }, [visible])

  return (
    <div ref={thumbRef} className={styles.hubThumb} style={{ '--card-accent': accent } as React.CSSProperties}>
      {detail.data ? <MiniMap data={detail.data.data} />
        : <span className={styles.thumbStatus}>{detail.isError ? '缩略图暂不可用' : '加载缩略图…'}</span>}
      <span className={styles.nodeCount}>{item.nodeCount} 节点</span>
    </div>
  )
}
