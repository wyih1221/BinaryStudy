import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { diaryListQuery } from '../../api/diary'
import { mindMapApi, mindMapListQuery } from '../../api/mindmap'
import dropdownStyles from '../../components/DropdownSelect.module.css'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { SearchInput } from '../../components/SearchInput'
import tagStyles from '../../components/TagChip.module.css'
import { usePracticeStore, useQuestionsWithHistory } from '../../stores/practice'
import type { ChatReference } from './assistantApi'
import styles from './AssistantPage.module.css'

type MentionTab = 'note' | 'mistake' | 'mindmap'

interface MentionCandidate {
  kind: MentionTab
  id: string
  title: string
  subtitle: string
  searchText: string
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
  triggerMode,
  selected,
  maxReferences,
  onSelect,
  onClose,
}: {
  open: boolean
  owner: number | undefined
  query: string
  triggerMode?: boolean
  selected: ChatReference[]
  maxReferences: number
  onSelect: (ref: ChatReference) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<MentionTab>('note')
  const [filter, setFilter] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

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

  const allNotes = useMemo<MentionCandidate[]>(() => {
    const list = notesQuery.data ?? []
    return list
      .filter((item) => !item.deleted)
      .map((item) => {
        const title = item.title.trim() || '无标题笔记'
        const subtitle = `${item.date}${item.tags?.length ? ` · ${item.tags.slice(0, 3).join(' ')}` : ''}`
        return {
          kind: 'note' as const,
          id: String(item.at),
          title,
          subtitle,
          searchText: `${title} ${subtitle} ${item.body.slice(0, 400)}`.toLowerCase(),
          content: item.body.slice(0, 3000),
        }
      })
  }, [notesQuery.data])

  const allMistakes = useMemo<MentionCandidate[]>(() => {
    const byId = new Map(questions.map((q) => [q.id, q]))
    return wrongItems
      .map((w) => {
        const q = byId.get(w.id)
        if (!q) return null
        const stem = q.stem.replace(/\s+/g, ' ').trim()
        const title = stem.length > 36 ? `${stem.slice(0, 36)}…` : stem
        const subtitle = [q.subject, ...(q.topics ?? [])].join(' · ')
        const optionsText = q.options?.map((o) => `${o.key}. ${o.text}`).join('\n') ?? ''
        const correctAnalysis = q.options?.find((o) => o.key === q.answer)?.analysis
        const content = [
          `科目：${q.subject} · 知识点：${(q.topics ?? []).join('、')} · 题型：${q.type}`,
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
          subtitle,
          searchText: `${stem} ${subtitle}`.toLowerCase(),
          content,
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
  }, [wrongItems, questions])

  const allMindMaps = useMemo<MentionCandidate[]>(() => {
    const maps = mindMapsQuery.data ?? []
    return maps.map((m) => {
      const subtitle = `${m.isOfficial ? '官方 408' : '个人导图'} · ${m.subject} · ${m.nodeCount} 节点`
      return {
        kind: 'mindmap' as const,
        id: String(m.id),
        title: m.title,
        subtitle,
        searchText: `${m.title} ${subtitle}`.toLowerCase(),
      }
    })
  }, [mindMapsQuery.data])

  const tabCounts: Record<MentionTab, number> = {
    note: allNotes.length,
    mistake: allMistakes.length,
    mindmap: allMindMaps.length,
  }

  const candidates = useMemo<MentionCandidate[]>(() => {
    const pool = tab === 'note' ? allNotes : tab === 'mistake' ? allMistakes : allMindMaps
    const filtered = searchKeyword ? pool.filter((item) => item.searchText.includes(searchKeyword)) : pool
    return filtered.slice(0, 30)
  }, [tab, allNotes, allMistakes, allMindMaps, searchKeyword])

  const isLoading =
    (tab === 'note' && notesQuery.isLoading) ||
    (tab === 'mindmap' && mindMapsQuery.isLoading)

  useEffect(() => {
    setActiveIndex(0)
  }, [tab, searchKeyword, open])

  useEffect(() => {
    if (!open) {
      setFilter('')
      return
    }
    if (!triggerMode) {
      requestAnimationFrame(() => searchInputRef.current?.focus())
    }
  }, [open, triggerMode])

  useEffect(() => {
    if (!open) return
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open, candidates.length])

  useEffect(() => {
    if (!open) return
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node | null
      if (target && rootRef.current && !rootRef.current.contains(target)) {
        onClose()
      }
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
      } else if (
        e.key === 'Enter' &&
        !e.shiftKey &&
        candidates[activeIndex] &&
        (document.activeElement?.closest('[data-mention-popover]') || triggerMode)
      ) {
        e.preventDefault()
        void pickCandidate(candidates[activeIndex])
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, candidates, activeIndex, triggerMode, onClose])

  async function pickCandidate(item: MentionCandidate) {
    const isPicked = selected.some((s) => s.kind === item.kind && s.id === item.id)
    if (isPicked) {
      onSelect({ kind: item.kind, id: item.id, title: item.title, content: item.content })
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
    <div ref={rootRef} className={`${dropdownStyles.comboMenu} ${styles.mentionPopover}`} data-mention-popover="true" role="dialog" aria-label="引用学习资料">
      <div className={styles.mentionHeader}>
        <SegmentedSlider variant="gray" role="tablist" aria-label="资料分类" className={styles.mentionSeg}>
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
              className={styles.mentionSegBtn}
              onClick={() => setTab(item.id)}
            >
              <span>{item.label}</span>
              <span className={styles.mentionSegCount}>{tabCounts[item.id]}</span>
            </button>
          ))}
        </SegmentedSlider>
        <div className={styles.mentionHeaderRight}>
          <span className={styles.mentionQuota}>已选 {selected.length}/{maxReferences}</span>
          <button type="button" className={styles.textAction} onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
      {!triggerMode && (
        <div className={styles.mentionSearchWrap}>
          <SearchInput
            ref={searchInputRef}
            type="search"
            placeholder="搜索标题、正文、标签或科目…"
            value={filter}
            onClear={() => setFilter('')}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="筛选引用项"
          />
        </div>
      )}
      <ul ref={listRef} className={styles.mentionList} role="listbox" aria-multiselectable="true">
        {isLoading ? (
          <li className={styles.mentionEmpty}>正在加载资料…</li>
        ) : candidates.length === 0 ? (
          <li className={styles.mentionEmpty}>暂无匹配的资料</li>
        ) : (
          candidates.map((item, idx) => {
            const isPicked = selected.some((s) => s.kind === item.kind && s.id === item.id)
            return (
              <li key={`${item.kind}-${item.id}`}>
                <button
                  type="button"
                  role="option"
                  data-index={idx}
                  aria-selected={isPicked}
                  className={dropdownStyles.comboOpt}
                  data-highlighted={idx === activeIndex ? 'true' : undefined}
                  disabled={loadingId === item.id}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => void pickCandidate(item)}
                >
                  <span className={styles.mentionItemTitle}>{item.title}</span>
                  <span className={styles.mentionItemMeta}>
                    {loadingId === item.id ? (
                      <span className={styles.mentionItemSub}>读取中…</span>
                    ) : isPicked ? (
                      <span className={tagStyles.chip} data-tone="blue">已选</span>
                    ) : (
                      <span className={styles.mentionItemSub}>{item.subtitle}</span>
                    )}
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
