import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import type MindElixir from 'mind-elixir'
import type { MindElixirData, NodeObj } from 'mind-elixir'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Modal } from '../../components/Modal'
import {
  MINDMAP_SUBJECTS,
  mindMapApi,
  mindMapDetailQuery,
  mindMapListQuery,
  type MindMapDetail,
  type MindMapSummary,
} from '../../api/mindmap'
import { toast } from '../../lib/toast'
import { useTheme } from '../../lib/theme'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import styles from './MindMapPage.module.css'

const palette = ['#8165e6', '#0eaa98', '#e7785f', '#398dec', '#cc69a1', '#c58d21']

type ScopeFilter = 'all' | 'official' | 'mine'

function toMarkdown(node: NodeObj, depth = 0): string {
  const prefix = depth === 0 ? '# ' : `${'  '.repeat(depth - 1)}- `
  const children = (node.children ?? []).map((child) => toMarkdown(child, depth + 1)).join('\n')
  return children ? `${prefix}${node.topic}\n${children}` : `${prefix}${node.topic}`
}

function downloadBlob(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function formatUpdated(iso: string) {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return ''
  return format(date, 'MM-dd HH:mm')
}

export function MindMapPage() {
  const contentRef = useReveal()
  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()

  const [scope, setScope] = useState<ScopeFilter>('all')
  const [subjectFilter, setSubjectFilter] = useState('')
  const [keyword, setKeyword] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [dirty, setDirty] = useState(false)
  const [pendingSwitchId, setPendingSwitchId] = useState<number | null>(null)

  const [formOpen, setFormOpen] = useState<'create' | 'rename' | null>(null)
  const [formTitle, setFormTitle] = useState('')
  const [formSubject, setFormSubject] = useState<string>('数据结构')
  const [formChapter, setFormChapter] = useState('')
  const [submittingForm, setSubmittingForm] = useState(false)

  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [forking, setForking] = useState(false)

  const listQuery = useQuery(mindMapListQuery(userId))
  const allItems = listQuery.data ?? []

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLocaleLowerCase()
    return allItems.filter((item) => {
      if (scope === 'official' && !item.isOfficial) return false
      if (scope === 'mine' && item.isOfficial) return false
      if (subjectFilter && item.subject !== subjectFilter) return false
      if (!q) return true
      return [item.title, item.chapter, item.subject].some((text) => text.toLocaleLowerCase().includes(q))
    })
  }, [allItems, keyword, scope, subjectFilter])

  const activeId = useMemo(() => {
    if (selectedId !== null && allItems.some((item) => item.id === selectedId)) return selectedId
    return filteredItems[0]?.id ?? allItems[0]?.id ?? null
  }, [allItems, filteredItems, selectedId])

  const detailQuery = useQuery(mindMapDetailQuery(userId, activeId))
  const activeDetail = detailQuery.data

  function requestSelect(nextId: number) {
    if (nextId === activeId) return
    if (dirty && activeDetail && !activeDetail.isOfficial) {
      setPendingSwitchId(nextId)
      return
    }
    setDirty(false)
    setSelectedId(nextId)
  }

  function openCreateModal() {
    setFormTitle('')
    setFormSubject(subjectFilter || '自定义')
    setFormChapter('')
    setFormOpen('create')
  }

  function openRenameModal() {
    if (!activeDetail || activeDetail.isOfficial) return
    setFormTitle(activeDetail.title)
    setFormSubject(activeDetail.subject)
    setFormChapter(activeDetail.chapter)
    setFormOpen('rename')
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault()
    if (submittingForm) return
    const title = formTitle.trim()
    if (!title) {
      toast('请填写导图标题', 'error')
      return
    }
    setSubmittingForm(true)
    try {
      if (formOpen === 'create') {
        const { item } = await mindMapApi.create({
          title,
          subject: formSubject,
          chapter: formChapter.trim(),
        })
        await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
        queryClient.setQueryData(['mind-map', userId, item.id], item)
        setDirty(false)
        setSelectedId(item.id)
        setScope('all')
        setSubjectFilter('')
        setFormOpen(null)
        toast('已创建新导图', 'ok')
      } else if (formOpen === 'rename' && activeDetail && !activeDetail.isOfficial) {
        const { item } = await mindMapApi.update(activeDetail.id, {
          title,
          subject: formSubject,
          chapter: formChapter.trim(),
          data: activeDetail.data,
        })
        queryClient.setQueryData(['mind-map', userId, item.id], item)
        await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
        setFormOpen(null)
        toast('已更新导图信息', 'ok')
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败，请重试', 'error')
    } finally {
      setSubmittingForm(false)
    }
  }

  async function forkOfficialMap() {
    if (!activeDetail || forking) return
    setForking(true)
    try {
      const { item } = await mindMapApi.create({
        title: `${activeDetail.title}（我的笔记）`,
        subject: activeDetail.subject,
        chapter: activeDetail.chapter,
        sourceId: activeDetail.id,
      })
      await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      queryClient.setQueryData(['mind-map', userId, item.id], item)
      setDirty(false)
      setSelectedId(item.id)
      toast('已复制到我的导图，可以自由编辑并保存', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '复制失败，请重试', 'error')
    } finally {
      setForking(false)
    }
  }

  async function deleteActiveMap() {
    if (!activeDetail || activeDetail.isOfficial || deleting) return
    setDeleting(true)
    try {
      await mindMapApi.remove(activeDetail.id)
      setConfirmDelete(false)
      setDirty(false)
      setSelectedId(null)
      queryClient.removeQueries({ queryKey: ['mind-map', userId, activeDetail.id] })
      await queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      toast('已删除导图', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败，请重试', 'error')
    } finally {
      setDeleting(false)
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

        <div className={styles.layout} data-reveal="split">
          <aside className={`v3-card ${styles.libraryCard}`} aria-label="导图列表">
            <div className={styles.libraryHead}>
              <h2 className={styles.sectionTitle}>导图库</h2>
              <span className={styles.countChip}>{filteredItems.length} 份</span>
            </div>

            <div className={styles.pillGroup} role="group" aria-label="导图来源筛选">
              {([
                ['all', '全部'],
                ['official', '官方 408'],
                ['mine', '我的导图'],
              ] as const).map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  className={styles.pillBtn}
                  aria-pressed={scope === value}
                  onClick={() => setScope(value)}
                >
                  {text}
                </button>
              ))}
            </div>

            <div className={styles.pillGroup} role="group" aria-label="科目筛选">
              <button
                type="button"
                className={styles.pillBtn}
                aria-pressed={subjectFilter === ''}
                onClick={() => setSubjectFilter('')}
              >
                全部科目
              </button>
              {MINDMAP_SUBJECTS.map((subject) => (
                <button
                  key={subject}
                  type="button"
                  className={styles.pillBtn}
                  aria-pressed={subjectFilter === subject}
                  onClick={() => setSubjectFilter(subject)}
                >
                  {subject}
                </button>
              ))}
            </div>

            <input
              className="bh-input"
              aria-label="搜索导图标题或章节"
              placeholder="搜索标题或章节"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />

            {listQuery.isError && !listQuery.data ? (
              <div className={styles.listEmpty}>
                <p role="alert">暂时无法读取导图列表</p>
                <button type="button" className="bh-btn bh-btn-ghost mt-2" onClick={() => void listQuery.refetch()}>
                  重试
                </button>
              </div>
            ) : listQuery.isPending ? (
              <div className={styles.listEmpty} aria-busy="true">
                正在读取导图…
              </div>
            ) : filteredItems.length === 0 ? (
              <div className={styles.listEmpty}>
                {scope === 'mine' ? '还没有自建导图，点右上角「新建导图」或复制官方 408 导图吧' : '没有匹配的导图'}
              </div>
            ) : (
              <ul className={styles.mapList}>
                {filteredItems.map((item: MindMapSummary) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={styles.mapItem}
                      data-selected={item.id === activeId || undefined}
                      onClick={() => requestSelect(item.id)}
                    >
                      <div className={styles.mapItemTop}>
                        <div className={styles.mapBadges}>
                          <span className={item.isOfficial ? styles.officialBadge : styles.mineBadge}>
                            {item.isOfficial ? '官方 408' : '我的'}
                          </span>
                          <span className={styles.subjectTag}>{item.subject}</span>
                        </div>
                        <span className={styles.nodeCount}>{item.nodeCount} 节点</span>
                      </div>
                      <span className={styles.mapTitle}>{item.title}</span>
                      <span className={styles.mapChapter}>
                        {item.chapter || (item.isOfficial ? '408 官方章节' : `更新于 ${formatUpdated(item.updatedAt)}`)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>

          <section className={`v3-card ${styles.workspace}`} aria-label="导图编辑器">
            {activeDetail ? (
              <MapEditor
                key={activeDetail.id}
                detail={activeDetail}
                userId={userId}
                dirty={dirty}
                forking={forking}
                onDirtyChange={setDirty}
                onFork={() => void forkOfficialMap()}
                onRename={openRenameModal}
                onDelete={() => setConfirmDelete(true)}
              />
            ) : detailQuery.isError ? (
              <div className={styles.listEmpty}>
                <p role="alert">读取导图内容失败</p>
                <button type="button" className="bh-btn bh-btn-ghost mt-2" onClick={() => void detailQuery.refetch()}>
                  重试
                </button>
              </div>
            ) : (
              <div className={styles.listEmpty} aria-busy="true">
                正在载入思维导图…
              </div>
            )}
          </section>
        </div>
      </div>

      <Modal
        open={formOpen !== null}
        title={formOpen === 'rename' ? '编辑导图信息' : '新建思维导图'}
        onClose={() => setFormOpen(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setFormOpen(null)}>
              取消
            </button>
            <button type="submit" form="mindmap-meta-form" className="bh-btn bh-btn-grape" disabled={submittingForm}>
              {submittingForm ? '提交中…' : formOpen === 'rename' ? '保存信息' : '创建导图'}
            </button>
          </>
        }
      >
        <form id="mindmap-meta-form" className={styles.modalForm} onSubmit={(e) => void submitForm(e)}>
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
        </form>
      </Modal>

      <Modal
        open={confirmDelete}
        title="删除思维导图"
        onClose={() => setConfirmDelete(false)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setConfirmDelete(false)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" disabled={deleting} onClick={() => void deleteActiveMap()}>
              {deleting ? '删除中…' : '确认删除'}
            </button>
          </>
        }
      >
        <p className="bh-modal-text">确定要删除「{activeDetail?.title}」吗？删除后无法恢复。</p>
      </Modal>

      <Modal
        open={pendingSwitchId !== null}
        title="当前导图有未保存修改"
        onClose={() => setPendingSwitchId(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPendingSwitchId(null)}>
              留在这里
            </button>
            <button
              type="button"
              className="bh-btn bh-btn-grape"
              onClick={() => {
                const next = pendingSwitchId
                setPendingSwitchId(null)
                setDirty(false)
                if (next !== null) setSelectedId(next)
              }}
            >
              放弃修改并切换
            </button>
          </>
        }
      >
        <p className="bh-modal-text">切换前请先点击工具栏「保存」，否则当前未保存的节点改动将丢失。</p>
      </Modal>
    </main>
  )
}

function MapEditor({
  detail,
  userId,
  dirty,
  forking,
  onDirtyChange,
  onFork,
  onRename,
  onDelete,
}: {
  detail: MindMapDetail
  userId: number | undefined
  dirty: boolean
  forking: boolean
  onDirtyChange: (dirty: boolean) => void
  onFork: () => void
  onRename: () => void
  onDelete: () => void
}) {
  const queryClient = useQueryClient()
  const canvas = useRef<HTMLDivElement>(null)
  const instance = useRef<MindElixir>()
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'dirty' | 'error'>('saved')
  const [selection, setSelection] = useState({ editable: false, removable: false })
  const [history, setHistory] = useState({ undo: false, redo: false })
  const [scale, setScale] = useState(100)
  const [exporting, setExporting] = useState(false)

  const readOnly = detail.isOfficial

  const saveToServer = useCallback(async () => {
    const editor = instance.current
    if (!editor || readOnly || saving) return
    setSaving(true)
    try {
      const payload = editor.getData()
      delete payload.theme
      const { item } = await mindMapApi.update(detail.id, {
        title: detail.title,
        subject: detail.subject,
        chapter: detail.chapter,
        data: JSON.stringify(payload),
      })
      queryClient.setQueryData(['mind-map', userId, item.id], item)
      void queryClient.invalidateQueries({ queryKey: ['mind-maps', userId] })
      setSaveStatus('saved')
      onDirtyChange(false)
      toast('导图已保存', 'ok')
    } catch (error) {
      setSaveStatus('error')
      toast(error instanceof Error ? error.message : '保存失败，请重试', 'error')
    } finally {
      setSaving(false)
    }
  }, [detail.chapter, detail.id, detail.subject, detail.title, onDirtyChange, queryClient, readOnly, saving, userId])

  useEffect(() => {
    const el = canvas.current!
    let disposed = false
    let mind: MindElixir | undefined
    let initialized = false
    let unsubscribeTheme: (() => void) | undefined

    async function init() {
      const [{ default: Editor }] = await Promise.all([import('mind-elixir'), import('mind-elixir/style.css')])
      if (disposed) return

      const theme = (dark: boolean) => {
        const base = dark ? Editor.DARK_THEME : Editor.THEME
        return {
          ...base,
          palette,
          cssVar: {
            ...base.cssVar,
            '--bgcolor': 'transparent',
            '--root-bgcolor': '#5142ba',
            '--root-color': '#fff',
            '--root-border-color': '#8c80ec',
            '--root-radius': '14px',
            '--main-radius': '10px',
            '--main-bgcolor': dark ? '#292842' : '#fff',
            '--selected': dark ? '#aaa0ff' : '#6b55dc',
            '--topic-padding': '7px 12px',
          },
        }
      }
      const currentTheme = () => theme(useTheme.getState().dark)
      const parsed = JSON.parse(detail.data) as MindElixirData

      const editor = new Editor({
        el,
        theme: currentTheme(),
        direction: Editor.SIDE,
        newTopicName: '新主题',
        editable: !readOnly,
        keypress: !readOnly,
        toolBar: false,
        contextMenu: false,
        allowUndo: !readOnly,
        scaleMin: 0.15,
        handleWheel(event) {
          if (!event.ctrlKey && !event.metaKey) return
          event.preventDefault()
          editor.scale(editor.scaleVal * (event.deltaY < 0 ? 1.1 : 1 / 1.1))
        },
      })
      mind = editor
      const error = await editor.init({ ...structuredClone(parsed), theme: currentTheme() })
      initialized = true
      if (disposed) {
        editor.destroy()
        return
      }
      if (error) throw error

      const updateSelection = () =>
        setSelection({
          editable: !readOnly && !!editor.currentNode,
          removable: !readOnly && editor.currentNodes.some((node) => node.nodeObj.id !== editor.nodeData.id),
        })
      const updateHistory = () =>
        setHistory({
          undo: !readOnly && !!editor.historyStack?.canUndo,
          redo: !readOnly && !!editor.historyStack?.canRedo,
        })
      const markDirty = () => {
        if (readOnly) return
        setSaveStatus('dirty')
        onDirtyChange(true)
      }

      editor.bus.addListener('operation', markDirty)
      editor.bus.addListener('selectNodes', updateSelection)
      editor.bus.addListener('unselectNodes', updateSelection)
      editor.bus.addListener('scale', (value) => setScale(Math.round(value * 100)))
      const unsubscribeHistory = editor.historyStack?.subscribe(() => {
        updateHistory()
        updateSelection()
      })
      if (unsubscribeHistory) editor.disposable.push(unsubscribeHistory)
      unsubscribeTheme = useTheme.subscribe((state, previous) => {
        if (state.dark !== previous.dark) editor.changeTheme(currentTheme())
      })
      instance.current = editor
      editor.clearHistory?.()
      editor.scaleFit()
      if (el.clientWidth < 500 && editor.scaleVal < 0.65) editor.scale(0.65)
      setScale(Math.round(editor.scaleVal * 100))
      setReady(true)
    }

    void init().catch(() => {
      if (!disposed) setFailed(true)
    })
    return () => {
      disposed = true
      instance.current = undefined
      unsubscribeTheme?.()
      if (initialized) mind?.destroy()
    }
  }, [detail.data, detail.id, onDirtyChange, readOnly])

  useEffect(() => {
    if (readOnly) return
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void saveToServer()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [readOnly, saveToServer])

  function addChild() {
    const editor = instance.current
    if (editor && !readOnly) void editor.addChild(editor.currentNode ?? editor.findEle(editor.nodeData.id))
  }

  function removeNodes() {
    const editor = instance.current
    if (editor && !readOnly) {
      void editor.removeNodes(editor.currentNodes.filter((node) => node.nodeObj.id !== editor.nodeData.id))
    }
  }

  async function exportPng() {
    const editor = instance.current
    if (!editor) return
    setExporting(true)
    try {
      const { downloadImage } = await import('@mind-elixir/export-mindmap')
      if (instance.current === editor) await downloadImage(editor, 'png')
    } catch {
      toast('导出 PNG 失败，请重试', 'error')
    } finally {
      setExporting(false)
    }
  }

  function exportJson() {
    const editor = instance.current
    if (!editor) return
    const payload = editor.getData()
    delete payload.theme
    downloadBlob(`${detail.title}.json`, JSON.stringify(payload, null, 2), 'application/json')
  }

  function exportMarkdown() {
    const editor = instance.current
    if (!editor) return
    downloadBlob(`${detail.title}.md`, toMarkdown(editor.getData().nodeData), 'text/markdown;charset=utf-8')
  }

  return (
    <>
      <div className={styles.editorHead}>
        <div className={styles.editorTitleGroup}>
          <h2 className={styles.editorTitle}>{detail.title}</h2>
          <span className={readOnly ? styles.officialBadge : styles.mineBadge}>
            {readOnly ? '官方 408（不可删除）' : '我的导图'}
          </span>
          <span className={styles.countChip}>{detail.subject}</span>
        </div>

        <div className={styles.exportGroup}>
          {readOnly ? (
            <button type="button" className="bh-btn bh-btn-grape" disabled={forking} onClick={onFork}>
              {forking ? '复制中…' : '复制为我的导图'}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="bh-btn bh-btn-grape"
                disabled={!ready || saving}
                onClick={() => void saveToServer()}
              >
                {saving ? '保存中…' : dirty ? '保存*' : '保存'}
              </button>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={onRename}>
                重命名
              </button>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={onDelete}>
                删除导图
              </button>
            </>
          )}
        </div>
      </div>

      <div className={styles.toolbar}>
        {!readOnly ? (
          <div className={styles.tools} role="group" aria-label="编辑节点">
            <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolBtn}`} disabled={!ready} onClick={addChild}>
              ＋ 子节点
            </button>
            <button
              type="button"
              className={`bh-btn bh-btn-ghost ${styles.toolBtn}`}
              disabled={!selection.editable}
              onClick={() => void instance.current?.beginEdit()}
            >
              编辑
            </button>
            <button
              type="button"
              className={`bh-btn bh-btn-ghost ${styles.toolBtn}`}
              disabled={!selection.removable}
              onClick={removeNodes}
            >
              删除节点
            </button>
            <button
              type="button"
              className={`bh-btn bh-btn-ghost ${styles.toolBtn}`}
              disabled={!history.undo}
              onClick={() => instance.current?.undo()}
            >
              撤销
            </button>
            <button
              type="button"
              className={`bh-btn bh-btn-ghost ${styles.toolBtn}`}
              disabled={!history.redo}
              onClick={() => instance.current?.redo()}
            >
              重做
            </button>
          </div>
        ) : (
          <span className={styles.nodeCount}>官方章节导图不可修改或删除，点击「复制为我的导图」即可自由编辑</span>
        )}

        <div className={styles.exportGroup} role="group" aria-label="导出导图">
          <button
            type="button"
            className={`bh-btn bh-btn-ghost ${styles.toolBtn}`}
            disabled={!ready || exporting}
            onClick={() => void exportPng()}
          >
            {exporting ? '导出中…' : '导出 PNG'}
          </button>
          <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolBtn}`} disabled={!ready} onClick={exportJson}>
            导出 JSON
          </button>
          <button
            type="button"
            className={`bh-btn bh-btn-ghost ${styles.toolBtn}`}
            disabled={!ready}
            onClick={exportMarkdown}
          >
            导出 Markdown
          </button>
        </div>
      </div>

      <div className={styles.stage}>
        <div ref={canvas} className={styles.canvas} aria-label="思维导图画布" />
        {failed && (
          <div className={styles.message}>
            <p role="alert">导图打开失败，请刷新重试</p>
          </div>
        )}
        <div className={styles.zoom} role="group" aria-label="画布缩放">
          <button
            type="button"
            className={`bh-btn bh-btn-ghost ${styles.toolBtn}`}
            aria-label="缩小"
            disabled={!ready}
            onClick={() => {
              const editor = instance.current
              if (editor) editor.scale(editor.scaleVal / 1.2)
            }}
          >
            −
          </button>
          <span>{scale}%</span>
          <button
            type="button"
            className={`bh-btn bh-btn-ghost ${styles.toolBtn}`}
            aria-label="放大"
            disabled={!ready}
            onClick={() => {
              const editor = instance.current
              if (editor) editor.scale(editor.scaleVal * 1.2)
            }}
          >
            ＋
          </button>
          <button
            type="button"
            className={`bh-btn bh-btn-ghost ${styles.toolBtn}`}
            disabled={!ready}
            onClick={() => instance.current?.scaleFit()}
          >
            适应画布
          </button>
        </div>
      </div>

      <footer className={styles.footer}>
        <span>{readOnly ? '拖动画布浏览 · Ctrl/Cmd + 滚轮缩放' : '双击编辑节点 · 拖动画布移动 · Ctrl/Cmd + S 保存'}</span>
        <span role="status" data-save={readOnly ? 'official' : saveStatus}>
          {readOnly
            ? '官方 408 导图（只读）'
            : saveStatus === 'error'
              ? '保存失败，请重试'
              : dirty
                ? '有未保存修改'
                : '已保存到账号'}
        </span>
      </footer>
    </>
  )
}
