import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { diaryListQuery } from '../../api/diary'
import { mindMapApi, mindMapListQuery } from '../../api/mindmap'
import { usePracticeStore, useQuestionsWithHistory } from '../../stores/practice'
import type { ChatReference } from './assistantApi'
import styles from './AssistantPage.module.css'

type MentionTab = 'note' | 'mistake' | 'mindmap'

interface MentionCandidate {
  kind: MentionTab
  id: string
  title: string
  subtitle: string
  content?: string
}

function extractMindMapOutline(rawJson: string): string {
  try {
    const parsed = JSON.parse(rawJson) as { nodeData?: unknown }
    const root = (parsed && typeof parsed === 'object' && 'nodeData' in parsed ? parsed.nodeData : parsed) as {
      topic?: string
      note?: string
      children?: unknown[]
    }
    const lines: string[] = []
    function walk(node: { topic?: string; note?: string; children?: unknown[] } | null | undefined, depth: number) {
      if (!node || typeof node !== 'object' || lines.length >= 120) return
      const topic = typeof node.topic === 'string' ? node.topic.trim() : ''
      if (topic) {
        const indent = '  '.repeat(Math.min(depth, 5))
        lines.push(`${indent}- ${topic}`)
      }
      if (typeof node.note === 'string' && node.note.trim()) {
        lines.push(`${'  '.repeat(Math.min(depth + 1, 6))}备注：${node.note.trim()}`)
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          walk(child as { topic?: string; note?: string; children?: unknown[] }, depth + 1)
        }
      }
    }
    walk(root, 0)
    return lines.join('\n').slice(0, 3000)
  } catch {
    return ''
  }
}

