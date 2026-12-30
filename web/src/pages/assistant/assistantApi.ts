import { ApiError, request, upload, USE_MOCK, type ApiEnvelope } from '../../api/http'
import { checkFile, isReadyFile, referenceIds } from './fileAttachment'
import { getRequestToken, renewSession } from '../../lib/token'
import type { AssistantThinkingEffort } from '../../stores/assistant'

export interface Conversation {
  id: number
  title: string
  updatedAt?: string
}

export interface NoteEdit {
  status: 'pending' | 'applied' | 'cancelled'
  changes: (
    | { field: 'tags'; before: string[]; after: string[] }
    | { field: 'title' | 'body' | 'mood' | 'paper' | 'date' | 'time'; before: string; after: string }
  )[]
}

export interface PersistedToolStep {
  tool?: string
  label: string
  durationMs?: number
}

export interface PersistedProcessStep {
  kind: 'reasoning' | 'tool' | 'phase'
  thinking?: string
  status?: 'done' | 'warning' | 'blocked' | 'skipped'
  tool?: string
  label?: string
  durationMs?: number
}

export interface ChatReference {
  kind: 'note' | 'mistake' | 'mindmap' | 'file'
  id: string
  title: string
  content?: string
  chars?: number
  status?: 'ready'
}

const attachmentsPath = '/api/assistant/attachments'

export async function uploadAttachment(file: File, signal: AbortSignal) {
  checkFile(file)
  const ref = await upload<ChatReference>(`${attachmentsPath}?name=${encodeURIComponent(file.name)}`, file, signal)
  if (!isReadyFile(ref)) throw new Error('文件尚未解析完成，请重试。')
  return ref
}

export async function readAttachment(id: string, signal: AbortSignal) {
  const ref = await request<ChatReference>('GET', `${attachmentsPath}/${encodeURIComponent(id)}`, undefined, { signal })
  if (!isReadyFile(ref) || ref.id !== id || !ref.content || Array.from(ref.content).length !== ref.chars) {
    throw new Error('无法获取完整原文，请重试。')
  }
  return ref.content
}

export interface ChatImage {
  name?: string
  dataUrl: string
}

export interface ChatImageSource {
  messageId: number
  imageNumber: number
}

export interface ChatMessage {
  analysisId?: number
  turnId?: string
  clientResult?: string
  clientPending?: boolean
  id: number
  role: 'user' | 'assistant'
  content: string
  noteId?: number
  createdNote?: boolean
  noteTitle?: string
  noteEdit?: NoteEdit
  renamePlan?: TitleRenamePlan
  scheduleChanges?: ScheduleChangePlan
  reasoningMs?: number
  toolSteps?: PersistedToolStep[]
  processSteps?: PersistedProcessStep[]
  createdAt?: string
  suggestions?: string[]
  references?: ChatReference[]
  images?: ChatImage[]
}

export interface TitleRenamePlan {
  status: 'pending' | 'applied' | 'cancelled'
  revision: number
  items: TitleRenameItem[]
  retry?: TitleRenameItem[]
}

interface TitleRenameItem {
  id: number
  kind: 'note' | 'mind_map'
  before: string
  after: string
  status?: 'succeeded' | 'failed' | 'skipped'
  reason?: string
}

export type TitleRenameAction = 'confirm' | 'cancel' | 'retry'
export type ScheduleChangeAction = TitleRenameAction | 'reduce-note-tags' | `skip:${number}`

export interface ScheduleChangePlan {
  status: 'pending' | 'applied' | 'cancelled'
  revision: number
  items: ScheduleChangeItem[]
  retry?: ScheduleChangeItem[]
  creation?: boolean
  writeKind?: 'notes' | 'papers'
}

interface ScheduleChangeItem {
  index: number
  request?: { operation?: string }
  label: string
  before?: string
  after?: string
  status?: 'succeeded' | 'failed' | 'skipped' | 'deferred'
  reason?: string
  detail?: string
  url?: string
}

export interface Transcript {
  resumable?: boolean
  resumeKind?: 'review' | 'continue'
  unpairedReceipts?: string[]
  hasMore?: boolean
  notePlan?: import('./notePlan').NotePlan
  schedulePlan?: import('./SchedulePlanDialog').SchedulePlan
  scheduleMutated?: boolean
  mindMapPlan?: import('./MindMapPlanDialog').MindMapPlan
  mindMapMutated?: boolean
  utilityPlan?: import('./UtilityPlanDialog').UtilityPlan
  fortuneMutated?: boolean
  focusMutated?: boolean
  conversation: Conversation
  messages: ChatMessage[]
}

