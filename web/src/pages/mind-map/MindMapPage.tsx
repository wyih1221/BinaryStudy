import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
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
import { MindMapThumbnail } from './MindMapThumbnail'
import styles from './MindMapPage.module.css'

const subjectAccent: Record<string, string> = {
  数据结构: '#6366f1',
  计算机组成原理: '#0eaa98',
  操作系统: '#e7785f',
  计算机网络: '#398dec',
  自定义: '#cc69a1',
}

const legacySubjectPrefix: Partial<Record<string, string>> = {
  计算机组成原理: '计组',
  计算机网络: '计网',
}

type ScopeFilter = 'all' | 'official' | 'mine'

function subjectLabel(subject: string) {
  return subject === '自定义' ? '其他' : subject
}

function subjectGroup(subject: string) {
  return MINDMAP_SUBJECTS.some((value) => value === subject) ? subject : '自定义'
}

function chapterName(chapter: string) {
  return chapter.replace(/^第\s*[\d一二三四五六七八九十百]+\s*章[\s:：、.．]*/u, '').trim()
}

function cardTitle(item: MindMapSummary) {
  const title = item.title.trim()
  const prefix = [item.subject, legacySubjectPrefix[item.subject]].find((name) => name && title.startsWith(name))
  if (!prefix) return item.isOfficial ? chapterName(title) || title : title
  const suffix = title.slice(prefix.length)
  const withoutSubject = suffix.replace(/^[\s:：·|｜/／—–-]+/u, '')
  const chapter = chapterName(item.chapter)
  if (!suffix) return chapter || title
  return withoutSubject !== suffix || suffix === chapter || suffix === item.chapter
    ? chapterName(withoutSubject) || title
    : title
}

function cardTags(item: MindMapSummary, title: string) {
  const subject = subjectLabel(item.subject)
  const chapter = chapterName(item.chapter)
  const tags = (item.tags ?? []).map(subjectLabel)
  const chapterLabel = chapter && tags.includes(title) ? title : chapter
  const builtIn = new Set<string>([...MINDMAP_SUBJECTS.filter((value) => value !== '自定义'), chapter, chapterLabel, '408', '官方'])
  const ordered = [subject, chapterLabel, ...(item.isOfficial ? ['408', '官方'] : ['我的']), ...tags]
  return [...new Set(ordered.filter(Boolean).filter((tag) => tag !== chapter || !chapterLabel || chapter === chapterLabel))]
    .map((tag) => ({ tag, builtIn: tag !== '其他' && tag !== '我的' && builtIn.has(tag) }))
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
  const allItems = useMemo(() => (listQuery.data ?? []).map((item) => {
    const title = cardTitle(item)
    return { item, title, tags: cardTags(item, title) }
  }), [listQuery.data])

  const tagSuggestions = useMemo(() => {
    const set = new Set<string>(['408', ...MINDMAP_SUBJECTS.map(subjectLabel)])
    for (const { item } of allItems) {
      for (const tag of item.tags ?? []) set.add(tag)
    }
    return [...set]
  }, [allItems])

  const officialCount = useMemo(() => allItems.filter(({ item }) => item.isOfficial).length, [allItems])
  const mineCount = allItems.length - officialCount

  const subjectCounts = useMemo(() => {
    const scoped = allItems.filter(({ item }) => {
      if (scope === 'official' && !item.isOfficial) return false
      if (scope === 'mine' && item.isOfficial) return false
      return true
    })
    const counts: Record<string, number> = {}
    for (const subject of MINDMAP_SUBJECTS) counts[subject] = 0
    for (const { item } of scoped) {
      const group = subjectGroup(item.subject)
      counts[group] += 1
    }
    return { total: scoped.length, bySubject: counts }
  }, [allItems, scope])

  const filteredItems = useMemo(() => {
    const q = keyword.trim().replace(/^#+/, '').toLocaleLowerCase()
    return allItems.filter(({ item, title, tags }) => {
      if (scope === 'official' && !item.isOfficial) return false
      if (scope === 'mine' && item.isOfficial) return false
      if (subjectFilter && subjectGroup(item.subject) !== subjectFilter) return false
      if (!q) return true
      return [item.title, title, item.chapter, item.subject, ...tags.map(({ tag }) => tag)].some((text) =>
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
                  <span>{subjectLabel(subject)}</span>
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
                {filteredItems.map(({ item, title, tags }) => {
                  const accent = subjectAccent[subjectGroup(item.subject)]
                  return (
                    <Link
                      key={item.id}
                      to={`/mind-map/${item.id}`}
                      className={styles.hubCard}
                    >
                      <MindMapThumbnail item={item} userId={userId} accent={accent} />
                      <div className={styles.hubCardBody}>
                        <span className={styles.hubCardTitle} title={title}>{title}</span>
                        <div className={styles.hubCardMeta}>
                          <div className={styles.hubCardTags} aria-label="导图标签" title={tags.map(({ tag }) => tag).join('、')}>
                            {tags.map(({ tag, builtIn }) => (
                              <span key={tag} className={styles.hubTagChip} data-built-in={builtIn || undefined}>{tag}</span>
                            ))}
                          </div>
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
                <option key={s} value={s}>{subjectLabel(s)}</option>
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
