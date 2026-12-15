import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  LineChartOutlined,
  MessageOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import { Bubble, Conversations, Prompts, Sender, Welcome, XProvider } from '@ant-design/x'
import { App as AntdApp, Button, Checkbox, ConfigProvider, Input, Modal, Spin, Tooltip, theme as antdTheme } from 'antd'
import zhCN from 'antd/locale/zh_CN'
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
import { MarkdownReply, NoteEditCard, NoteLinkCard } from './NoteCards'
import styles from './AssistantPage.module.css'

const starterPrompts = [
  {
    key: 'summary',
    icon: <EditOutlined style={{ color: '#7c3aed' }} />,
    label: '总结今日学习',
    description: '汇总今天的做题与专注，生成一篇浅蓝色笔记',
    prompt: '总结我今天的学习，写成一篇浅蓝色笔记',
  },
  {
    key: 'stats',
    icon: <LineChartOutlined style={{ color: '#7c3aed' }} />,
    label: '查看今日进度',
    description: '统计今天完成的题目数量与专注时长',
    prompt: '帮我统计今天做了多少题、专注了多久',
  },
  {
    key: 'search',
    icon: <SearchOutlined style={{ color: '#7c3aed' }} />,
    label: '检索个人笔记',
    description: '按标题、关键词或日期找回之前写过的笔记',
    prompt: '帮我找一下我之前写过的学习笔记',
  },
  {
    key: 'qa',
    icon: <QuestionCircleOutlined style={{ color: '#7c3aed' }} />,
    label: '知识点答疑',
    description: '梳理数据结构中栈和队列的核心区别与应用场景',
    prompt: '帮我梳理一下数据结构中栈和队列的核心区别',
  },
]

export function AssistantPage() {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
  )
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'))
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: '#7c3aed',
          borderRadius: 12,
          fontSize: 13,
        },
      }}
    >
      <AntdApp>
        <XProvider>
          <AssistantWorkspace />
        </XProvider>
      </AntdApp>
    </ConfigProvider>
  )
}