export interface StreamCallbacks {
  onProcess?: (step: Omit<PersistedProcessStep, 'status'> & { label: string; status: PersistedProcessStep['status'] | 'running' }) => void
  onStatus?: (text: string, tool?: string) => void
  onReasoning?: (chunk: string) => void
  onReasoningEnd?: (durationMs: number) => void
  onDelta?: (chunk: string) => void
  onResetReply?: () => void
  onDone: (turn: Transcript) => void
  onError: (message: string) => void
}

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? ''
export const conversationsPath = '/api/assistant/conversations'

// ---------- Mock store (only active when VITE_USE_MOCK !== 'false') ----------
let mockNextConvId = 103
let mockNextMsgId = 1010
const mockConversations = new Map<number, Transcript>([
  [
    101,
    {
      conversation: { id: 101, title: '栈和队列的核心区别', updatedAt: new Date().toISOString() },
      messages: [
        { id: 1001, role: 'user', content: '帮我梳理一下数据结构中栈和队列的核心区别', createdAt: new Date().toISOString() },
        {
          id: 1002,
          role: 'assistant',
          content:
            '### 栈与队列核心对比\n\n- **栈（Stack）**：后进先出（LIFO），仅在栈顶插入与删除，常用于函数调用栈、括号匹配、表达式求值。\n- **队列（Queue）**：先进先出（FIFO），队尾入队、队头出队，常用于 BFS、任务调度、缓冲区。',
        },
      ],
    },
  ],
  [
    102,
    {
      conversation: { id: 102, title: '今日学习总结与笔记', updatedAt: new Date(Date.now() - 3 * 86400 * 1000).toISOString() },
      messages: [
        { id: 1003, role: 'user', content: '总结我今天的学习，写成一篇浅蓝色笔记' },
        { id: 1004, role: 'assistant', content: '已为你整理今日学习并生成浅蓝色笔记。', noteId: 1, noteTitle: '今日复盘笔记' },
      ],
    },
  ],
])

