import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { mindMapApi, type MindMapDetail } from '../../api/mindmap'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import type { MindDoc, MindNode } from '../mind-map/editor/model'
import { download } from '../schedule/schedule'
import styles from './AssistantPage.module.css'

export interface MindMapPlan {
  action: 'delete_map' | 'delete_nodes' | 'export'
  id?: number
  title?: string
  node_ids?: string[]
  query?: string
  format?: 'md' | 'json'
}

interface FlatNode {
  id: string
  topic: string
  path: string
  subtreeCount: number
}

const ACTION_TITLES: Record<MindMapPlan['action'], string> = {
  delete_map: '思维导图 · 删除导图',
  delete_nodes: '思维导图 · 删除节点',
  export: '思维导图 · 导出导图',
}

function countSubtree(node: MindNode): number {
  return 1 + (node.children ?? []).reduce((sum, child) => sum + countSubtree(child), 0)
}

function collectRemovableNodes(node: MindNode, parentPath: string[], out: FlatNode[], isRoot = true) {
  const path = [...parentPath, node.topic]
  if (!isRoot) {
    out.push({
      id: node.id,
      topic: node.topic,
      path: path.join(' / '),
      subtreeCount: countSubtree(node),
    })
  }
  for (const child of node.children ?? []) {
    collectRemovableNodes(child, path, out, false)
  }
}

function pruneNodes(node: MindNode, removeIds: Set<string>): MindNode {
  if (!node.children?.length) return node
  const kept = node.children
    .filter((child) => !removeIds.has(child.id))
    .map((child) => pruneNodes(child, removeIds))
  return { ...node, children: kept.length ? kept : undefined }
}

export async function loadMindMapTarget(plan: MindMapPlan) {
  let targetId = plan.id
  if (!targetId && plan.title?.trim()) {
    const keyword = plan.title.trim()
    const list = await mindMapApi.list({ scope: plan.action === 'export' ? 'all' : 'mine', keyword })
    const exact = list.items.filter((item) => item.title.trim().toLowerCase() === keyword.toLowerCase())
    const matched = exact.length ? exact : list.items
    if (matched.length === 1) targetId = matched[0].id
    else if (matched.length > 1) throw new Error('找到多张同名导图，请在对话中指定导图 ID')
    else throw new Error('未找到匹配的思维导图')
  }
  if (!targetId) throw new Error('未指定导图 ID')
  return (await mindMapApi.detail(targetId)).item
}

export async function removeMindMapNodes(detail: MindMapDetail, ids: string[]) {
  if (detail.isOfficial || !detail.updatedAt) throw new Error('无法确认导图版本或编辑权限，请重新打开导图')
  const parsed = JSON.parse(detail.data) as MindDoc
  const nextDoc: MindDoc = { ...parsed, nodeData: pruneNodes(parsed.nodeData, new Set(ids)) }
  await mindMapApi.update(detail.id, {
    title: detail.title, subject: detail.subject, chapter: detail.chapter, tags: detail.tags,
    data: JSON.stringify(nextDoc), expectedUpdatedAt: detail.updatedAt,
  })
}

export function automaticMindMapNodeIds(detail: MindMapDetail, plan: MindMapPlan) {
  const nodes: FlatNode[] = []
  collectRemovableNodes((JSON.parse(detail.data) as MindDoc).nodeData, [], nodes)
  if (plan.node_ids?.length) {
    const ids = [...new Set(plan.node_ids)]
    if (ids.every(id => nodes.some(node => node.id === id))) return ids
  } else if (plan.query?.trim()) {
    const query = plan.query.trim().toLowerCase()
    const matches = nodes.filter(node => node.topic.trim().toLowerCase() === query)
    if (matches.length === 1) return [matches[0].id]
  }
  throw new Error('未能唯一确定节点，请指定有效的节点 ID')
}

function mindMapToMarkdown(title: string, root: MindNode): string {
  const lines = [`# ${title}`, '']
  const walk = (node: MindNode, depth: number) => {
    const indent = '  '.repeat(depth)
    const note = node.note?.trim() ? `（${node.note.trim()}）` : ''
    const link = node.hyperLink?.trim() ? ` [${node.hyperLink.trim()}]` : ''
    lines.push(`${indent}- ${node.topic}${note}${link}`)
    for (const child of node.children ?? []) {
      walk(child, depth + 1)
    }
  }
  walk(root, 0)
  lines.push('')
  return lines.join('\n')
}