function AssistantWorkspace() {
  const { modal } = AntdApp.useApp()
  const contentRef = useReveal()
  const name = useAssistantName()
  const owner = useAuth((state) => state.user?.id)
  const queryClient = useQueryClient()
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
    options?: { replaceFromMessageId?: number; restoreInputOnAbort?: boolean },
  ) {
    const raw = (overrideText ?? message).trim()
    if (pending || !raw) return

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
        { message: raw, replaceFromMessageId: options?.replaceFromMessageId },
        {
          onStatus(text) {
            setStreamStatus(text)
          },
          onDelta(chunk) {
            setStreamReply((prev) => prev + chunk)
          },
          onDone(turn) {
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
    modal.confirm({
      title: '删除对话',
      content: `确定删除「${conv.title}」吗？删除后不可恢复。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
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
    modal.confirm({
      title: all ? '清空全部对话' : `删除选中的 ${count} 条对话`,
      content: all ? '确定清空所有历史对话吗？此操作不可恢复。' : `确定删除选中的 ${count} 条对话吗？此操作不可恢复。`,
      okText: '确认删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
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
    if (window.innerWidth < 768) {
      setDrawerOpen((open) => !open)
    } else {
      setSidebarOpen((open) => !open)
    }
  }

  const visibleMessages = useMemo(() => {
    if (!messages) return []
    return messages
  }, [messages])

  const bubbleItems = useMemo(() => {
    const items: Array<{
      key: string
      role: 'user' | 'assistant'
      placement: 'start' | 'end'
      avatar?: React.ReactElement
      content: React.ReactNode
      footer?: React.ReactNode
    }> = visibleMessages.map((item, idx) => {
      if (item.role === 'user') {
        const isEditing = editingMessageId === item.id
        return {
          key: String(item.id),
          role: 'user',
          placement: 'end',
          content: isEditing ? (
            <div className={styles.editUserBox}>
              <Input.TextArea
                value={editingMessageText}
                onChange={(e) => setEditingMessageText(e.target.value)}
                autoSize={{ minRows: 2, maxRows: 6 }}
                maxLength={2000}
              />
              <div className={styles.editUserActions}>
                <Button size="small" onClick={() => setEditingMessageId(null)}>
                  取消
                </Button>
                <Button
                  size="small"
                  type="primary"
                  disabled={!editingMessageText.trim() || !!pending}
                  onClick={() => {
                    const nextText = editingMessageText.trim()
                    if (!nextText) return
                    void send(nextText, { replaceFromMessageId: item.id, restoreInputOnAbort: false })
                  }}
                >
                  保存并重发
                </Button>
              </div>
            </div>
          ) : (
            <div className={styles.userText}>{item.content}</div>
          ),
          footer: !isEditing && (
            <div className={styles.turnActions}>
              <Tooltip title="编辑并重发">
                <Button
                  type="text"
                  size="small"
                  icon={<EditOutlined />}
                  disabled={!!pending}
                  onClick={() => {
                    setEditingMessageId(item.id)
                    setEditingMessageText(item.content)
                  }}
                />
              </Tooltip>
              <Tooltip title={copiedId === item.id ? '已复制' : '复制'}>
                <Button
                  type="text"
                  size="small"
                  icon={copiedId === item.id ? <CheckOutlined /> : <CopyOutlined />}
                  onClick={() => void copyContent(item.id, item.content)}
                />
              </Tooltip>
            </div>
          ),
        }
      }

      return {
        key: String(item.id),
        role: 'assistant',
        placement: 'start',
        avatar: (
          <div className={styles.avatar} aria-hidden="true">
            <MessageOutlined />
          </div>
        ),
        content: (
          <div className={styles.bubbleContent}>
            <MarkdownReply content={item.content} />
            {item.noteEdit && (
              <NoteEditCard
                noteEdit={item.noteEdit}
                disabled={!!pending}
                onAction={(action) => void handleNoteEditAction(item.id, action)}
              />
            )}
            {item.noteId && <NoteLinkCard noteId={item.noteId} noteTitle={item.noteTitle} />}
          </div>
        ),
        footer: (
          <div className={styles.turnActions}>
            <Tooltip title={copiedId === item.id ? '已复制' : '复制'}>
              <Button
                type="text"
                size="small"
                icon={copiedId === item.id ? <CheckOutlined /> : <CopyOutlined />}
                onClick={() => void copyContent(item.id, item.content)}
              >
                {copiedId === item.id ? '已复制' : '复制'}
              </Button>
            </Tooltip>
            <Tooltip title="重新生成">
              <Button
                type="text"
                size="small"
                icon={<ReloadOutlined />}
                disabled={!!pending}
                onClick={() => handleRegenerate(idx)}
              >
                重新生成
              </Button>
            </Tooltip>
          </div>
        ),
      }
    })

    if (pendingUserText) {
      items.push({
        key: 'pending-user',
        role: 'user',
        placement: 'end',
        content: <div className={styles.userText}>{pendingUserText}</div>,
      })
      items.push({
        key: 'pending-assistant',
        role: 'assistant',
        placement: 'start',
        avatar: (
          <div className={styles.avatar} aria-hidden="true">
            <MessageOutlined />
          </div>
        ),
        content: (
          <div className={styles.bubbleContent}>
            {streamStatus && !streamReply && (
              <div className={styles.statusPill} role="status">
                <Spin size="small" />
                <span>{streamStatus}</span>
              </div>
            )}
            {streamReply && <MarkdownReply content={streamReply} />}
          </div>
        ),
      })
    }

    return items
  }, [
    visibleMessages,
    editingMessageId,
    editingMessageText,
    pending,
    copiedId,
    pendingUserText,
    streamStatus,
    streamReply,
  ])

  const composerDisabled = !!pending && !isStreaming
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
            className="flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold text-white v41-btn-grape"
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
                    <PlusOutlined />
                    <span>{pending === 'new' ? '正在新建…' : '新建对话'}</span>
                  </button>
                  <div className={styles.sidebarSearchWrap}>
                    <Input
                      allowClear
                      size="small"
                      prefix={<SearchOutlined />}
                      placeholder="搜索历史对话"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                </div>

                <div className={styles.sidebarSection}>
                  <span>近期对话 {historyCount > 0 ? `(${historyCount})` : ''}</span>
                  {historyCount > 0 && (
                    <Button
                      type="link"
                      size="small"
                      onClick={() => {
                        setManageMode((v) => !v)
                        setSelectedIds([])
                      }}
                    >
                      {manageMode ? '完成' : '管理'}
                    </Button>
                  )}
                </div>

                {manageMode && historyCount > 0 && (
                  <div className={styles.manageBar}>
                    <Checkbox
                      checked={allFilteredSelected}
                      indeterminate={selectedIds.length > 0 && !allFilteredSelected}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? filteredHistory.map((item) => item.id) : [])
                      }
                    >
                      全选
                    </Checkbox>
                    <div className={styles.manageActions}>
                      <Button
                        size="small"
                        type="primary"
                        danger
                        disabled={selectedIds.length === 0}
                        onClick={() => confirmBatchDelete(false)}
                      >
                        删除({selectedIds.length})
                      </Button>
                      <Button size="small" danger type="text" onClick={() => confirmBatchDelete(true)}>
                        清空
                      </Button>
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
                                <Checkbox
                                  checked={checked}
                                  onChange={(e) =>
                                    setSelectedIds((prev) =>
                                      e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id),
                                    )
                                  }
                                />
                                <span className={styles.manageItemTitle}>{item.title}</span>
                              </label>
                            </li>
                          )
                        })}
                      </ul>
                    ) : (
                      <Conversations
                        activeKey={currentId ?? undefined}
                        items={filteredHistory.map((item) => ({
                          key: String(item.id),
                          label: item.title,
                          icon: <MessageOutlined />,
                        }))}
                        onActiveChange={(key) => {
                          if (!pending) selectConversation(Number(key))
                        }}
                        menu={(conv) => ({
                          items: [
                            { key: 'rename', label: '重命名', icon: <EditOutlined /> },
                            { key: 'delete', label: '删除对话', icon: <DeleteOutlined />, danger: true },
                          ],
                          onClick: (menuInfo) => {
                            menuInfo.domEvent.stopPropagation()
                            const target = history.data?.find((c) => String(c.id) === conv.key)
                            if (!target) return
                            if (menuInfo.key === 'rename') openRenameModal(target)
                            if (menuInfo.key === 'delete') confirmDeleteSingle(target)
                          },
                        })}
                      />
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
                      className={styles.sidebarToggle}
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
                        <Tooltip title="重命名对话">
                          <Button
                            type="text"
                            size="small"
                            icon={<EditOutlined />}
                            onClick={() => openRenameModal(currentConversation)}
                          />
                        </Tooltip>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`bh-btn bh-btn-ghost ${styles.headerNewBtn}`}
                    disabled={!!pending}
                    onClick={() => void startConversation()}
                  >
                    <PlusOutlined />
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
                      <Bubble.List
                        items={bubbleItems}
                        roles={{
                          user: { placement: 'end' },
                          assistant: { placement: 'start' },
                        }}
                      />
                    ) : (
                      <div className={styles.welcomeWrap}>
                        <Welcome
                          icon={
                            <div className={styles.welcomeBadge}>
                              <MessageOutlined style={{ fontSize: 22 }} />
                            </div>
                          }
                          title={`你好，我是 ${name}`}
                          description="我可以汇总你的今日做题与专注记录、检索与修改个人学习笔记，也能随时为你解答专业课知识点。"
                        />
                        <Prompts
                          title="快速开始"
                          wrap
                          items={starterPrompts.map((item) => ({
                            key: item.key,
                            icon: item.icon,
                            label: item.label,
                            description: item.description,
                          }))}
                          styles={{
                            item: {
                              flex: '1 1 calc(50% - 8px)',
                              minWidth: 220,
                            },
                          }}
                          onItemClick={(info) => {
                            const matched = starterPrompts.find((p) => p.key === info.data.key)
                            if (matched) handleStarterClick(matched.prompt)
                          }}
                        />
                      </div>
                    )}
                  </div>

                  {showScrollBottom && hasMessages && (
                    <div className={styles.scrollBottomWrap}>
                      <button type="button" className={styles.scrollBottomBtn} onClick={scrollToBottom}>
                        <span>回到底部</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className={styles.composerWrap}>
                  <div className={styles.composerInner}>
                    <Sender
                      value={message}
                      onChange={setMessage}
                      onSubmit={() => void send()}
                      onCancel={cancelStreaming}
                      loading={isStreaming}
                      disabled={composerDisabled || (currentId != null && !transcript.data && !USE_MOCK)}
                      placeholder={`向 ${name} 提问或输入指令…`}
                      autoSize={{ minRows: 1, maxRows: 5 }}
                    />
                    <div className={styles.composerFooter}>
                      <p id="assistant-status" className={styles.composerStatus} role={error ? 'alert' : 'status'}>
                        {error ||
                          (isStreaming
                            ? '助手正在生成，点击右侧停止按钮可随时取消…'
                            : USE_MOCK
                              ? '当前为本地演示模式，支持流式输出与会话管理体验'
                              : <span className={styles.shortcutHint}>Enter 发送 · Shift+Enter 换行</span>)}
                      </p>
                      {message.length > 0 && <span className={styles.charCount}>{message.length}/2000</span>}
                    </div>
                  </div>
                </div>
              </section>
            </div>
      </div>

      <Modal
        title="重命名对话"
        open={renameTarget != null}
        onOk={() => void submitRename()}
        onCancel={() => setRenameTarget(null)}
        confirmLoading={renaming}
        okText="保存"
        cancelText="取消"
      >
        <Input
          value={renameDraft}
          onChange={(e) => setRenameDraft(e.target.value)}
          maxLength={60}
          showCount
          placeholder="请输入新的对话名称"
          onPressEnter={() => void submitRename()}
          autoFocus
        />
      </Modal>
    </main>
  )
}
