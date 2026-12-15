import { useEffect, useMemo, useRef, useState } from 'react'
import { Modal } from '../../components/Modal'
import { SearchInput } from '../../components/SearchInput'
import { DeleteIconButton } from '../../components/DeleteIconButton'
import iconStyles from '../../components/CardIconButton.module.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { USE_MOCK } from '../../api/http'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { useAssistantName } from '../../stores/assistant'
import { useAuth } from '../../stores/auth'
import {
  batchDeleteConversations,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
  streamConversationMessage,
  updateNoteEdit,
  type Conversation,
  type Transcript,
} from './assistantApi'
import { readDrafts, type Draft } from '../diary/diaryStore'
import { planDraftContext, serializeDraftSelection } from './notePlan'
import { NotePlanDialog } from './NotePlanDialog'
import { SchedulePlanDialog, type SchedulePlan } from './SchedulePlanDialog'
import { MindMapPlanDialog, type MindMapPlan } from './MindMapPlanDialog'
import { UtilityPlanDialog, type UtilityPlan } from './UtilityPlanDialog'
import { useFocusTimer } from '../focus/FocusTimerProvider'
import { MarkdownReply, NoteEditCard, NoteLinkCard } from './NoteCards'
import styles from './AssistantPage.module.css'

const starterPrompts = [
  {
    id: 'summary',
    title: '总结今日学习',
    desc: '汇总今天的做题与专注，生成一篇浅蓝色笔记',
    prompt: '总结我今天的学习，写成一篇浅蓝色笔记',
  },
  {
    id: 'stats',
    title: '查看今日进度',
    desc: '统计今天完成的题目数量与专注时长',
    prompt: '帮我统计今天做了多少题、专注了多久',
  },
  {
    id: 'search',
    title: '检索个人笔记',
    desc: '按标题、关键词或日期找回之前写过的笔记',
    prompt: '帮我找一下我之前写过的学习笔记',
  },
  {
    id: 'qa',
    title: '知识点答疑',
    desc: '梳理数据结构中栈和队列的核心区别与应用场景',
    prompt: '帮我梳理一下数据结构中栈和队列的核心区别',
  },
] as const

function PromptIcon({ id }: { id: (typeof starterPrompts)[number]['id'] }) {
  if (id === 'summary') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
      </svg>
    )
  }
  if (id === 'stats') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 3v18h18" />
        <path d="m19 9-5 5-4-4-3 3" />
      </svg>
    )
  }
  if (id === 'search') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </svg>
    )
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <path d="M12 17h.01" />
      <circle cx="12" cy="12" r="10" />
    </svg>
  )
}

