import { useState } from 'react'
import { Icon } from './icons'
import type { MindNode } from './model'
import styles from '../MindMapPage.module.css'

interface MindMapOutlineProps {
  root: MindNode
  extraRoots?: MindNode[]
  nodeCount: number
  activeNodeId: string | null
  open: boolean
  onLocate: (id: string) => void
  onClose: () => void
}

export function MindMapOutline({ root, extraRoots, nodeCount, activeNodeId, open, onLocate, onClose }: MindMapOutlineProps) {
  const [closedBranches, setClosedBranches] = useState<Set<string>>(() => new Set())

  function toggleBranch(id: string) {
    setClosedBranches((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function renderNodes(nodes: MindNode[], depth = 0) {
    return (
      <ul className={styles.outlineList}>
        {nodes.map((node) => {
          const children = node.children
          const expanded = !closedBranches.has(node.id)
          const isImage = Boolean(node.image?.url)
          const title = node.topic.trim() || (isImage ? '图片节点' : '未命名节点')
          return (
            <li key={node.id}>
              <div className={styles.outlineRow} data-active={activeNodeId === node.id || undefined} style={{ paddingInlineStart: Math.min(depth, 5) * 12 }}>
                {children?.length ? (
                  <button
                    type="button"
                    className={styles.outlineToggle}
                    aria-expanded={expanded}
                    aria-label={`${expanded ? '收起' : '展开'}分支：${title}`}
                    onClick={() => toggleBranch(node.id)}
                  >
                    <Icon name="chevronDown" />
                  </button>
                ) : <span className={styles.outlineToggleSpace} />}
                <button
                  type="button"
                  className={styles.outlineItem}
                  data-root={depth === 0 || undefined}
                  aria-current={activeNodeId === node.id ? 'true' : undefined}
                  title={title}
                  onClick={() => onLocate(node.id)}
                >
                  <span className={styles.outlineTopic}>{title}</span>
                  {(isImage || node.hyperLink) && (
                    <span className={styles.outlineKind}>{isImage ? '图片' : '链接'}</span>
                  )}
                </button>
              </div>
              {expanded && children && children.length > 0 && renderNodes(children, depth + 1)}
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <aside
      id="mindmap-outline-panel"
      className={styles.outlineDrawer}
      aria-label="导图大纲"
      aria-hidden={!open}
      data-ignore-canvas-shortcuts
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onClose()
      }}
    >
      <div className={styles.outlineHead}>
        <b>导图大纲</b>
        <div className={styles.outlineHeadRight}>
          <small>{nodeCount} 节点</small>
          <button type="button" className={styles.outlineClose} aria-label="收起大纲" onClick={onClose}>×</button>
        </div>
      </div>
      <div className={styles.outlineScroll}>
        {open && renderNodes([root, ...(extraRoots ?? [])])}
      </div>
    </aside>
  )
}