function abortableWait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    function onAbort() {
      window.clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function listConversations(): Promise<Conversation[]> {
  if (USE_MOCK) {
    return Array.from(mockConversations.values())
      .map((item) => item.conversation)
      .reverse()
  }
  return request<Conversation[]>('GET', conversationsPath)
}

export async function createConversation(): Promise<Conversation> {
  if (USE_MOCK) {
    const id = mockNextConvId++
    const conversation = { id, title: '新会话', updatedAt: new Date().toISOString() }
    mockConversations.set(id, { conversation, messages: [] })
    return conversation
  }
  return request<Conversation>('POST', conversationsPath)
}

export async function getConversation(id: string, before?: number): Promise<Transcript> {
  if (USE_MOCK) {
    const found = mockConversations.get(Number(id))
    if (!found) throw new ApiError(40431, '会话不存在')
    return {
      conversation: { ...found.conversation },
      messages: found.messages.map((m) => ({ ...m })),
    }
  }
  const query = new URLSearchParams({ limit: '20' })
  if (before != null) query.set('before', String(before))
  return request<Transcript>('GET', `${conversationsPath}/${encodeURIComponent(id)}?${query}`)
}

export type ClientStatus = 'cancelled' | 'success' | 'partial' | 'failed' | 'download' | 'started' | 'paused' | 'resumed' | 'busy' | 'inactive' | 'running' | 'duration'

export function reportClientResult(id: string, message: number, status: ClientStatus) {
  return request<{ clientResult: string }>('POST', `${conversationsPath}/${encodeURIComponent(id)}/messages/${message}/client-result`, { status })
}

export async function renameConversation(id: number, title: string): Promise<Conversation> {
  if (USE_MOCK) {
    const trimmed = title.trim()
    if (!trimmed || trimmed.length > 60) throw new ApiError(40000, '对话名称需为 1 至 60 个字符')
    const found = mockConversations.get(id)
    if (!found) throw new ApiError(40431, '会话不存在')
    found.conversation = { id, title: trimmed }
    return found.conversation
  }
  return request<Conversation>('PATCH', `${conversationsPath}/${id}`, { title })
}

export async function deleteConversation(id: number): Promise<void> {
  if (USE_MOCK) {
    if (!mockConversations.delete(id)) throw new ApiError(40431, '会话不存在')
    return
  }
  await request<{ deleted: boolean }>('DELETE', `${conversationsPath}/${id}`)
}

export async function batchDeleteConversations(payload: { ids?: number[]; all?: boolean }): Promise<void> {
  if (USE_MOCK) {
    if (payload.all) {
      mockConversations.clear()
      return
    }
    for (const id of payload.ids ?? []) {
      mockConversations.delete(id)
    }
    return
  }
  await request<{ deleted: number }>('DELETE', conversationsPath, payload)
}

export async function updateNoteEdit(
  conversationId: string,
  messageId: number,
  action: 'confirm' | 'cancel',
): Promise<ChatMessage> {
  if (USE_MOCK) {
    const found = mockConversations.get(Number(conversationId))
    const msg = found?.messages.find((item) => item.id === messageId)
    if (!msg || !msg.noteEdit) throw new ApiError(40431, '笔记修改预览不存在')
    const updated: ChatMessage = {
      ...msg,
      content: action === 'confirm' ? '已更新这篇笔记。' : '已取消这次修改。',
      noteEdit: { ...msg.noteEdit, status: action === 'confirm' ? 'applied' : 'cancelled' },
    }
    found!.messages = found!.messages.map((item) => (item.id === messageId ? updated : item))
    return updated
  }
  return request<ChatMessage>('POST', `${conversationsPath}/${encodeURIComponent(conversationId)}/messages/${messageId}/note-edit`, { action })
}

export function updateTitleRename(conversationId: string, messageId: number, action: TitleRenameAction, revision: number) {
  return request<ChatMessage>('POST', `${conversationsPath}/${encodeURIComponent(conversationId)}/messages/${messageId}/title-rename`, { action, revision })
}

export function updateScheduleChanges(conversationId: string, messageId: number, action: ScheduleChangeAction, revision: number) {
  return request<ChatMessage>('POST', `${conversationsPath}/${encodeURIComponent(conversationId)}/messages/${messageId}/schedule-changes`, { action, revision })
}

export function stopAssistantTurn(conversationId: string, turn: string) {
  return request<{ stopping: boolean }>('POST', `${conversationsPath}/${encodeURIComponent(conversationId)}/stop/${turn}`, {})
}

export async function streamConversationMessage(
  conversationId: string,
  payload: {
    message: string
    draft?: string
    draftEntryIds?: number[]
    model: string
    outputModel?: string
    thinkingEffort?: AssistantThinkingEffort
    deepThinking?: boolean
    autoExecute?: boolean
    turnId?: string
    resumeFrom?: string
    readOnly?: boolean
    references?: ChatReference[]
    images?: (ChatImage | { source: ChatImageSource })[]
  },
  callbacks: StreamCallbacks,
  signal: AbortSignal,
): Promise<void> {
  if (USE_MOCK) {
    const numId = Number(conversationId)
    const entry = mockConversations.get(numId)
    if (!entry) {
      callbacks.onError('会话不存在')
      return
    }
    const images: ChatImage[] = []
    for (const image of payload.images ?? []) {
      if ('source' in image) {
        const { messageId, imageNumber } = image.source
        const original = entry.messages.find((item) => item.id === messageId)?.images?.[imageNumber - 1]
        if (!original) {
          callbacks.onError('引用的图片已不可用，请重新选择')
          return
        }
        images.push(original)
      } else {
        images.push(image)
      }
    }
    callbacks.onStatus?.('正在读取今日学习记录', 'today_activity')
    await abortableWait(360, signal)
    callbacks.onStatus?.('正在检索个人笔记', 'search_notes')
    await abortableWait(360, signal)
    const refSummary = payload.references?.length
      ? `（已参考 ${payload.references.map((r) => r.title).join('、')}）`
      : ''
    const replyText = [
      `收到你的问题：**${payload.message}**${refSummary}（当前模型：\`${payload.model}\`）`,
      '',
      '这是一个包含深度思考、工具步骤与代码块的流式响应演示：',
      '1. 等待首字期间显示思考状态与实时计时，工具调用过程支持展开/收起查看。',
      '2. 回复开始后思考卡片与工具步骤自动收起，并支持刷新后回看。',
      '',
      '```typescript',
      'export function quickSort(arr: number[]): number[] {',
      '  if (arr.length <= 1) return arr',
      '  const pivot = arr[Math.floor(arr.length / 2)]',
      '  return [...quickSort(arr.filter((x) => x < pivot)), ...arr.filter((x) => x === pivot), ...quickSort(arr.filter((x) => x > pivot))]',
      '}',
      '```',
    ].join('\n')
    const chunks = replyText.match(/.{1,12}/gs) ?? [replyText]
    for (const chunk of chunks) {
      await abortableWait(40, signal)
      callbacks.onDelta?.(chunk)
    }
    const isFirst = entry.messages.length === 0
    if (isFirst) {
      entry.conversation = { id: numId, title: payload.message.trim().slice(0, 60) }
    }
    const userMsg: ChatMessage = {
      id: mockNextMsgId++,
      role: 'user',
      content: payload.message,
      references: payload.references?.map(({ kind, id, title }) => ({ kind, id, title })),
      images: images.length > 0 ? images : undefined,
    }
    const assistantMsg: ChatMessage = {
      id: mockNextMsgId++,
      role: 'assistant',
      content: replyText,
      turnId: payload.turnId,
      toolSteps: [
        { tool: 'today_activity', label: '正在读取今日学习记录', durationMs: 360 },
        { tool: 'search_notes', label: '正在检索个人笔记', durationMs: 360 },
      ],
      suggestions: ['用更通俗的例子解释', '结合我的错题再出两道练习', '整理成一篇浅蓝色笔记'],
    }
    entry.messages.push(userMsg, assistantMsg)
    callbacks.onDone({ conversation: { ...entry.conversation }, messages: [userMsg, assistantMsg] })
    return
  }

  const token = getRequestToken()
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (payload.turnId) headers['X-Assistant-Turn'] = payload.turnId
  if (payload.resumeFrom) headers['X-Assistant-Resume'] = payload.resumeFrom
  if (token) headers.Authorization = `Bearer ${token}`

  const res = await fetch(`${API_BASE}${conversationsPath}/${encodeURIComponent(conversationId)}/messages/stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...payload, references: payload.references && referenceIds(payload.references) }),
    signal,
  })

  const contentType = res.headers.get('content-type') || ''
  if (!res.ok || !contentType.includes('text/event-stream')) {
    let errMsg = `请求失败（HTTP ${res.status}）`
    try {
      const json = (await res.json()) as ApiEnvelope<unknown>
      if (json?.message) errMsg = json.message
    } catch {
      // keep default status error message
    }
    if (res.status >= 500 || res.status === 408 || res.ok) throw new Error(errMsg)
    callbacks.onError(errMsg)
    return
  }

  if (import.meta.env.DEV) renewSession(token, res)
  const reader = res.body?.getReader()
  if (!reader) {
    callbacks.onError('浏览器不支持流式读取响应')
    return
  }

  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const blocks = buffer.split(/\r?\n\r?\n/)
    buffer = blocks.pop() ?? ''

    for (const block of blocks) {
      if (!block.trim()) continue
      let eventName = ''
      const dataLines: string[] = []
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim()
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim())
        }
      }
      if (!eventName || dataLines.length === 0) continue
      const dataText = dataLines.join('\n')
      let parsed: Record<string, unknown>
      try {
        parsed = JSON.parse(dataText) as Record<string, unknown>
      } catch {
        continue
      }
      if (eventName === 'status' && typeof parsed.text === 'string') {
        callbacks.onStatus?.(parsed.text, typeof parsed.tool === 'string' ? parsed.tool : undefined)
      } else if (eventName === 'reasoning' && typeof parsed.content === 'string') {
        callbacks.onReasoning?.(parsed.content)
      } else if (eventName === 'reasoning_end' && typeof parsed.durationMs === 'number') {
        callbacks.onReasoningEnd?.(parsed.durationMs)
      } else if (eventName === 'process' && (parsed.kind === 'phase' || parsed.kind === 'tool') &&
          typeof parsed.label === 'string' && typeof parsed.tool === 'string' &&
          (parsed.status === 'running' || parsed.status === 'blocked' || parsed.status === 'done' ||
           parsed.status === 'warning' || parsed.status === 'skipped')) {
        callbacks.onProcess?.({
          kind: parsed.kind, tool: parsed.tool, label: parsed.label, status: parsed.status,
          durationMs: typeof parsed.durationMs === 'number' ? parsed.durationMs : undefined,
        })
      } else if (eventName === 'delta' && parsed.reset === true) {
        callbacks.onResetReply?.()
      } else if (eventName === 'delta' && typeof parsed.content === 'string') {
        callbacks.onDelta?.(parsed.content)
      } else if (eventName === 'error') {
        callbacks.onError(typeof parsed.message === 'string' ? parsed.message : '助手处理失败，请重试')
        return
      } else if (eventName === 'done') {
        callbacks.onDone(parsed as unknown as Transcript)
        return
      }
    }
  }
  throw new Error('连接中断，未收到最终结果')
}
