import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { request, USE_MOCK } from '../../api/http'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { useAssistantName } from '../../stores/assistant'
import { useAuth } from '../../stores/auth'
import { renderDiary } from '../diary/diaryMarkdown'
import diaryStyles from '../diary/DiaryPage.module.css'
import styles from './AssistantPage.module.css'

interface Conversation {
  id: number
  title: string
}

interface ChatMessage {
  id: number
  role: 'user' | 'assistant'
  content: string
  noteId?: number
  noteTitle?: string
  noteEdit?: NoteEdit
}

interface NoteEdit {
  status: 'pending' | 'applied' | 'cancelled'
  changes: (
    | { field: 'tags'; before: string[]; after: string[] }
    | { field: 'title' | 'body' | 'mood' | 'paper'; before: string; after: string }
  )[]
}

interface Transcript {
  conversation: Conversation
  messages: ChatMessage[]
}

const conversationsPath = '/api/assistant/conversations'
const noteFields = { title: '标题', body: '正文', tags: '标签', mood: '心情', paper: '纸色' }
const paperNames: Record<string, string> = { cream: '米白', blue: '浅蓝', rose: '浅粉', mint: '浅绿' }
const editStatusLabels: Record<NoteEdit['status'], string> = {
  pending: '待确认',
  applied: '已应用',
  cancelled: '已取消',
}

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

function noteValue(field: keyof typeof noteFields, value: string) {
  if (!value) return '（空）'
  return field === 'paper' ? paperNames[value] ?? value : value
}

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

function MarkdownReply({ content }: { content: string }) {
  const html = useMemo(() => renderDiary(content), [content])
  return <div className={`${diaryStyles.md} ${styles.markdown}`} dangerouslySetInnerHTML={{ __html: html }} />
}

