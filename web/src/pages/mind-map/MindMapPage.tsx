import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Link, useNavigate } from 'react-router-dom'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Modal } from '../../components/Modal'
import { TagInput } from '../diary/TagInput'
import {
  MINDMAP_SUBJECTS,
  mindMapApi,
  mindMapListQuery,
  type MindMapSummary,
} from '../../api/mindmap'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import styles from './MindMapPage.module.css'

const subjectAccent: Record<string, string> = {
  数据结构: '#6366f1',
  计算机组成原理: '#0eaa98',
  操作系统: '#e7785f',
  计算机网络: '#398dec',
  自定义: '#cc69a1',
}

type ScopeFilter = 'all' | 'official' | 'mine'

function formatUpdated(iso: string) {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return ''
  return format(date, 'MM-dd HH:mm')
}

export function MindMapPage() {
  const contentRef = useReveal()
  const navigate = useNavigate()
  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()

  const [scope, setScope] = useState<ScopeFilter>('all')
  const [subjectFilter, setSubjectFilter] = useState('')
  const [keyword, setKeyword] = useState('')

  const [createOpen, setCreateOpen] = useState(false)
  const [formTitle, setFormTitle] = useState('')
  const [formSubject, setFormSubject] = useState<string>('数据结构')
  const [formChapter, setFormChapter] = useState('')
  const [formTags, setFormTags] = useState<string[]>([])
  const [submittingCreate, setSubmittingCreate] = useState(false)

  const listQuery = useQuery(mindMapListQuery(userId))
  const allItems = listQuery.data ?? []

  const tagSuggestions = useMemo(() => {
    const set = new Set<string>(['408', ...MINDMAP_SUBJECTS])
    for (const item of allItems) {
      for (const tag of item.tags ?? []) set.add(tag)
    }
    return [...set]
  }, [allItems])

  const officialCount = useMemo(() => allItems.filter((item) => item.isOfficial).length, [allItems])
  const mineCount = allItems.length - officialCount

  const subjectCounts = useMemo(() => {
    const scoped = allItems.filter((item) => {
      if (scope === 'official' && !item.isOfficial) return false
      if (scope === 'mine' && item.isOfficial) return false
      return true
    })
    const counts: Record<string, number> = {}
    for (const subject of MINDMAP_SUBJECTS) counts[subject] = 0
    for (const item of scoped) {
      counts[item.subject] = (counts[item.subject] ?? 0) + 1
    }
    return { total: scoped.length, bySubject: counts }
  }, [allItems, scope])

  const filteredItems = useMemo(() => {
    const q = keyword.trim().replace(/^#+/, '').toLocaleLowerCase()
    return allItems.filter((item) => {
      if (scope === 'official' && !item.isOfficial) return false
      if (scope === 'mine' && item.isOfficial) return false
      if (subjectFilter && item.subject !== subjectFilter) return false
      if (!q) return true
      return [item.title, item.chapter, item.subject, ...(item.tags ?? [])].some((text) =>
        text.toLocaleLowerCase().includes(q),
      )
    })
  }, [allItems, keyword, scope, subjectFilter])

  function openCreateModal() {
    setFormTitle('')
    setFormSubject(subjectFilter || '自定义')
    setFormChapter('')
    setFormTags([])
    setCreateOpen(true)
  }

  async function submitCreate(event: React.FormEvent) {
    event.preventDefault()
    if (submittingCreate) return
    const title = formTitle.trim()
    if (!title) {
      toast('请填写导图标题', 'error')
      return
    }
    setSubmittingCreate(true)
    try {
      const { item } = await mindMapApi.create({
        title,
        subject: formSubject,
        chapter: formChapter.trim(),
        tags: formTags,
      })
      await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      queryClient.setQueryData(['mind-map', userId, item.id], item)
      setCreateOpen(false)
      toast('已创建新导图', 'ok')
      navigate(`/mind-map/${item.id}`)
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败，请重试', 'error')
    } finally {
      setSubmittingCreate(false)
    }
  }

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div ref={contentRef} className="app-page-content">
        <header className="v3-page-head">
          <h1 className="v41-page-title flex items-center gap-2">
            <PageTitleIcon route="/mind-map" />思维导图
          </h1>
          <button type="button" className="bh-btn bh-btn-grape" onClick={openCreateModal}>
            ＋ 新建导图
          </button>
        </header>

        <div className={styles.hubLayout}>
          <aside className={`v3-card ${styles.hubSide}`} aria-label="导图筛选">
            <input
              className={`bh-input ${styles.hubSearch}`}
              aria-label="搜索导图名称或标签"
              placeholder="搜索导图名称或标签"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />

            <div className={styles.sideGroup} role="group" aria-label="导图来源筛选">
              <span className={styles.sideLabel}>来源</span>
              {([
                ['all', '全部', allItems.length],
                ['official', '官方 408', officialCount],
                ['mine', '我的导图', mineCount],
              ] as const).map(([value, text, count]) => (
                <button
                  key={value}
                  type="button"
                  className={styles.sideNavBtn}
                  aria-pressed={scope === value}
                  onClick={() => setScope(value)}
                >
                  <span>{text}</span>
                  <small>{count}</small>
                </button>
              ))}
            </div>

            <span className={styles.sideSep} aria-hidden="true" />

            <div className={styles.sideGroup} role="group" aria-label="科目筛选">
              <span className={styles.sideLabel}>科目</span>
              <button
                type="button"
                className={styles.sideNavBtn}
                aria-pressed={subjectFilter === ''}
                onClick={() => setSubjectFilter('')}
              >
                <span>全部科目</span>
                <small>{subjectCounts.total}</small>
              </button>
              {MINDMAP_SUBJECTS.map((subject) => (
                <button
                  key={subject}
                  type="button"
                  className={styles.sideNavBtn}
                  aria-pressed={subjectFilter === subject}
                  onClick={() => setSubjectFilter(subject)}
                >
                  <span>{subject}</span>
                  <small>{subjectCounts.bySubject[subject] ?? 0}</small>
                </button>
              ))}
            </div>
          </aside>

          <section className={`v3-card ${styles.hubMain}`} aria-label="思维导图列表">
            {listQuery.isError && !listQuery.data ? (
              <div className={styles.hubEmpty}>
                <p role="alert">暂时无法读取导图列表</p>
                <button type="button" className="bh-btn bh-btn-ghost mt-2" onClick={() => void listQuery.refetch()}>
                  重试
                </button>
              </div>
            ) : listQuery.isPending ? (
              <div className={styles.hubEmpty} aria-busy="true">
                正在读取导图…
              </div>
            ) : filteredItems.length === 0 ? (
              <div className={styles.hubEmpty}>
                {scope === 'mine' ? '还没有自建导图，点右上角「新建导图」或复制官方 408 导图吧' : '没有匹配的导图'}
              </div>
            ) : (
              <div className={styles.hubGrid}>
                {filteredItems.map((item: MindMapSummary) => {
                  const accent = subjectAccent[item.subject] ?? '#6366f1'
                  return (
                    <Link
                      key={item.id}
                      to={`/mind-map/${item.id}`}
                      className={styles.hubCard}
                    >
                      <div className={styles.hubThumb} style={{ '--card-accent': accent } as React.CSSProperties}>
                        <svg className={styles.thumbSvg} viewBox="0 0 180 64" aria-hidden="true">
                          <path d="M90 32 C 66 32, 62 16, 38 16 M90 32 C 66 32, 62 48, 38 48 M90 32 C 114 32, 118 16, 142 16 M90 32 C 114 32, 118 48, 142 48" stroke="currentColor" strokeWidth="1.8" fill="none" opacity=".55" />
                          <rect x="72" y="23" width="36" height="18" rx="6" fill="currentColor" opacity=".88" />
                          <rect x="16" y="10" width="24" height="12" rx="4" fill="currentColor" opacity=".28" />
                          <rect x="16" y="42" width="24" height="12" rx="4" fill="currentColor" opacity=".28" />
                          <rect x="140" y="10" width="24" height="12" rx="4" fill="currentColor" opacity=".28" />
                          <rect x="140" y="42" width="24" height="12" rx="4" fill="currentColor" opacity=".28" />
                        </svg>
                        <span className={styles.nodeCount}>{item.nodeCount} 节点</span>
                      </div>
                      <div className={styles.hubCardBody}>
                        <div className={styles.hubCardTop}>
                          <span className={styles.hubCardTitle}>{item.title}</span>
                          <span className={item.isOfficial ? styles.officialBadge : styles.mineBadge}>
                            {item.isOfficial ? '408' : '我的'}
                          </span>
                        </div>
                        {(item.tags?.length ?? 0) > 0 && (
                          <div className={styles.hubCardTags} aria-label="导图标签">
                            {item.tags.slice(0, 4).map((tag) => (
                              <span key={tag} className={styles.hubTagChip}>
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className={styles.hubCardMeta}>
                          <span>
                            {item.subject} · {item.chapter || (item.isOfficial ? '408 官方章节' : formatUpdated(item.updatedAt))}
                          </span>
                          <span className={styles.openHint}>打开 →</span>
                        </div>
                      </div>
                    </Link>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      <Modal
        open={createOpen}
        title="新建思维导图"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setCreateOpen(false)}>
              取消
            </button>
            <button type="submit" form="mindmap-create-form" className="bh-btn bh-btn-grape" disabled={submittingCreate}>
              {submittingCreate ? '提交中…' : '创建导图'}
            </button>
          </>
        }
      >
        <form id="mindmap-create-form" className={styles.modalForm} onSubmit={(e) => void submitCreate(e)}>
          <div className="bh-field">
            <label htmlFor="mindmap-title-input">导图标题</label>
            <input
              id="mindmap-title-input"
              className="bh-input"
              maxLength={100}
              placeholder="例如：树与二叉树错题总结"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
            />
          </div>
          <div className="bh-field">
            <label htmlFor="mindmap-subject-select">所属科目</label>
            <select
              id="mindmap-subject-select"
              className="bh-select"
              value={formSubject}
              onChange={(e) => setFormSubject(e.target.value)}
            >
              {MINDMAP_SUBJECTS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="bh-field">
            <label htmlFor="mindmap-chapter-input">章节（选填）</label>
            <input
              id="mindmap-chapter-input"
              className="bh-input"
              maxLength={64}
              placeholder="例如：第5章 树与二叉树"
              value={formChapter}
              onChange={(e) => setFormChapter(e.target.value)}
            />
          </div>
          <div className="bh-field">
            <label>标签（选填）</label>
            <TagInput value={formTags} onChange={setFormTags} suggestions={tagSuggestions} />
          </div>
        </form>
      </Modal>
    </main>
  )
}
