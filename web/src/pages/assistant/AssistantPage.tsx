import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { request, USE_MOCK } from '../../api/http'
import { useReveal } from '../../lib/useReveal'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Link, useSearchParams } from 'react-router-dom'
import { useAssistantName } from '../../stores/assistant'
import { useAuth } from '../../stores/auth'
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

function noteValue(field: keyof typeof noteFields, value: string) {
  if (!value) return '（空）'
  return field === 'paper' ? paperNames[value] ?? value : value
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
  const [error, setError] = useState('')
  const messages = transcript.data?.messages
  const messageList = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const list = messageList.current
    if (list) list.scrollTop = list.scrollHeight
  }, [currentId, messages?.at(-1)?.id])

  function selectConversation(id: number) {
    setParams({ conversation: String(id) })
    setMessage('')
    setError('')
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

  async function send() {
    if (pending || !message.trim()) return
    setPending('send')
    setError('')
    try {
      let id = currentId
      if (id == null) {
        id = String((await createConversation()).id)
        setParams({ conversation: id }, { replace: true })
      }
      const key = [...historyKey, id]
      const turn = await request<Transcript>('POST', `${conversationsPath}/${encodeURIComponent(id)}/messages`, { message })
      setMessage('')
      queryClient.setQueryData<Transcript>(key, (previous) => previous && ({
        conversation: turn.conversation,
        messages: [...previous.messages.filter((item) => item.id < turn.messages[0].id), ...turn.messages],
      }))
      void queryClient.invalidateQueries({ queryKey: historyKey })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '发送失败，请重试')
    } finally {
      setPending(undefined)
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

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div ref={contentRef} className="app-page-content">
        <div className={`v3-page-head ${styles.heading}`}>
          <h1 className="flex items-center gap-2">
            <PageTitleIcon route="/assistant" />
            <span>{name}</span>
          </h1>
          <Link to="/settings#assistant-name" className="flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold text-white v41-btn-grape">自定义名称</Link>
        </div>
        <div className={styles.layout}>
          <aside className={styles.history} aria-label="会话历史">
            <button type="button" className="bh-btn bh-btn-grape" disabled={USE_MOCK || !!pending} onClick={() => void startConversation()}>
              {pending === 'new' ? '正在新建…' : '新建会话'}
            </button>
            {history.isError && <p role="alert">{history.error instanceof Error ? history.error.message : '会话历史加载失败'}</p>}
            {!!history.data?.length && <ul className={styles.historyList}>
              {history.data.map((item) => (
                <li key={item.id}>
                  <button type="button" className="bh-btn bh-btn-ghost" aria-current={String(item.id) === currentId ? 'true' : undefined} disabled={!!pending} onClick={() => selectConversation(item.id)}>
                    {item.title}
                  </button>
                </li>
              ))}
            </ul>}
          </aside>
          <section className={styles.panel} aria-label="助手对话">
            {currentId != null && transcript.isError ? (
              <div className={styles.conversation}><p role="alert">{transcript.error instanceof Error ? transcript.error.message : '会话加载失败'}</p></div>
            ) : currentId != null && transcript.isLoading && !USE_MOCK ? (
              <div className={styles.conversation}><p role="status">正在加载会话…</p></div>
            ) : messages?.length ? (
              <div className={styles.transcript} ref={messageList} role="log" aria-label="对话消息" tabIndex={0}>
                {messages.map((item) => (
                  <article key={item.id} className={styles.message} data-role={item.role}>
                    <span>{item.role === 'user' ? '你' : name}</span>
                    <p className={styles.reply}>{item.content}</p>
                    {item.noteEdit && (
                      <ul className={styles.editChanges} aria-label="笔记修改内容">
                        {item.noteEdit.changes.map((change) => {
                          const { field } = change
                          if (field === 'body') {
                            return (
                              <li key={field}>
                                <details>
                                  <summary>正文修改</summary>
                                  <p className={styles.reply}>修改前<br />{noteValue(field, change.before)}</p>
                                  <p className={styles.reply}>修改后<br />{noteValue(field, change.after)}</p>
                                </details>
                              </li>
                            )
                          }
                          const before = field === 'tags' ? change.before.join('、') : change.before
                          const after = field === 'tags' ? change.after.join('、') : change.after
                          return <li key={field}>{noteFields[field]}：{noteValue(field, before)} → {noteValue(field, after)}</li>
                        })}
                      </ul>
                    )}
                    {item.noteEdit?.status === 'pending' && (
                      <div className={styles.editActions}>
                        <button type="button" className="bh-btn bh-btn-ghost" disabled={!!pending} onClick={() => void updateNoteEdit(item.id, 'cancel')}>取消</button>
                        <button type="button" className="bh-btn bh-btn-grape" disabled={!!pending} onClick={() => void updateNoteEdit(item.id, 'confirm')}>确认修改</button>
                      </div>
                    )}
                    {item.noteId && <Link to={`/notes/${item.noteId}`} className="bh-btn bh-btn-grape">打开笔记 · {item.noteTitle}</Link>}
                  </article>
                ))}
              </div>
            ) : <div className={styles.conversation}>
              <div className={styles.icon} aria-hidden="true">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M7.9 20.5 2 22l1.5-5.9a10 10 0 1 1 4.4 4.4Z" />
                  <path d="M8 12h.01M12 12h.01M16 12h.01" />
                </svg>
              </div>
              <h2>开始一段学习对话</h2>
              <p>试试「总结我今天的学习，写成一篇浅蓝色笔记」。</p>
            </div>}
            <form className={styles.composer} onSubmit={(event) => { event.preventDefault(); void send() }}>
              <label htmlFor="assistant-message">消息</label>
              <textarea id="assistant-message" className="bh-textarea" rows={2} placeholder="输入你的问题…" aria-describedby="assistant-status" disabled={USE_MOCK || !!pending || (currentId != null && !transcript.data)} value={message} onChange={(event) => setMessage(event.target.value)} maxLength={2000} />
              <div className={styles.composerActions}>
                <p id="assistant-status" role={error ? 'alert' : 'status'}>
                  {error || (pending === 'send' ? '助手正在处理…' : USE_MOCK ? '请连接真实后端' : '')}
                </p>
                <button type="submit" className="bh-btn bh-btn-grape" disabled={USE_MOCK || !!pending || !message.trim() || (currentId != null && !transcript.data)}>发送</button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </main>
  )
}