export function AssistantPage() {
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
    queryFn: () => request<Conversation[]>('GET', conversationsPath),
    enabled: !USE_MOCK && owner != null,
    retry: false,
  })
  const transcript = useQuery({
    queryKey: transcriptKey,
    queryFn: () => request<Transcript>('GET', `${conversationsPath}/${encodeURIComponent(String(currentId))}`),
    enabled: !USE_MOCK && owner != null && currentId != null,
    retry: false,
  })

  const [message, setMessage] = useState('')
  const [pending, setPending] = useState<'new' | 'send' | 'edit'>()
  const [pendingMessage, setPendingMessage] = useState('')
  const [error, setError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const [copiedId, setCopiedId] = useState<number | null>(null)

  const messages = transcript.data?.messages
  const messageList = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const copyTimerRef = useRef<number>()

  const currentConversation = useMemo(
    () => transcript.data?.conversation ?? history.data?.find((item) => String(item.id) === currentId),
    [transcript.data?.conversation, history.data, currentId],
  )

  const hasMessages = !!(messages?.length || pendingMessage)

  useEffect(() => {
    const list = messageList.current
    if (!list) return
    list.scrollTop = hasMessages ? list.scrollHeight : 0
    setShowScrollBottom(false)
  }, [currentId, hasMessages, messages?.at(-1)?.id, pendingMessage])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [message])

  useEffect(() => {
    if (!drawerOpen) return
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen])

  useEffect(() => () => {
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
  }, [])

  function selectConversation(id: number) {
    setParams({ conversation: String(id) })
    setMessage('')
    setError('')
    setDrawerOpen(false)
  }

  async function createConversation() {
    const conversation = await request<Conversation>('POST', conversationsPath)
    queryClient.setQueryData<Transcript>([...historyKey, String(conversation.id)], { conversation, messages: [] })
    void queryClient.invalidateQueries({ queryKey: historyKey, exact: true })
    return conversation
  }

  async function startConversation() {
    setPending('new')
    setError('')
    try {
      selectConversation((await createConversation()).id)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '新建会话失败，请重试')
    } finally {
      setPending(undefined)
    }
  }

  async function send(overrideText?: string) {
    const raw = overrideText ?? message
    if (pending || !raw.trim()) return
    setPending('send')
    setPendingMessage(raw)
    if (overrideText === undefined) setMessage('')
    setError('')
    try {
      let id = currentId
      if (id == null) {
        id = String((await createConversation()).id)
        setParams({ conversation: id }, { replace: true })
      }
      const key = [...historyKey, id]
      const turn = await request<Transcript>('POST', `${conversationsPath}/${encodeURIComponent(id)}/messages`, { message: raw })
      queryClient.setQueryData<Transcript>(key, (previous) => {
        if (!previous) return turn
        return {
          conversation: turn.conversation,
          messages: [...previous.messages.filter((item) => item.id < turn.messages[0].id), ...turn.messages],
        }
      })
      void queryClient.invalidateQueries({ queryKey: historyKey })
    } catch (failure) {
      if (overrideText === undefined) setMessage(raw)
      setError(failure instanceof Error ? failure.message : '发送失败，请重试')
    } finally {
      setPending(undefined)
      setPendingMessage('')
    }
  }

  async function updateNoteEdit(id: number, action: 'confirm' | 'cancel') {
    if (pending || currentId == null) return
    setError('')
    setPending('edit')
    try {
      const updated = await request<ChatMessage>('POST', `${conversationsPath}/${encodeURIComponent(currentId)}/messages/${id}/note-edit`, { action })
      queryClient.setQueryData<Transcript>(transcriptKey, (previous) => previous && ({
        ...previous,
        messages: previous.messages.map((item) => item.id === updated.id ? updated : item),
      }))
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
    if (USE_MOCK) {
      setMessage(prompt)
      textareaRef.current?.focus()
      return
    }
    if (!pending && (currentId == null || transcript.data)) {
      void send(prompt)
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void send()
    }
  }

  function handleFeedScroll() {
    const el = messageList.current
    if (!el) return
    setShowScrollBottom(el.scrollHeight - el.scrollTop - el.clientHeight > 120)
  }

  function scrollToBottom() {
    const el = messageList.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }

  function toggleHistoryPane() {
    if (window.innerWidth < 768) {
      setDrawerOpen((open) => !open)
    } else {
      setSidebarOpen((open) => !open)
    }
  }

  const composerDisabled = USE_MOCK || !!pending || (currentId != null && !transcript.data)
  const historyCount = history.data?.length ?? 0

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div ref={contentRef} className="app-page-content">
        <div className={`v3-page-head ${styles.heading}`}>
          <h1 className="v41-page-title flex items-center gap-2.5">
            <PageTitleIcon route="/assistant" />
            <span>{name}</span>
          </h1>
          <Link to="/settings#assistant-name" className="flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold text-white v41-btn-grape">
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
                disabled={USE_MOCK || !!pending}
                onClick={() => void startConversation()}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
                <span>{pending === 'new' ? '正在新建…' : '新建对话'}</span>
              </button>
            </div>

            <div className={styles.sidebarSection}>
              <span>近期对话</span>
              {historyCount > 0 && <span>{historyCount}</span>}
            </div>

            <div className={styles.historyListWrap}>
              {history.isError && (
                <p className={styles.historyError} role="alert">
                  {history.error instanceof Error ? history.error.message : '会话历史加载失败'}
                </p>
              )}
              {history.data?.length ? (
                <ul className={styles.historyList}>
                  {history.data.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={styles.historyItemBtn}
                        aria-current={String(item.id) === currentId ? 'true' : undefined}
                        disabled={!!pending}
                        onClick={() => selectConversation(item.id)}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                        </svg>
                        <span className={styles.historyItemTitle}>{item.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : !history.isLoading && !history.isError ? (
                <p className={styles.historyEmpty}>暂无历史对话</p>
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
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect width="18" height="18" x="3" y="3" rx="2" />
                    <path d="M9 3v18" />
                  </svg>
                  <span>历史对话</span>
                  {historyCount > 0 && <span className={styles.sidebarCount}>{historyCount}</span>}
                </button>
                <span className={styles.stageTitle}>
                  {currentConversation?.title || `${name} · 新对话`}
                </span>
              </div>

              <button
                type="button"
                className={`bh-btn bh-btn-ghost ${styles.headerNewBtn}`}
                disabled={USE_MOCK || !!pending}
                onClick={() => void startConversation()}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
                <span>新对话</span>
              </button>
            </header>

            <div
              className={styles.feed}
              ref={messageList}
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
                ) : currentId != null && transcript.isLoading && !USE_MOCK && !pendingMessage ? (
                  <div className={styles.stateBox}>
                    <p role="status">正在加载会话…</p>
                  </div>
                ) : hasMessages ? (
                  <div className={styles.messageList}>
                    {messages?.map((item) => (
                      <article key={item.id} className={styles.messageRow} data-role={item.role}>
                        {item.role === 'user' ? (
                          <div className={styles.userBubbleWrap}>
                            <div className={styles.userBubble}>{item.content}</div>
                            <button
                              type="button"
                              className={`${styles.copyBtn} ${styles.userCopyBtn}`}
                              data-copied={copiedId === item.id ? 'true' : undefined}
                              onClick={() => void copyContent(item.id, item.content)}
                            >
                              {copiedId === item.id ? '已复制' : '复制'}
                            </button>
                          </div>
                        ) : (
                          <div className={styles.assistantTurn}>
                            <div className={styles.avatar} aria-hidden="true">
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M7.9 20.5 2 22l1.5-5.9a10 10 0 1 1 4.4 4.4Z" />
                                <path d="M8 12h.01M12 12h.01M16 12h.01" />
                              </svg>
                            </div>
                            <div className={styles.assistantBody}>
                              <div className={styles.assistantMeta}>
                                <span>{name}</span>
                              </div>
                              <MarkdownReply content={item.content} />

                              {item.noteEdit && (
                                <div className={styles.editCard} aria-label="笔记修改预览">
                                  <div className={styles.editHeader}>
                                    <span className={styles.editTitle}>笔记修改预览</span>
                                    <span className={styles.statusBadge} data-status={item.noteEdit.status}>
                                      {editStatusLabels[item.noteEdit.status]}
                                    </span>
                                  </div>
                                  <ul className={styles.editChanges} aria-label="笔记修改内容">
                                    {item.noteEdit.changes.map((change) => {
                                      const { field } = change
                                      if (field === 'body') {
                                        return (
                                          <li key={field}>
                                            <details className={styles.editBodyDetails}>
                                              <summary>查看正文修改对比</summary>
                                              <div className={styles.editBodyCompare}>
                                                <div className={styles.editBodyPane}>
                                                  <span className={styles.editBodyLabel}>修改前</span>
                                                  {noteValue(field, change.before)}
                                                </div>
                                                <div className={styles.editBodyPane}>
                                                  <span className={styles.editBodyLabel}>修改后</span>
                                                  {noteValue(field, change.after)}
                                                </div>
                                              </div>
                                            </details>
                                          </li>
                                        )
                                      }
                                      const before = field === 'tags' ? change.before.join('、') : change.before
                                      const after = field === 'tags' ? change.after.join('、') : change.after
                                      return (
                                        <li key={field}>
                                          <strong>{noteFields[field]}：</strong>
                                          {noteValue(field, before)} → {noteValue(field, after)}
                                        </li>
                                      )
                                    })}
                                  </ul>
                                  {item.noteEdit.status === 'pending' && (
                                    <div className={styles.editActions}>
                                      <button
                                        type="button"
                                        className="bh-btn bh-btn-ghost"
                                        disabled={!!pending}
                                        onClick={() => void updateNoteEdit(item.id, 'cancel')}
                                      >
                                        取消
                                      </button>
                                      <button
                                        type="button"
                                        className="bh-btn bh-btn-grape"
                                        disabled={!!pending}
                                        onClick={() => void updateNoteEdit(item.id, 'confirm')}
                                      >
                                        确认修改
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                              {item.noteId && (
                                <div>
                                  <Link to={`/notes/${item.noteId}`} className={styles.noteCard}>
                                    <span className={styles.noteCardIcon} aria-hidden="true">
                                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                                        <polyline points="14 2 14 8 20 8" />
                                      </svg>
                                    </span>
                                    <span className={styles.noteCardText}>
                                      <span className={styles.noteCardLabel}>关联学习笔记</span>
                                      <span className={styles.noteCardTitle}>{item.noteTitle || '查看笔记'}</span>
                                    </span>
                                    <svg className={styles.noteCardArrow} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                      <path d="M5 12h14" />
                                      <path d="m12 5 7 7-7 7" />
                                    </svg>
                                  </Link>
                                </div>
                              )}

                              <div className={styles.turnActions}>
                                <button
                                  type="button"
                                  className={styles.copyBtn}
                                  data-copied={copiedId === item.id ? 'true' : undefined}
                                  onClick={() => void copyContent(item.id, item.content)}
                                >
                                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                                    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                                  </svg>
                                  <span>{copiedId === item.id ? '已复制' : '复制'}</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </article>
                    ))}

                    {pendingMessage && (
                      <>
                        <article className={styles.messageRow} data-role="user">
                          <div className={styles.userBubbleWrap}>
                            <div className={styles.userBubble}>{pendingMessage}</div>
                          </div>
                        </article>
                        <article className={styles.messageRow} data-role="assistant">
                          <div className={styles.assistantTurn}>
                            <div className={styles.avatar} aria-hidden="true">
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M7.9 20.5 2 22l1.5-5.9a10 10 0 1 1 4.4 4.4Z" />
                                <path d="M8 12h.01M12 12h.01M16 12h.01" />
                              </svg>
                            </div>
                            <div className={styles.assistantBody}>
                              <div className={styles.assistantMeta}>
                                <span>{name}</span>
                              </div>
                              <div className={styles.thinking} role="status">
                                <span className={styles.dots} aria-hidden="true">
                                  <i />
                                  <i />
                                  <i />
                                </span>
                                <span>正在思考…</span>
                              </div>
                            </div>
                          </div>
                        </article>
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
                  <button type="button" className={styles.scrollBottomBtn} onClick={scrollToBottom}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 5v14" />
                      <path d="m19 12-7 7-7-7" />
                    </svg>
                    <span>回到底部</span>
                  </button>
                </div>
              )}
            </div>

            <form
              className={styles.composerWrap}
              onSubmit={(event) => {
                event.preventDefault()
                void send()
              }}
            >
              <div className={styles.composerBox}>
                <label htmlFor="assistant-message" className={styles.srOnly}>
                  消息
                </label>
                <textarea
                  ref={textareaRef}
                  id="assistant-message"
                  className={styles.composerInput}
                  rows={1}
                  placeholder={`向 ${name} 提问或输入指令…`}
                  aria-describedby="assistant-status"
                  disabled={composerDisabled}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  maxLength={2000}
                />
                <div className={styles.composerFooter}>
                  <p id="assistant-status" className={styles.composerStatus} role={error ? 'alert' : 'status'}>
                    {error || (pending === 'send'
                      ? '助手正在处理…'
                      : USE_MOCK
                        ? '请连接真实后端'
                        : <span className={styles.shortcutHint}>Enter 发送 · Shift+Enter 换行</span>)}
                  </p>
                  <div className={styles.composerRight}>
                    {message.length > 0 && <span className={styles.charCount}>{message.length}/2000</span>}
                    <button
                      type="submit"
                      className={`bh-btn bh-btn-grape ${styles.sendBtn}`}
                      disabled={composerDisabled || !message.trim()}
                    >
                      <span>发送</span>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M5 12h14" />
                        <path d="m12 5 7 7-7 7" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </section>
        </div>
      </div>
    </main>
  )
}