export function MentionPopover({
  open,
  owner,
  query,
  selected,
  onSelect,
  onClose,
}: {
  open: boolean
  owner: number | undefined
  query: string
  selected: ChatReference[]
  onSelect: (ref: ChatReference) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<MentionTab>('note')
  const [filter, setFilter] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [loadingId, setLoadingId] = useState<string | null>(null)

  const notesQuery = useQuery({
    ...diaryListQuery(owner),
    enabled: open && owner !== undefined,
  })
  const mindMapsQuery = useQuery({
    ...mindMapListQuery(owner),
    enabled: open && owner !== undefined,
  })
  const wrongItems = usePracticeStore((s) => s.wrong)
  const questions = useQuestionsWithHistory()

  const searchKeyword = (query || filter).trim().toLowerCase()

  const candidates = useMemo<MentionCandidate[]>(() => {
    if (tab === 'note') {
      const list = notesQuery.data ?? []
      return list
        .filter((item) => !item.deleted)
        .map((item) => ({
          kind: 'note' as const,
          id: String(item.at),
          title: item.title.trim() || '无标题笔记',
          subtitle: `${item.date}${item.tags?.length ? ` · ${item.tags.slice(0, 3).join(' ')}` : ''}`,
          content: item.body.slice(0, 3000),
        }))
        .filter((item) => !searchKeyword || `${item.title} ${item.subtitle}`.toLowerCase().includes(searchKeyword))
        .slice(0, 20)
    }

    if (tab === 'mistake') {
      const byId = new Map(questions.map((q) => [q.id, q]))
      return wrongItems
        .map((w) => {
          const q = byId.get(w.id)
          if (!q) return null
          const stem = q.stem.replace(/\s+/g, ' ').trim()
          const title = stem.length > 36 ? `${stem.slice(0, 36)}…` : stem
          const optionsText = q.options?.map((o) => `${o.key}. ${o.text}`).join('\n') ?? ''
          const correctAnalysis = q.options?.find((o) => o.key === q.answer)?.analysis
          const content = [
            `科目：${q.subject} · 章节：${q.chapter} · 题型：${q.type}`,
            `题干：${q.stem}`,
            optionsText ? `选项：\n${optionsText}` : '',
            q.answer ? `正确答案：${Array.isArray(q.answer) ? q.answer.join(', ') : q.answer}` : '',
            correctAnalysis ? `解析：${correctAnalysis}` : '',
          ]
            .filter(Boolean)
            .join('\n')
            .slice(0, 2000)
          return {
            kind: 'mistake' as const,
            id: String(q.id),
            title,
            subtitle: `${q.subject} · ${q.chapter}`,
            content,
          }
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .filter((item) => !searchKeyword || `${item.title} ${item.subtitle}`.toLowerCase().includes(searchKeyword))
        .slice(0, 20)
    }

    const maps = mindMapsQuery.data ?? []
    return maps
      .map((m) => ({
        kind: 'mindmap' as const,
        id: String(m.id),
        title: m.title,
        subtitle: `${m.isOfficial ? '官方 408' : '个人导图'} · ${m.subject} · ${m.nodeCount} 节点`,
      }))
      .filter((item) => !searchKeyword || `${item.title} ${item.subtitle}`.toLowerCase().includes(searchKeyword))
      .slice(0, 20)
  }, [tab, notesQuery.data, wrongItems, questions, mindMapsQuery.data, searchKeyword])

  useEffect(() => {
    setActiveIndex(0)
  }, [tab, searchKeyword, open])

  useEffect(() => {
    if (!open) {
      setFilter('')
      return
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIndex((idx) => (candidates.length ? (idx + 1) % candidates.length : 0))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIndex((idx) => (candidates.length ? (idx - 1 + candidates.length) % candidates.length : 0))
      } else if (e.key === 'Enter' && !e.shiftKey && candidates[activeIndex] && document.activeElement?.closest('[data-mention-popover]')) {
        e.preventDefault()
        void pickCandidate(candidates[activeIndex])
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, candidates, activeIndex, onClose])

  async function pickCandidate(item: MentionCandidate) {
    if (selected.some((s) => s.kind === item.kind && s.id === item.id)) {
      onClose()
      return
    }
    if (item.kind === 'mindmap' && !item.content) {
      setLoadingId(item.id)
      try {
        const res = await mindMapApi.detail(Number(item.id))
        onSelect({
          kind: item.kind,
          id: item.id,
          title: item.title,
          content: extractMindMapOutline(res.item.data) || `${item.title}（${item.subtitle}）`,
        })
      } catch {
        onSelect({ kind: item.kind, id: item.id, title: item.title, content: item.subtitle })
      } finally {
        setLoadingId(null)
      }
      return
    }
    onSelect({
      kind: item.kind,
      id: item.id,
      title: item.title,
      content: item.content,
    })
  }

  if (!open) return null

  return (
    <div className={styles.mentionPopover} data-mention-popover="true" role="dialog" aria-label="引用学习资料">
      <div className={styles.mentionHeader}>
        <div className={styles.mentionTabs} role="tablist">
          {(
            [
              { id: 'note', label: '个人笔记' },
              { id: 'mistake', label: '错题本' },
              { id: 'mindmap', label: '思维导图' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={styles.mentionTab}
              data-active={tab === item.id ? 'true' : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button type="button" className={styles.textAction} onClick={onClose}>
          关闭
        </button>
      </div>
      {!query && (
        <div className={styles.mentionSearchWrap}>
          <input
            type="search"
            className="bh-input"
            placeholder="搜索标题、科目或关键词…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="筛选引用项"
          />
        </div>
      )}
      <ul className={styles.mentionList} role="listbox">
        {candidates.length === 0 ? (
          <li className={styles.mentionEmpty}>暂无匹配的资料</li>
        ) : (
          candidates.map((item, idx) => {
            const isPicked = selected.some((s) => s.kind === item.kind && s.id === item.id)
            return (
              <li key={`${item.kind}-${item.id}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={idx === activeIndex}
                  className={styles.mentionItem}
                  data-highlighted={idx === activeIndex ? 'true' : undefined}
                  disabled={loadingId === item.id}
                  onClick={() => void pickCandidate(item)}
                >
                  <span className={styles.mentionItemTitle}>{item.title}</span>
                  <span className={styles.mentionItemSub}>
                    {loadingId === item.id ? '读取中…' : isPicked ? '已引用' : item.subtitle}
                  </span>
                </button>
              </li>
            )
          })
        )}
      </ul>
    </div>
  )
}