export function exportMindMapFile(detail: MindMapDetail, format?: MindMapPlan['format']) {
  const safeFileName = (detail.title || '思维导图').replace(/[\\/:*?"<>|]/g, '_').trim() || '思维导图'
  const parsed = JSON.parse(detail.data) as MindDoc
  if (format === 'json') {
    download(`${safeFileName}.json`, JSON.stringify(parsed, null, 2), 'application/json;charset=utf-8')
  } else {
    download(`${safeFileName}.md`, mindMapToMarkdown(detail.title, parsed.nodeData), 'text/markdown;charset=utf-8')
  }
}

export function MindMapPlanDialog({
  plan,
  owner,
  report,
  close,
}: {
  plan: MindMapPlan
  owner: number
  report?: (status: 'success' | 'failed' | 'download') => void
  close: () => void
}) {
  const client = useQueryClient()
  const [detail, setDetail] = useState<MindMapDetail>()
  const [nodes, setNodes] = useState<FlatNode[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      setError('')
      setDetail(undefined)
      const item = await loadMindMapTarget(plan)
      if (!active) return
      setDetail(item)
      const parsed = JSON.parse(item.data) as MindDoc
      const all: FlatNode[] = []
      collectRemovableNodes(parsed.nodeData, [], all)
      if (plan.action === 'delete_nodes') {
        const idSet = new Set(plan.node_ids ?? [])
        const q = plan.query?.trim().toLowerCase()
        const filtered = all.filter((n) => (
          (idSet.size > 0 && idSet.has(n.id))
          || (!idSet.size && Boolean(q) && (n.topic.toLowerCase().includes(q!) || n.path.toLowerCase().includes(q!)))
          || (!idSet.size && !q)
        ))
        setNodes(filtered)
        setSelectedIds(idSet.size > 0 || filtered.length === 1 ? filtered.map((n) => n.id) : [])
      } else {
        setNodes(all)
        setSelectedIds([])
      }
    }
    void load().catch((failure) => {
      if (active) setError(failure instanceof Error ? failure.message : '读取思维导图失败')
    })
    return () => { active = false }
  }, [plan])

  const officialBlocked = Boolean(detail?.isOfficial && plan.action !== 'export')

  async function confirm() {
    if (!detail || busy || officialBlocked) return
    setBusy(true)
    setError('')
    try {
      if (plan.action === 'export') {
        exportMindMapFile(detail, plan.format)
        toast('已开始下载导图文件', 'ok')
        report?.('download')
        close()
        return
      }

      if (plan.action === 'delete_map') {
        await mindMapApi.remove(detail.id, detail.updatedAt)
        void client.invalidateQueries({ queryKey: ['mind-maps', owner] })
        void client.invalidateQueries({ queryKey: ['mind-map', owner, detail.id] })
        toast('已删除思维导图', 'ok')
        report?.('success')
        close()
        return
      }

      await removeMindMapNodes(detail, selectedIds)
      void client.invalidateQueries({ queryKey: ['mind-maps', owner] })
      void client.invalidateQueries({ queryKey: ['mind-map', owner, detail.id] })
      toast('已删除选中的导图节点', 'ok')
      report?.('success')
      close()
    } catch (failure) {
      report?.('failed')
      setError(failure instanceof Error ? failure.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }

  const canConfirm = Boolean(detail)
    && !busy
    && !officialBlocked
    && (plan.action !== 'delete_nodes' || selectedIds.length > 0)

  return (
    <Modal
      open
      wide
      disablePointerDismissal
      title={ACTION_TITLES[plan.action]}
      onClose={() => { if (!busy) close() }}
      footer={(
        <>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={close}>关闭</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={!canConfirm} onClick={() => void confirm()}>
            {busy ? '处理中…' : plan.action === 'export' ? '开始导出' : '确认删除'}
          </button>
        </>
      )}
    >
      {error && <p role="alert" style={{ color: 'var(--err)' }}>{error}</p>}
      {officialBlocked && <p role="alert" style={{ color: 'var(--err)' }}>官方 408 导图不可删除或删减节点，可先复制为我的导图。</p>}
      {!detail && !error && <p role="status">正在读取思维导图…</p>}

      {detail && plan.action === 'delete_map' && (
        <>
          <p role="alert" style={{ color: 'var(--err)' }}>删除后无法恢复，请核对目标导图。</p>
          <p className="bh-modal-text">
            将删除「{detail.title}」（{detail.subject}{detail.chapter ? ` · ${detail.chapter}` : ''}，共 {nodes.length + 1} 个节点）。
          </p>
        </>
      )}

      {detail && plan.action === 'delete_nodes' && !officialBlocked && (
        <>
          <p role="alert" style={{ color: 'var(--err)' }}>删除节点会连同其全部子节点一并移除，请核对勾选。</p>
          <p className="bh-hint">导图：{detail.title}</p>
          {!nodes.length ? <p>没有匹配的可删除节点（根节点不可删除）。</p> : nodes.map((node) => (
            <label key={node.id} className={`${styles.editCard} flex items-center gap-2 text-[13px]`} style={{ marginTop: 10 }}>
              <input
                type="checkbox"
                disabled={busy}
                checked={selectedIds.includes(node.id)}
                onChange={(e) => setSelectedIds(
                  e.target.checked ? [...selectedIds, node.id] : selectedIds.filter((id) => id !== node.id),
                )}
              />
              <span className="min-w-0 flex-1 break-words font-bold">{node.topic}</span>
              <span className="shrink-0 bh-hint">{node.path}（含 {node.subtreeCount} 个节点）</span>
            </label>
          ))}
        </>
      )}

      {detail && plan.action === 'export' && (
        <p className="bh-modal-text">
          将导出「{detail.title}」为 {plan.format === 'json' ? 'JSON 备份（.json）' : 'Markdown 大纲（.md）'}。
        </p>
      )}

      {detail && (
        <p className="bh-hint" style={{ marginTop: 12 }}>
          <Link className="underline" to={`/mind-map/${detail.id}`} onClick={close}>在思维导图编辑器中打开</Link>
        </p>
      )}
    </Modal>
  )
}