export function AssistantPage() {
  const [deletion, setDeletion] = useState<{ title: string; content: string; onOk: () => Promise<void> } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const contentRef = useReveal()
  const name = useAssistantName()
  const owner = useAuth((state) => state.user?.id)
  const queryClient = useQueryClient()
  const { startSession, pauseTimer, resumeTimer } = useFocusTimer()
  const [params, setParams] = useSearchParams()
  const currentId = params.get('conversation')
  const historyKey = ['assistant-conversations', owner]
  const transcriptKey = [...historyKey, currentId]

  const history = useQuery({
    queryKey: historyKey,
    queryFn: listConversations,
    enabled: USE_MOCK || owner != null,
    retry: false,
  })
  const transcript = useQuery({
    queryKey: transcriptKey,
    queryFn: () => getConversation(String(currentId)),
    enabled: (USE_MOCK || owner != null) && currentId != null,
    retry: false,
  })

  const [attached, setAttached] = useState<Draft>()
  const [plan, setPlan] = useState<Transcript['notePlan']>()
  const [schedulePlan, setSchedulePlan] = useState<SchedulePlan>()
  const [mindMapPlan, setMindMapPlan] = useState<MindMapPlan>()
  const [utilityPlan, setUtilityPlan] = useState<UtilityPlan>()
  const [localDraftNotice, setLocalDraftNotice] = useState<{ text: string; count: number } | null>(null)
  const [pendingDraftScope, setPendingDraftScope] = useState<{
    mode: 'disambiguate' | 'confirm-scope'
    text: string
    candidates: Draft[]
    selectedIds: string[]
    fromComposer: boolean
    options?: { replaceFromMessageId?: number; restoreInputOnAbort?: boolean }
  } | null>(null)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState<'new' | 'send' | 'edit'>()
  const [pendingUserText, setPendingUserText] = useState('')
  const [streamStatus, setStreamStatus] = useState('')
  const [streamReply, setStreamReply] = useState('')
  const [error, setError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const [copiedId, setCopiedId] = useState<number | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [manageMode, setManageMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<number[]>([])

  const [renameTarget, setRenameTarget] = useState<Conversation | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renaming, setRenaming] = useState(false)

  const [editingMessageId, setEditingMessageId] = useState<number | null>(null)
  const [editingMessageText, setEditingMessageText] = useState('')

  const messageListRef = useRef<HTMLDivElement>(null)
  const copyTimerRef = useRef<number>()
  const abortRef = useRef<AbortController | null>(null)
  const sendIntentRef = useRef<{ restoreInputOnAbort: boolean; rawText: string }>({
    restoreInputOnAbort: false,
    rawText: '',
  })

  const messages = transcript.data?.messages
  const currentConversation = useMemo(
    () => transcript.data?.conversation ?? history.data?.find((item) => String(item.id) === currentId),
    [transcript.data?.conversation, history.data, currentId],
  )

  const filteredHistory = useMemo(() => {
    const list = history.data ?? []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return list
    return list.filter((item) => item.title.toLowerCase().includes(q))
  }, [history.data, searchQuery])

  useEffect(() => {
    setAttached(undefined)
    setPlan(undefined)
    setSchedulePlan(undefined)
    setMindMapPlan(undefined)
    setUtilityPlan(undefined)
    setLocalDraftNotice(null)
    setPendingDraftScope(null)
  }, [owner])

  const hasMessages = !!(messages?.length || pendingUserText)
  const isStreaming = pending === 'send'

  useEffect(() => {
    const list = messageListRef.current
    if (!list) return
    list.scrollTop = hasMessages ? list.scrollHeight : 0
    setShowScrollBottom(false)
  }, [currentId, hasMessages, messages?.at(-1)?.id, pendingUserText, streamReply])

  useEffect(() => {
    if (!drawerOpen) return
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen])

  useEffect(
    () => () => {
      abortRef.current?.abort()
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
    },
    [],
  )

  function abortActiveStream(silent = true) {
    if (abortRef.current) {
      if (silent) sendIntentRef.current.restoreInputOnAbort = false
      abortRef.current.abort()
      abortRef.current = null
    }
  }

  function selectConversation(id: number) {
    abortActiveStream(true)
    setAttached(undefined)
    setParams({ conversation: String(id) })
    setMessage('')
    setError('')
    setEditingMessageId(null)
    setDrawerOpen(false)
  }

  async function ensureNewConversation() {
    const conversation = await createConversation()
    queryClient.setQueryData<Transcript>([...historyKey, String(conversation.id)], { conversation, messages: [] })
    void queryClient.invalidateQueries({ queryKey: historyKey, exact: true })
    return conversation
  }

  async function startConversation() {
    abortActiveStream(true)
    setPending('new')
    setError('')
    try {
      const conv = await ensureNewConversation()
      selectConversation(conv.id)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '新建会话失败，请重试')
    } finally {
      setPending(undefined)
    }
  }

  function cancelStreaming() {
    if (!abortRef.current) return
    abortRef.current.abort()
    abortRef.current = null
    toast('已取消提问', 'ok')
  }

  async function send(
    overrideText?: string,
    options?: {
      replaceFromMessageId?: number
      restoreInputOnAbort?: boolean
      draftPayload?: string
      attachedDraft?: Draft
    },
  ) {
    const raw = (overrideText ?? message).trim()
    if (pending || !raw) return

    const draft = options?.attachedDraft ?? (overrideText === undefined ? attached : undefined)
    if (draft && (draft.ownerId !== owner || !readDrafts().some(item => item.id === draft.id && item.savedAt === draft.savedAt))) {
      setError('草稿已变化，请重新选择')
      return
    }

    let draftPayload = options?.draftPayload
    let singleMatchedDraft = draft
    if (!draft && draftPayload === undefined) {
      const decision = planDraftContext(raw, messages?.at(-2)?.content)
      if (decision.kind === 'local-count') {
        if (overrideText === undefined) setMessage('')
        setError('')
        setLocalDraftNotice({
          text: decision.count === 0
            ? '当前浏览器的草稿箱是空的。'
            : `当前浏览器共有 ${decision.count} 篇本机草稿（已在本机处理，未发送给模型）。`,
          count: decision.count,
        })
        return
      }
      if (decision.kind === 'local-list') {
        if (overrideText === undefined) setMessage('')
        setError('')
        if (decision.count === 0) {
          setLocalDraftNotice({ text: '当前浏览器的草稿箱是空的。', count: 0 })
        } else {
          setLocalDraftNotice(null)
          setPlan({ scope: 'draft', action: 'list', ids: [], query: '' })
        }
        return
      }
      if (decision.kind === 'local-clear') {
        if (overrideText === undefined) setMessage('')
        setError('')
        if (decision.count === 0) {
          setLocalDraftNotice({ text: '当前浏览器的草稿箱是空的。', count: 0 })
        } else {
          setLocalDraftNotice(null)
          setPlan({ scope: 'draft', action: 'delete', ids: [], query: '' })
        }
        return
      }
      if (decision.kind === 'disambiguate') {
        setPendingDraftScope({
          mode: 'disambiguate',
          text: raw,
          candidates: decision.matches,
          selectedIds: [],
          fromComposer: overrideText === undefined,
          options: { replaceFromMessageId: options?.replaceFromMessageId, restoreInputOnAbort: options?.restoreInputOnAbort },
        })
        return
      }
      if (decision.kind === 'confirm-scope') {
        setPendingDraftScope({
          mode: 'confirm-scope',
          text: raw,
          candidates: decision.candidates,
          selectedIds: decision.candidates.map((item) => item.id),
          fromComposer: overrideText === undefined,
          options: { replaceFromMessageId: options?.replaceFromMessageId, restoreInputOnAbort: options?.restoreInputOnAbort },
        })
        return
      }
      if (decision.kind === 'send') {
        draftPayload = decision.payload
        singleMatchedDraft = decision.drafts[0]
      }
    }

    setLocalDraftNotice(null)
    const restoreOnAbort = options?.restoreInputOnAbort ?? overrideText === undefined
    sendIntentRef.current = { restoreInputOnAbort: restoreOnAbort, rawText: raw }

    const controller = new AbortController()
    abortRef.current = controller

    setPending('send')
    setPendingUserText(raw)
    setStreamStatus('正在连接助手…')
    setStreamReply('')
    if (overrideText === undefined) setMessage('')
    setEditingMessageId(null)
    setError('')

    try {
      let id = currentId
      if (id == null) {
        id = String((await ensureNewConversation()).id)
        setParams({ conversation: id }, { replace: true })
      }
      const key = [...historyKey, id]
      let streamError = ''

      await streamConversationMessage(
        id,
        { message: raw, replaceFromMessageId: options?.replaceFromMessageId,
          draft: draft
            ? JSON.stringify({ title: draft.title, body: draft.body, date: draft.date, time: draft.time, tags: draft.tags, mood: draft.mood })
            : draftPayload },
        {
          onStatus(text) {
            setStreamStatus(text)
          },
          onDelta(chunk) {
            setStreamReply((prev) => prev + chunk)
          },
          onDone(turn) {
            if (turn.notePlan) {
              setPlan({
                ...turn.notePlan,
                attached: singleMatchedDraft && turn.notePlan.scope === 'draft' ? singleMatchedDraft : undefined,
              })
            }
            if (turn.schedulePlan) {
              setSchedulePlan(turn.schedulePlan)
            }
            if (turn.scheduleMutated) {
              void queryClient.invalidateQueries({ queryKey: ['schedule', owner] })
            }
            if (turn.mindMapPlan) {
              setMindMapPlan(turn.mindMapPlan)
            }
            if (turn.mindMapMutated) {
              void queryClient.invalidateQueries({ queryKey: ['mind-maps', owner] })
              void queryClient.invalidateQueries({ queryKey: ['mind-map', owner] })
            }
            if (turn.fortuneMutated) {
              void queryClient.invalidateQueries({ queryKey: ['fortune', owner] })
            }
            if (turn.focusMutated) {
              void queryClient.invalidateQueries({ queryKey: ['focus', owner] })
            }
            if (turn.utilityPlan) {
              const up = turn.utilityPlan
              if (up.action === 'start_timer') {
                startSession({ mode: up.mode, minutes: up.minutes, label: up.label })
              } else if (up.action === 'pause_timer') {
                pauseTimer()
              } else if (up.action === 'resume_timer') {
                resumeTimer()
              } else {
                setUtilityPlan(up)
              }
            }
            if (attached && overrideText === undefined) setAttached(undefined)
            queryClient.setQueryData<Transcript>(key, (previous) => {
              if (!previous) return turn
              return {
                conversation: turn.conversation,
                messages: [...previous.messages.filter((item) => item.id < turn.messages[0].id), ...turn.messages],
              }
            })
            void queryClient.invalidateQueries({ queryKey: historyKey })
          },
          onError(msg) {
            streamError = msg
          },
        },
        controller.signal,
      )

      if (streamError) {
        if (restoreOnAbort) setMessage(raw)
        setError(streamError)
      }
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') {
        if (sendIntentRef.current.restoreInputOnAbort) {
          setMessage(sendIntentRef.current.rawText)
        }
      } else {
        if (restoreOnAbort) setMessage(raw)
        setError(failure instanceof Error ? failure.message : '发送失败，请重试')
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setPending(undefined)
      setPendingUserText('')
      setStreamStatus('')
      setStreamReply('')
    }
  }

  async function handleNoteEditAction(id: number, action: 'confirm' | 'cancel') {
    if (pending || currentId == null) return
    setError('')
    setPending('edit')
    try {
      const updated = await updateNoteEdit(currentId, id, action)
      queryClient.setQueryData<Transcript>(transcriptKey, (previous) =>
        previous
          ? {
              ...previous,
              messages: previous.messages.map((item) => (item.id === updated.id ? updated : item)),
            }
          : previous,
      )
      void queryClient.invalidateQueries({ queryKey: transcriptKey })
      if (updated.noteEdit?.status === 'applied') {
        void queryClient.invalidateQueries({ queryKey: ['diary', owner] })
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '更新笔记失败，请重试')
    } finally {
      setPending(undefined)
    }
  }

  async function copyContent(id: number, content: string) {
    try {
      await navigator.clipboard.writeText(content)
      setCopiedId(id)
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1800)
      toast('已复制内容', 'ok')
    } catch {
      toast('复制失败，请手动选中复制', 'error')
    }
  }

  function handleStarterClick(prompt: string) {
    if (!pending && (currentId == null || transcript.data || USE_MOCK)) {
      void send(prompt, { restoreInputOnAbort: false })
    }
  }

  function openRenameModal(conv: Conversation) {
    setRenameTarget(conv)
    setRenameDraft(conv.title)
  }

  async function submitRename() {
    if (!renameTarget) return
    const trimmed = renameDraft.trim()
    if (!trimmed) {
      toast('请输入对话名称', 'error')
      return
    }
    setRenaming(true)
    try {
      const updated = await renameConversation(renameTarget.id, trimmed)
      queryClient.setQueryData<Conversation[]>(historyKey, (prev) =>
        prev?.map((item) => (item.id === updated.id ? updated : item)),
      )
      queryClient.setQueryData<Transcript>([...historyKey, String(updated.id)], (prev) =>
        prev ? { ...prev, conversation: updated } : prev,
      )
      toast('已重命名对话', 'ok')
      setRenameTarget(null)
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : '重命名失败', 'error')
    } finally {
      setRenaming(false)
    }
  }

  function confirmDeleteSingle(conv: Conversation) {
    setDeletion({
      title: '删除对话',
      content: `确定删除「${conv.title}」吗？删除后不可恢复。`,
      onOk: async () => {
        try {
          await deleteConversation(conv.id)
          if (String(conv.id) === currentId) {
            abortActiveStream(true)
            setParams({}, { replace: true })
          }
          setSelectedIds((prev) => prev.filter((id) => id !== conv.id))
          void queryClient.invalidateQueries({ queryKey: historyKey })
          toast('已删除对话', 'ok')
        } catch (failure) {
          toast(failure instanceof Error ? failure.message : '删除失败，请重试', 'error')
        }
      },
    })
  }

  function confirmBatchDelete(all: boolean) {
    const count = all ? history.data?.length ?? 0 : selectedIds.length
    if (count === 0) return
    setDeletion({
      title: all ? '清空全部对话' : `删除选中的 ${count} 条对话`,
      content: all ? '确定清空所有历史对话吗？此操作不可恢复。' : `确定删除选中的 ${count} 条对话吗？此操作不可恢复。`,
      onOk: async () => {
        try {
          await batchDeleteConversations(all ? { all: true } : { ids: selectedIds })
          if (all || (currentId != null && selectedIds.includes(Number(currentId)))) {
            abortActiveStream(true)
            setParams({}, { replace: true })
          }
          setSelectedIds([])
          setManageMode(false)
          void queryClient.invalidateQueries({ queryKey: historyKey })
          toast(all ? '已清空全部对话' : `已删除 ${count} 条对话`, 'ok')
        } catch (failure) {
          toast(failure instanceof Error ? failure.message : '删除失败，请重试', 'error')
        }
      },
    })
  }

  function handleRegenerate(assistantIndex: number) {
    if (!messages || pending) return
    for (let i = assistantIndex - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') {
        void send(messages[i].content, {
          replaceFromMessageId: messages[i].id,
          restoreInputOnAbort: false,
        })
        return
      }
    }
  }

  function handleFeedScroll() {
    const el = messageListRef.current
    if (!el) return
    setShowScrollBottom(el.scrollHeight - el.scrollTop - el.clientHeight > 120)
  }

  function scrollToBottom() {
    const el = messageListRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }

  function toggleHistoryPane() {
    if (window.innerWidth < 1024) {
      setDrawerOpen((open) => !open)
    } else {
      setSidebarOpen((open) => !open)
    }
  }

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 160) + 'px'
  }, [message, sidebarOpen])

  const composerDisabled = (!!pending && !isStreaming) || (currentId != null && !transcript.data && !USE_MOCK)
  const historyCount = history.data?.length ?? 0
  const allFilteredSelected =
    filteredHistory.length > 0 && filteredHistory.every((item) => selectedIds.includes(item.id))

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div ref={contentRef} className="app-page-content">
        <div className={`v3-page-head ${styles.heading}`}>
          <h1 className="v41-page-title flex items-center gap-2.5">
            <PageTitleIcon route="/assistant" />
            <span>{name}</span>
          </h1>
          <Link
            to="/settings#assistant-name"
            className="bh-btn bh-btn-grape"
          >
            自定义名称
          </Link>
        </div>

        <div
          className={`v3-card ${styles.workspace}`}
          data-sidebar-open={sidebarOpen ? 'true' : 'false'}
          data-drawer-open={drawerOpen ? 'true' : 'false'}
        >
          <button
            type="button"
            className={styles.drawerBackdrop}
            aria-label="关闭会话历史"
            onClick={() => setDrawerOpen(false)}
          />

          <aside className={styles.sidebar} aria-label="会话历史">
            <div className={styles.sidebarTop}>
              <button
                type="button"
                className={`bh-btn bh-btn-grape ${styles.newChatBtn}`}
                disabled={!!pending}
                onClick={() => void startConversation()}
              >
                <span aria-hidden="true">＋</span>
                <span>{pending === 'new' ? '正在新建…' : '新建对话'}</span>
              </button>
              <div className={styles.sidebarSearchWrap}>
                <SearchInput
                  type="search"
                  aria-label="搜索历史对话"
                  onClear={() => setSearchQuery('')}
                  placeholder="搜索历史对话"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>

            <div className={styles.sidebarSection}>
              <span>近期对话 {historyCount > 0 ? `(${historyCount})` : ''}</span>
              {historyCount > 0 && (
                <button className={styles.textAction}
                  onClick={() => {
                    setManageMode((v) => !v)
                    setSelectedIds([])
                  }}
                >
                  {manageMode ? '完成' : '管理'}
                </button>
              )}
            </div>

            {manageMode && historyCount > 0 && (
              <div className={styles.manageBar}>
                <label className="flex items-center gap-1.5 text-[12px]">
                  <input type="checkbox" checked={allFilteredSelected}
                    ref={el => { if (el) el.indeterminate = !allFilteredSelected && filteredHistory.some(item => selectedIds.includes(item.id)) }}
                    onChange={e => setSelectedIds(e.target.checked ? filteredHistory.map(item => item.id) : [])} />
                  全选
                </label>
                <div className={styles.manageActions}>
                  <button className={styles.textAction} disabled={!selectedIds.length} onClick={() => confirmBatchDelete(false)}>
                    删除（{selectedIds.length}）
                  </button>
                  <button className={styles.textAction} style={{ color: 'var(--err)' }} onClick={() => confirmBatchDelete(true)}>清空</button>
                </div>
              </div>
            )}

            <div className={styles.historyListWrap}>
              {history.isError && (
                <p className={styles.historyError} role="alert">
                  {history.error instanceof Error ? history.error.message : '会话历史加载失败'}
                </p>
              )}
              {filteredHistory.length > 0 ? (
                manageMode ? (
                  <ul className={styles.manageList}>
                    {filteredHistory.map((item) => {
                      const checked = selectedIds.includes(item.id)
                      return (
                        <li key={item.id}>
                          <label className={styles.manageItem}>
                            <input type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedIds((prev) =>
                                  e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id),
                                )
                              }
                            />
                            <span className={styles.manageItemTitle} title={item.title}>{item.title}</span>
                          </label>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <ul className={styles.manageList}>
                    {filteredHistory.map(item => (
                      <li key={item.id} className="flex min-w-0 items-center gap-1">
                        <button className={styles.historyItemBtn} disabled={!!pending}
                          aria-current={String(item.id) === currentId} onClick={() => selectConversation(item.id)}>
                          <span className={styles.manageItemTitle} title={item.title}>{item.title}</span>
                        </button>
                        <button className={iconStyles.button} aria-label={`重命名「${item.title}」`} title="重命名" onClick={() => openRenameModal(item)}>
                          <PromptIcon id="summary" />
                        </button>
                        <DeleteIconButton aria-label={`删除「${item.title}」`} title="删除对话" onClick={() => confirmDeleteSingle(item)} />
                      </li>
                    ))}
                  </ul>
                )
              ) : !history.isLoading && !history.isError ? (
                <p className={styles.historyEmpty}>{searchQuery.trim() ? '无匹配对话' : '暂无历史对话'}</p>
              ) : null}
            </div>
          </aside>

          <section className={styles.stage} aria-label="助手对话">
            <header className={styles.stageHeader}>
              <div className={styles.stageHeaderLeft}>
                <button
                  type="button"
                  className="bh-btn bh-btn-ghost shrink-0 gap-1.5"
                  onClick={toggleHistoryPane}
                  aria-label="切换会话历史栏"
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect width="18" height="18" x="3" y="3" rx="2" />
                    <path d="M9 3v18" />
                  </svg>
                  <span className={styles.sidebarToggleText}>历史对话</span>
                  {historyCount > 0 && <span className={styles.sidebarCount}>{historyCount}</span>}
                </button>
                <div className={styles.stageTitleGroup}>
                  <span className={styles.stageTitle}>{currentConversation?.title || `${name} · 新对话`}</span>
                  {currentConversation && (
                    <button className={iconStyles.button} title="重命名对话" aria-label="重命名对话" onClick={() => openRenameModal(currentConversation)}>
                      <PromptIcon id="summary" />
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                className={`bh-btn bh-btn-ghost ${styles.headerNewBtn}`}
                disabled={!!pending}
                onClick={() => void startConversation()}
              >
                <span aria-hidden="true">＋</span>
                <span>新对话</span>
              </button>
            </header>

            <div
              className={styles.feed}
              ref={messageListRef}
              onScroll={handleFeedScroll}
              role="log"
              aria-label="对话消息"
              tabIndex={0}
            >
              <div className={styles.feedInner}>
                {currentId != null && transcript.isError ? (
                  <div className={styles.stateBox}>
                    <p className={styles.stateError} role="alert">
                      {transcript.error instanceof Error ? transcript.error.message : '会话加载失败'}
                    </p>
                  </div>
                ) : currentId != null && transcript.isLoading && !USE_MOCK && !pendingUserText ? (
                  <div className={styles.stateBox}>
                    <p role="status">正在加载会话…</p>
                  </div>
                ) : hasMessages ? (
                  <div className={styles.messageList}>
                    {messages?.map((item, idx) => (
                      <div key={item.id} className={styles.messageRow} data-role={item.role}>
                        {item.role === 'user' ? (
                          editingMessageId === item.id ? (
                            <div className={styles.editUserBox}>
                              <textarea className="bh-input" style={{ height: 'auto' }} rows={4} aria-label="编辑消息" maxLength={2000}
                                value={editingMessageText} onChange={e => setEditingMessageText(e.target.value)} />
                              <div className={styles.editUserActions}>
                                <button className="bh-btn bh-btn-ghost" onClick={() => setEditingMessageId(null)}>取消</button>
                                <button className="bh-btn bh-btn-grape" disabled={!editingMessageText.trim() || !!pending}
                                  onClick={() => void send(editingMessageText, { replaceFromMessageId: item.id, restoreInputOnAbort: false })}>
                                  保存并重发
                                </button>
                              </div>
                            </div>
                          ) : <div className={styles.userBubble}>{item.content}</div>
                        ) : (
                          <div className={styles.bubbleContent}>
                            <MarkdownReply content={item.content} />
                            {item.noteEdit && (
                              <NoteEditCard noteEdit={item.noteEdit} disabled={!!pending}
                                onAction={action => void handleNoteEditAction(item.id, action)} />
                            )}
                            {item.noteId && <NoteLinkCard noteId={item.noteId} noteTitle={item.noteTitle} />}
                          </div>
                        )}
                        {editingMessageId !== item.id && (
                          <div className={styles.turnActions}>
                            <button className={styles.textAction} onClick={() => void copyContent(item.id, item.content)}>
                              {copiedId === item.id ? '已复制' : '复制'}
                            </button>
                            {item.role === 'user' ? (
                              <button className={styles.textAction} disabled={!!pending} onClick={() => {
                                setEditingMessageId(item.id)
                                setEditingMessageText(item.content)
                              }}>编辑并重发</button>
                            ) : (
                              <button className={styles.textAction} disabled={!!pending} onClick={() => handleRegenerate(idx)}>重新生成</button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                    {pendingUserText && (
                      <>
                        <div className={styles.messageRow} data-role="user"><div className={styles.userBubble}>{pendingUserText}</div></div>
                        {streamReply ? <MarkdownReply content={streamReply} /> : <div className={styles.statusPill} role="status">{streamStatus}</div>}
                      </>
                    )}
                  </div>
                ) : (
                  <div className={styles.welcome}>
                    <div className={styles.welcomeBadge} aria-hidden="true">
                      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M7.9 20.5 2 22l1.5-5.9a10 10 0 1 1 4.4 4.4Z" />
                        <path d="M8 12h.01M12 12h.01M16 12h.01" />
                      </svg>
                    </div>
                    <h2 className={styles.welcomeTitle}>你好，我是 {name}</h2>
                    <p className={styles.welcomeSub}>
                      我可以汇总你的今日做题与专注记录、检索与修改个人学习笔记，也能随时为你解答专业课知识点。
                    </p>
                    <div className={styles.promptGrid}>
                      {starterPrompts.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className={styles.promptCard}
                          disabled={!!pending || (currentId != null && !transcript.data && !USE_MOCK)}
                          onClick={() => handleStarterClick(item.prompt)}
                        >
                          <span className={styles.promptCardHead}>
                            <PromptIcon id={item.id} />
                            <span>{item.title}</span>
                          </span>
                          <p className={styles.promptCardDesc}>{item.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {showScrollBottom && hasMessages && (
                <div className={styles.scrollBottomWrap}>
                  <button type="button" className="bh-btn bh-btn-ghost pointer-events-auto" onClick={scrollToBottom}>
                    <span>回到底部</span>
                  </button>
                </div>
              )}
            </div>

            <div className={styles.composerWrap}>
              <div className={styles.composerBox}>
                {localDraftNotice && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]" role="status">
                    <span className="min-w-0 break-words">{localDraftNotice.text}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      {localDraftNotice.count > 0 && (
                        <button type="button" className={styles.textAction} onClick={() => setPlan({ scope: 'draft', action: 'list', ids: [], query: '' })}>查看草稿</button>
                      )}
                      <button type="button" className={styles.textAction} onClick={() => setLocalDraftNotice(null)}>关闭</button>
                    </div>
                  </div>
                )}
                {attached && <button className="bh-btn bh-btn-ghost max-w-full" disabled={!!pending} onClick={() => setAttached(undefined)}>
                  <span className="truncate">本轮将发送草稿《{attached.title || '无标题'}》给模型 · 移除 ×</span>
                </button>}
                <textarea ref={textareaRef} className={styles.composerInput} rows={1}
                  aria-label="消息" aria-describedby="assistant-status" maxLength={2000}
                  placeholder={`向 ${name} 提问，或试试“查看草稿”“给笔记加图片”…`}
                  value={message} disabled={composerDisabled} onChange={e => setMessage(e.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !pending) {
                      event.preventDefault()
                      void send()
                    }
                  }} />
                <div className={styles.composerFooter}>
                  <p id="assistant-status" className={styles.composerStatus} role={error ? 'alert' : 'status'}>
                    {error ||
                      (isStreaming
                        ? '助手正在生成，点击右侧停止按钮可随时取消…'
                        : USE_MOCK
                          ? '当前为本地演示模式，支持流式输出与会话管理体验'
                          : <span className={styles.shortcutHint}>Enter 发送 · Shift+Enter 换行</span>)}
                  </p>
                  {!USE_MOCK && !pending && !attached && <button className={styles.textAction} onClick={() => setPlan({ scope: 'draft', action: 'list', ids: [], query: '' })}>草稿</button>}
                  {message.length > 0 && <span className={styles.charCount}>{message.length}/2000</span>}
                  <button type="button" className="bh-btn bh-btn-grape shrink-0"
                    disabled={!isStreaming && (composerDisabled || !message.trim())}
                    onClick={() => isStreaming ? cancelStreaming() : void send()}>
                    {isStreaming ? '停止' : '发送'}
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      {plan && owner != null && <NotePlanDialog plan={plan} owner={owner} attach={draft => { setAttached(draft); setPlan(undefined); textareaRef.current?.focus() }} close={() => setPlan(undefined)} />}
      {schedulePlan && owner != null && <SchedulePlanDialog plan={schedulePlan} owner={owner} close={() => setSchedulePlan(undefined)} />}
      {mindMapPlan && owner != null && <MindMapPlanDialog plan={mindMapPlan} owner={owner} close={() => setMindMapPlan(undefined)} />}
      {utilityPlan && owner != null && <UtilityPlanDialog plan={utilityPlan} owner={owner} close={() => setUtilityPlan(undefined)} />}
      <Modal
        open={pendingDraftScope !== null}
        wide
        title={pendingDraftScope?.mode === 'disambiguate' ? '请选择要提问的草稿' : '确认发送给模型的草稿范围'}
        onClose={() => setPendingDraftScope(null)}
        footer={pendingDraftScope && (() => {
          const chosen = pendingDraftScope.candidates.filter((item) => pendingDraftScope.selectedIds.includes(item.id))
          return (
            <>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPendingDraftScope(null)}>取消</button>
              <button
                type="button"
                className="bh-btn bh-btn-grape"
                disabled={!chosen.length}
                onClick={() => {
                  const currentList = readDrafts()
                  const valid = chosen.filter((item) =>
                    currentList.some((cur) => cur.id === item.id && cur.savedAt === item.savedAt),
                  )
                  const scope = pendingDraftScope
                  setPendingDraftScope(null)
                  if (valid.length !== chosen.length || !valid.length) {
                    setError('草稿已变化，请重新选择')
                    return
                  }
                  const payload = serializeDraftSelection(valid, currentList.length)
                  if (scope.fromComposer) setMessage('')
                  void send(scope.text, {
                    ...scope.options,
                    restoreInputOnAbort: scope.fromComposer,
                    draftPayload: payload,
                    attachedDraft: valid.length === 1 ? valid[0] : undefined,
                  })
                }}
              >
                确认并发送（{chosen.length} 篇）
              </button>
            </>
          )
        })()}
      >
        {pendingDraftScope && (() => {
          const chosen = pendingDraftScope.candidates.filter((item) => pendingDraftScope.selectedIds.includes(item.id))
          const totalChars = chosen.reduce((sum, item) => sum + item.body.length, 0)
          return (
            <>
              <p className="bh-hint">
                {pendingDraftScope.mode === 'disambiguate'
                  ? '找到多篇可能匹配的草稿，仅会把你勾选的草稿内容发送给模型。'
                  : '本次分析涉及多篇草稿，请确认要发送给模型的范围。'}
                {` 已选 ${chosen.length}/${pendingDraftScope.candidates.length} 篇，约 ${totalChars} 字。`}
              </p>
              {pendingDraftScope.candidates.map((item) => {
                const checked = pendingDraftScope.selectedIds.includes(item.id)
                const title = item.title.trim() || '无标题'
                return (
                  <label key={item.id} className={`${styles.editCard} flex items-center gap-2 text-[13px]`} style={{ marginTop: 10 }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => {
                        const next = event.target.checked
                          ? [...pendingDraftScope.selectedIds, item.id]
                          : pendingDraftScope.selectedIds.filter((id) => id !== item.id)
                        setPendingDraftScope({ ...pendingDraftScope, selectedIds: next })
                      }}
                    />
                    <span className="min-w-0 flex-1 break-words font-bold">{title}</span>
                    <span className="shrink-0 bh-hint">{item.date} · 约 {item.body.length} 字</span>
                  </label>
                )
              })}
            </>
          )
        })()}
      </Modal>
      <Modal
        title="重命名对话"
        open={renameTarget != null}
        onClose={() => { if (!renaming) setRenameTarget(null) }}
        footer={<>
          <button className="bh-btn bh-btn-ghost" disabled={renaming} onClick={() => setRenameTarget(null)}>取消</button>
          <button className="bh-btn bh-btn-grape" disabled={renaming} onClick={() => void submitRename()}>保存</button>
        </>}
      >
        <div className="bh-field">
          <label htmlFor="conversation-title">对话名称（{renameDraft.length}/60）</label>
          <input id="conversation-title" className="bh-input" value={renameDraft} autoFocus maxLength={60}
            onChange={e => setRenameDraft(e.target.value)} placeholder="请输入新的对话名称"
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !renaming) void submitRename()
            }} />
        </div>
      </Modal>
      <Modal open={!!deletion} title={deletion?.title} onClose={() => { if (!deleting) setDeletion(null) }}
        footer={<>
          <button className="bh-btn bh-btn-ghost" disabled={deleting} onClick={() => setDeletion(null)}>取消</button>
          <button className="bh-btn bh-btn-ghost" style={{ color: 'var(--err)' }} disabled={deleting} onClick={async () => {
            if (!deletion) return
            setDeleting(true)
            await deletion.onOk()
            setDeleting(false)
            setDeletion(null)
          }}>{deleting ? '删除中…' : '确认删除'}</button>
        </>}>
        <p className="bh-modal-text break-words">{deletion?.content}</p>
      </Modal>
    </main>
  )
}
