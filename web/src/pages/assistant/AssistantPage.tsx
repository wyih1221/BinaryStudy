import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Modal } from '../../components/Modal'
import { SearchInput } from '../../components/SearchInput'
import { DeleteIconButton } from '../../components/DeleteIconButton'
import iconStyles from '../../components/CardIconButton.module.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { NavigationIcon, settingsIcon } from '../../components/AppShell/NavigationIcon'
import { listAIModels } from '../../api/aiModels'
import { USE_MOCK } from '../../api/http'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import {
  useAssistantAutoExecute,
  useAssistantName,
  useAssistantModel,
  useSetAssistantAutoExecute,
  useConversationModel,
  useAssistantThinkingEffort,
  useAssistantOrchestration,
  useSetAssistantThinkingEffort,
} from '../../stores/assistant'
import { AssistantModelMenu } from './AssistantModelMenu'
import { useAuth } from '../../stores/auth'
import {
  createConversation,
  deleteConversation,
  getConversation,
  reportClientResult,
  type ClientStatus,
  listConversations,
  renameConversation,
  streamConversationMessage,
  stopAssistantTurn,
  updateNoteEdit,
  updateTitleRename,
  updateScheduleChanges,
  type Conversation,
  type Transcript,
  type TitleRenameAction,
  type ScheduleChangeAction,
  type ChatReference,
  type ChatImage,
  type ChatImageSource,
} from './assistantApi'
import { readDrafts, type Draft } from '../diary/diaryStore'
import { practicePapersKey } from '../../api/practicePapers'
import { declineDraftContext, planDraftContext, serializeDraftSelection } from './notePlan'
import {
  automaticMindMapAction,
  automaticNoteAction,
  automaticScheduleAction,
  automaticUtilityAction,
  runAutomaticActions,
  runAutomaticNotePlan,
} from './automaticActions'
import { NotePlanDialog } from './NotePlanDialog'
import { AnalysisCard, AnalysisDialog } from './NoteAnalysis'
import { createAnalysis, isAnalysisGoal, type AnalysisConfig } from './analysis'
import { SchedulePlanDialog, type SchedulePlan } from './SchedulePlanDialog'
import { ScheduleChangeCard } from './ScheduleChangeCard'
import { MindMapPlanDialog, type MindMapPlan } from './MindMapPlanDialog'
import { UtilityPlanDialog, type UtilityPlan } from './UtilityPlanDialog'
import { useFocusTimer, MAX_BREAK_MINUTES, MAX_FOCUS_MINUTES } from '../focus/FocusTimerProvider'
import { MarkdownReply, NoteEditCard, NoteLinkCard, TitleRenameCard } from './NoteCards'
import {
  AssistantAvatarHeader,
  compressImageFile,
  ErrorReplyCard,
  FollowUpSuggestions,
  ImageAttachments,
  ReferenceChips,
  ThinkingIndicator,
  ThinkingProcess,
  type ProcessEntry,
  type ToolStep,
} from './AssistantWidgets'
import { MentionPopover } from './MentionPopover'
import { ACCEPTED_FILE_ACCEPT, isReadyFile, MAX_REFERENCES, messageOverflow } from './fileAttachment'
import { useAttachments } from './AttachmentControls'
import attachmentStyles from './AttachmentControls.module.css'
import styles from './AssistantPage.module.css'

const MAX_IMAGES = 10
const INFLIGHT_TIMEOUT_MS = 1_820_000
const INFLIGHT_KEY = 'bh.assistant.inflight'

interface InflightTurn {
  convId: string
  turnId: string
  startedAt: number
}

function readInflight(): InflightTurn | null {
  try {
    const raw = sessionStorage.getItem(INFLIGHT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<InflightTurn>
    if (typeof parsed.convId === 'string' && typeof parsed.turnId === 'string' && typeof parsed.startedAt === 'number') {
      return { convId: parsed.convId, turnId: parsed.turnId, startedAt: parsed.startedAt }
    }
    return null
  } catch {
    return null
  }
}

function writeInflight(entry: InflightTurn | null) {
  try {
    if (entry) sessionStorage.setItem(INFLIGHT_KEY, JSON.stringify(entry))
    else sessionStorage.removeItem(INFLIGHT_KEY)
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}

function composerDraftKey(owner: number | undefined, convId: string | null | undefined): string | null {
  return owner != null ? `bh.assistant.composer:${owner}:${convId ?? 'new'}` : null
}

function readComposerDraft(key: string | null): string {
  if (!key) return ''
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function writeComposerDraft(key: string | null, value: string) {
  if (!key) return
  try {
    if (value.length > 0) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}

type ComposerImage = ChatImage & { source?: ChatImageSource }

type SendOptions = {
  resumeFrom?: string
  originalAuto?: boolean
  retryDrafts?: Pick<Draft, 'id' | 'ownerId' | 'savedAt'>[]
  retryRecipient?: string
  restoreInputOnAbort?: boolean
  editingId?: number
  draftPayload?: string
  readOnly?: boolean
  selectedDrafts?: Draft[]
  references?: ChatReference[]
  attachedDraft?: Draft
  images?: ComposerImage[]
}

function referenceMessageImage(image: ChatImage, messageId: number, index: number): ComposerImage {
  return { ...image, source: { messageId, imageNumber: index + 1 } }
}

function EditIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  )
}

function groupConversations(list: Conversation[]) {
  if (!list.some((item) => item.updatedAt)) {
    return list.length ? [{ label: '近期对话', items: list }] : []
  }
  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const weekStart = todayStart - 6 * 86400 * 1000
  const today: Conversation[] = []
  const week: Conversation[] = []
  const earlier: Conversation[] = []

  for (const item of list) {
    const ts = item.updatedAt ? Date.parse(item.updatedAt) : NaN
    if (Number.isNaN(ts) || ts >= todayStart) {
      today.push(item)
    } else if (ts >= weekStart) {
      week.push(item)
    } else {
      earlier.push(item)
    }
  }

  return [
    { label: '今天', items: today },
    { label: '近 7 天', items: week },
    { label: '更早', items: earlier },
  ].filter((group) => group.items.length > 0)
}

const GREETING_PROMPTS = [
  '今天学点什么？',
  '接下来学什么？',
  '有什么想聊的？',
] as const

function getWelcomeGreeting(now = new Date()): string {
  const hour = now.getHours()
  const prompt = GREETING_PROMPTS[Math.floor(Math.random() * GREETING_PROMPTS.length)]
  if (hour >= 5 && hour < 11) return `早上好，${prompt}`
  if (hour >= 11 && hour < 14) return `中午好，${prompt}`
  if (hour >= 14 && hour < 18) return `下午好，${prompt}`
  if (hour >= 18 && hour < 23) return `晚上好，${prompt}`
  return `夜深了，${prompt}`
}

function finalizeToolSteps(steps: ToolStep[], now = performance.now()): ToolStep[] {
  return steps.map((step) =>
    step.status === 'running'
      ? { ...step, status: 'done' as const, durationMs: Math.max(100, now - step.startedAt) }
      : step,
  )
}

function processStatusText(step: Pick<ProcessEntry, 'tool' | 'status'> & { label: string }) {
  if (step.tool === 'plan' || step.status === 'running' || step.status === 'blocked') return step.label
  if (step.status === 'warning') return step.label.split(' · ', 1)[0]
  switch (step.tool) {
    case 'profile':
    case 'paper_draft':
    case 'plan_practice_papers':
    case 'write':
    case 'research':
      return step.label
    case 'selection': return '已核对选题'
    case 'repair': return '已调整方案，等待复查'
    default: return '正在准备回复'
  }
}

function finalizeProcessEntries(entries: ProcessEntry[], now = performance.now(), reasoningMs?: number): ProcessEntry[] {
  return entries.map((entry) => {
    if (entry.kind === 'reasoning' && entry.startedAt != null && entry.durationMs == null) {
      return { ...entry, durationMs: reasoningMs ?? Math.max(100, now - entry.startedAt) }
    }
    if (entry.kind === 'tool' && entry.status === 'running') {
      return {
        ...entry,
        status: 'done' as const,
        durationMs: Math.max(100, now - (entry.startedAt ?? now)),
      }
    }
    return entry
  })
}

function summarizePreviewText(raw: string, maxLen: number) {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*`>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

const WEEKDAY_NAMES = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

function formatMessageTime(iso?: string, now = new Date()): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (isSameDay) return hm

  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const dayOffset = (now.getDay() + 6) % 7 // 周一为一周开始
  weekStart.setDate(weekStart.getDate() - dayOffset)
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekEnd.getDate() + 7)
  if (date >= weekStart && date < weekEnd) {
    return `${WEEKDAY_NAMES[date.getDay()]} ${hm}`
  }

  if (date.getFullYear() === now.getFullYear()) {
    return `${pad(date.getMonth() + 1)}月${pad(date.getDate())}日 ${hm}`
  }
  return `${date.getFullYear()}年${pad(date.getMonth() + 1)}月${pad(date.getDate())}日 ${hm}`
}

export function AssistantPage() {
  const [welcomeGreeting] = useState(() => getWelcomeGreeting())
  const [deletion, setDeletion] = useState<{ title: string; content: string; onOk: () => Promise<void> } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const contentRef = useReveal()
  const name = useAssistantName()
  const model = useAssistantModel()
  const [params, setParams] = useSearchParams()
  const currentId = params.get('conversation')
  const conversationModel = useConversationModel(currentId)
  const { config: orchestrationConfig } = useAssistantOrchestration()
  const thinkingEffort = useAssistantThinkingEffort()
  const setThinkingEffort = useSetAssistantThinkingEffort()
  const owner = useAuth((state) => state.user?.id)
  const savedAutoExecute = useAssistantAutoExecute()
  const setAutoExecute = useSetAssistantAutoExecute()
  const [automaticResults, setAutomaticResults] = useState<Record<number, string>>({})
  const autoExecute = owner != null && savedAutoExecute
  const modelsQuery = useQuery({
    queryKey: ['ai-models', owner ?? 'guest'],
    queryFn: listAIModels,
    enabled: USE_MOCK || owner != null,
  })
  const availableModels = useMemo(
    () => (modelsQuery.data?.models ?? []).filter((item) => item.enabled),
    [modelsQuery.data],
  )
  const planner = availableModels.find(item => item.id === orchestrationConfig?.planner)
  const writer = availableModels.find(item => item.id === orchestrationConfig?.writer)
  const orchestrationAvailable = planner !== undefined && writer !== undefined
  const choice = conversationModel.choice
  const useOrchestration = choice ? 'orchestration' in choice : orchestrationConfig?.active
  const activeWriter = useOrchestration && orchestrationAvailable ? writer : undefined
  const currentModelConfig = (activeWriter ? planner : undefined)
    ?? availableModels.find((item) => choice && 'model' in choice && item.id === choice.model)
    ?? availableModels.find((item) => item.id === model)
    ?? availableModels.find((item) => item.id === modelsQuery.data?.activeModelId)
    ?? availableModels[0]
  const queryClient = useQueryClient()
  const { startSession, pauseTimer, resumeTimer, endTimer, timerActive, saving } = useFocusTimer()
  const [report, setReport] = useState<(status: ClientStatus) => void>()
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const historyKey = ['assistant-conversations', owner]
  const transcriptKey = [...historyKey, currentId]

  const history = useQuery({
    queryKey: historyKey,
    queryFn: listConversations,
    enabled: USE_MOCK || owner != null,
    retry: false,
  })
  const [pending, setPending] = useState<'send' | 'edit'>()
  const [streamingConvId, setStreamingConvId] = useState<string | null>(null)
  const inflight = readInflight()
  const inflightActive = Boolean(
    !pending &&
    currentId != null &&
    inflight &&
    inflight.convId === currentId &&
    Date.now() - inflight.startedAt < INFLIGHT_TIMEOUT_MS,
  )
  const transcript = useQuery({
    queryKey: transcriptKey,
    queryFn: () => getConversation(String(currentId)),
    refetchOnWindowFocus: false,
    enabled: (USE_MOCK || owner != null) && currentId != null,
    retry: false,
    refetchInterval: (query) => {
      if (!inflightActive || !inflight) return false
      if (Date.now() - inflight.startedAt >= INFLIGHT_TIMEOUT_MS) return false
      return query.state.data?.messages.some(m => m.turnId === inflight.turnId) ? false : 2000
    },
  })

  useEffect(() => {
    const entry = readInflight()
    if (!entry) return
    if (Date.now() - entry.startedAt >= INFLIGHT_TIMEOUT_MS) {
      writeInflight(null)
      return
    }
    if (currentId === entry.convId && transcript.data?.messages.some(m => m.turnId === entry.turnId)) {
      writeInflight(null)
      void queryClient.invalidateQueries({ queryKey: historyKey, exact: true })
    }
  }, [currentId, historyKey, queryClient, transcript.data?.messages])

  const [attached, setAttached] = useState<Draft>()
  const [plan, setPlan] = useState<{ data: NonNullable<Transcript['notePlan']>; autoExecute: boolean }>()
  const [schedulePlan, setSchedulePlan] = useState<{ data: SchedulePlan; autoExecute: boolean }>()
  const [mindMapPlan, setMindMapPlan] = useState<MindMapPlan>()
  const [utilityPlan, setUtilityPlan] = useState<UtilityPlan>()
  const [localDraftNotice, setLocalDraftNotice] = useState<{ text: string; count: number } | null>(null)
  const [pendingDraftScope, setPendingDraftScope] = useState<{
    mode: 'disambiguate' | 'confirm-scope'
    text: string
    candidates: Draft[]
    selectedIds: string[]
    fromComposer: boolean
    options: SendOptions
  } | null>(null)
  const draftKey = composerDraftKey(owner, currentId)
  const [message, setMessage] = useState(() => readComposerDraft(draftKey))
  const loadedDraftKeyRef = useRef<string | null>(draftKey)
  const attachSeqRef = useRef(0)
  const attachOrderRef = useRef(new WeakMap<object, number>())
  function attachOrder(obj: object) {
    let order = attachOrderRef.current.get(obj)
    if (order === undefined) {
      order = ++attachSeqRef.current
      attachOrderRef.current.set(obj, order)
    }
    return order
  }

  useEffect(() => {
    loadedDraftKeyRef.current = draftKey
    setMessage(readComposerDraft(draftKey))
  }, [draftKey])

  useEffect(() => {
    if (loadedDraftKeyRef.current !== draftKey) return
    writeComposerDraft(draftKey, message)
  }, [draftKey, message])
  const [pendingUserText, setPendingUserText] = useState('')
  const [streamStatus, setStreamStatus] = useState('')
  const [streamReply, setStreamReply] = useState('')
  const [streamStartedAt, setStreamStartedAt] = useState<number | null>(null)
  const [streamProcessExpanded, setStreamProcessExpanded] = useState(false)
  const [expandedProcessByMsg, setExpandedProcessByMsg] = useState<Record<number, boolean>>({})
  const [streamToolSteps, setStreamToolSteps] = useState<ToolStep[]>([])
  const [messageToolSteps, setMessageToolSteps] = useState<Record<number, ToolStep[]>>({})
  const [streamProcessEntries, setStreamProcessEntries] = useState<ProcessEntry[]>([])
  const [messageProcessEntries, setMessageProcessEntries] = useState<Record<number, ProcessEntry[]>>({})
  const attachments = useAttachments(draftKey, message, setMessage)
  const { references, setReferences } = attachments
  const [pendingReferences, setPendingReferences] = useState<ChatReference[]>([])
  const [images, setImages] = useState<ComposerImage[]>([])
  const [pendingImages, setPendingImages] = useState<ChatImage[]>([])
  const [previewImage, setPreviewImage] = useState<ChatImage | null>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const attachMenuRef = useRef<HTMLDivElement>(null)
  const modelMenuRef = useRef<HTMLDivElement>(null)
  const permissionMenuRef = useRef<HTMLDivElement>(null)
  const [attachMenuOpen, setAttachMenuOpen] = useState(false)
  const [analysisGoal, setAnalysisGoal] = useState<string>()
  const [modelMenuOpen, setModelMenuOpen] = useState(false)
  const [permissionMenuOpen, setPermissionMenuOpen] = useState(false)
  const [mentionState, setMentionState] = useState<{ open: boolean; query: string; triggerStart: number | null }>({
    open: false,
    query: '',
    triggerStart: null,
  })
  const [stoppedTurn, setStoppedTurn] = useState<{
    userText: string
    reply: string
    processEntries: ProcessEntry[]
    retryOptions?: SendOptions
  } | null>(null)
  const [partialTurn, setPartialTurn] = useState<{ id: number; text: string; options: SendOptions; label: string }>()
  const [failedTurn, setFailedTurn] = useState<{
    conversationId: string | null
    userText: string
    reply?: string
    error: string
    options?: SendOptions
  } | null>(null)
  const [error, setError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const [activeTurnId, setActiveTurnId] = useState('')
  const [hoveredTurn, setHoveredTurn] = useState<{ idx: number; top: number } | null>(null)
  const [copiedId, setCopiedId] = useState<number | null>(null)

  const [searchQuery, setSearchQuery] = useState('')

  const [renameTarget, setRenameTarget] = useState<Conversation | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renaming, setRenaming] = useState(false)

  const [editingMessageId, setEditingMessageId] = useState<number | null>(null)
  const [editingMessageText, setEditingMessageText] = useState('')
  const editFiles = useAttachments(draftKey, editingMessageText, setEditingMessageText)
  const [budgetDraft, setBudgetDraft] = useState<{
    key: string | null
    reason: string
    text: string
    references: ChatReference[]
    images: ComposerImage[]
    editingId?: number
  }>()
  // A new conversation can receive its first response before navigation finishes.
  useEffect(() => {
    if (!budgetDraft || budgetDraft.key !== draftKey) return
    if (budgetDraft.editingId != null) {
      setEditingMessageId(budgetDraft.editingId)
      setEditingMessageText(budgetDraft.text)
      editFiles.setReferences(budgetDraft.references)
      editFiles.setBudgetError(budgetDraft.reason)
    } else {
      setMessage(next => next || budgetDraft.text)
      setReferences(next => next.length ? next : budgetDraft.references)
      setImages(next => next.length ? next : budgetDraft.images)
      attachments.setBudgetError(budgetDraft.reason)
    }
    setBudgetDraft(undefined)
  }, [budgetDraft, draftKey, attachments.setBudgetError, editFiles.setBudgetError, editFiles.setReferences, setReferences])
  const editDisabled = !!pending || editFiles.blocked || (!editingMessageText.trim() && !editFiles.references.some(isReadyFile))

  const messageListRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLElement>(null)
  const autoScrollRef = useRef(true)
  const streamReplyRef = useRef('')
  const streamToolStepsRef = useRef<ToolStep[]>([])
  const streamProcessEntriesRef = useRef<ProcessEntry[]>([])
  const streamUserTextRef = useRef('')
  const streamSendOptionsRef = useRef<SendOptions | undefined>(undefined)
  const copyTimerRef = useRef<number>()
  const turnRef = useRef<{ id: string; turn: string }>()
  const abortRef = useRef<AbortController | null>(null)
  const restoreInputOnAbortRef = useRef(false)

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

  const groupedHistory = useMemo(() => groupConversations(filteredHistory), [filteredHistory])

  const turnAnchors = useMemo(() => {
    const anchors: Array<{ id: string; prompt: string; reply: string; createdAt?: string }> = []
    const list = messages ?? []
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i]
      if (item.role !== 'user') continue
      const imgNote = item.images?.length ? `（${item.images.length} 张图片）` : ''
      const prompt = `${item.content.replace(/\s+/g, ' ').trim().slice(0, 80)}${imgNote}`
      const next = list[i + 1]
      const reply = next?.role === 'assistant' ? summarizePreviewText(next.content, 120) : ''
      anchors.push({ id: String(item.id), prompt, reply, createdAt: item.createdAt })
    }
    if (pendingUserText) {
      const imgNote = pendingImages.length ? `（${pendingImages.length} 张图片）` : ''
      anchors.push({
        id: 'pending',
        prompt: `${pendingUserText.replace(/\s+/g, ' ').trim().slice(0, 80)}${imgNote}`,
        reply: summarizePreviewText(streamReply, 120) || '正在生成回复',
        createdAt: streamStartedAt ? new Date(streamStartedAt).toISOString() : undefined,
      })
    } else if (stoppedTurn) {
      anchors.push({
        id: 'stopped',
        prompt: stoppedTurn.userText.replace(/\s+/g, ' ').trim().slice(0, 80),
        reply: summarizePreviewText(stoppedTurn.reply, 120) || '已停止生成',
      })
    } else if (failedTurn) {
      anchors.push({
        id: 'failed',
        prompt: failedTurn.userText.replace(/\s+/g, ' ').trim().slice(0, 80),
        reply: summarizePreviewText(failedTurn.error, 120),
      })
    }
    return anchors
  }, [messages, pendingUserText, pendingImages.length, streamReply, streamStartedAt, stoppedTurn, failedTurn])

  useEffect(() => {
    setAnalysisGoal(undefined)
    setAttached(undefined)
    setReport(undefined)
    setPlan(undefined)
    setSchedulePlan(undefined)
    setMindMapPlan(undefined)
    setUtilityPlan(undefined)
    setLocalDraftNotice(null)
    setPendingDraftScope(null)
  }, [owner])

  const hasMessages = !!(transcript.data?.unpairedReceipts?.length || messages?.length || (pendingUserText && streamingConvId === currentId) || stoppedTurn || failedTurn)
  const isStreaming = pending === 'send' && streamingConvId === currentId
  const isPendingCurrent = pending === 'edit' || isStreaming

  useEffect(() => {
    autoScrollRef.current = true
    setAnalysisGoal(undefined)
    setStoppedTurn(null)
    setFailedTurn(turn => turn?.conversationId === currentId ? turn : null)
    setMentionState({ open: false, query: '', triggerStart: null })
    setAttachMenuOpen(false)
    setModelMenuOpen(false)
    setPermissionMenuOpen(false)
  }, [currentId])

  useEffect(() => {
    if (!attachMenuOpen && !modelMenuOpen && !permissionMenuOpen) return
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node
      if (attachMenuOpen && !attachMenuRef.current?.contains(target)) {
        setAttachMenuOpen(false)
      }
      if (modelMenuOpen && !modelMenuRef.current?.contains(target)) {
        setModelMenuOpen(false)
      }
      if (permissionMenuOpen && !permissionMenuRef.current?.contains(target)) {
        setPermissionMenuOpen(false)
      }
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setAttachMenuOpen(false)
        setModelMenuOpen(false)
        setPermissionMenuOpen(false)
        if (permissionMenuRef.current?.contains(document.activeElement)) {
          permissionMenuRef.current.querySelector('button')?.focus()
        }
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [attachMenuOpen, modelMenuOpen, permissionMenuOpen])

  useLayoutEffect(() => {
    const list = messageListRef.current
    if (!list) return
    if (!hasMessages) {
      list.scrollTop = 0
      setShowScrollBottom(false)
      return
    }
    if (autoScrollRef.current) {
      list.scrollTop = list.scrollHeight
      setShowScrollBottom(false)
    }
  }, [currentId, hasMessages, messages?.at(-1)?.id, pendingUserText, streamReply, streamToolSteps.length, stoppedTurn, failedTurn])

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
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
    },
    [],
  )

  function abortActiveStream(silent = true) {
    if (abortRef.current) {
      if (silent) restoreInputOnAbortRef.current = false
      abortRef.current.abort()
      abortRef.current = null
    }
  }

  function selectConversation(id: number) {
    setAttached(undefined)
    setParams({ conversation: String(id) })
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

  async function startAnalysis(config: AnalysisConfig) {
    const conversationId = currentId == null ? (await ensureNewConversation()).id : Number(currentId)
    if (owner !== useAuth.getState().user?.id) return
    const job = await createAnalysis({ ...config, conversationId })
    if (owner !== useAuth.getState().user?.id) return
    const id = String(conversationId)
    queryClient.setQueryData(['note-analysis', owner, job.id], job)
    setAnalysisGoal(undefined)
    writeComposerDraft(draftKey, '')
    setMessage('')
    setError('')
    autoScrollRef.current = true
    if (currentId == null) setParams({ conversation: id }, { replace: true })
    void queryClient.invalidateQueries({ queryKey: historyKey, exact: true })
    await queryClient.invalidateQueries({ queryKey: [...historyKey, id] })
  }

  function startConversation() {
    setAttached(undefined)
    attachments.reset()
    editFiles.reset()
    setImages([])
    setError('')
    setEditingMessageId(null)
    setStoppedTurn(null)
    setFailedTurn(null)
    setLocalDraftNotice(null)
    setPendingDraftScope(null)
    setMentionState({ open: false, query: '', triggerStart: null })
    setAttachMenuOpen(false)
    setModelMenuOpen(false)
    setPermissionMenuOpen(false)
    setDrawerOpen(false)
    setParams((prev) => {
      if (!prev.has('conversation')) return prev
      const next = new URLSearchParams(prev)
      next.delete('conversation')
      return next
    })
    textareaRef.current?.focus()
  }

  function cancelStreaming() {
    if (!abortRef.current) return
    const partialReply = streamReplyRef.current
    const partialSteps = finalizeToolSteps(streamToolStepsRef.current)
    const now = performance.now()
    const activeTools = streamProcessEntriesRef.current.filter(entry => entry.kind === 'tool' && entry.status === 'running')
    const batchStart = activeTools[0]?.startedAt
    const perToolMs = batchStart == null ? undefined : Math.max(100, Math.floor((now - batchStart) / activeTools.length))
    const partialEntries = finalizeProcessEntries(streamProcessEntriesRef.current.map(entry =>
      entry.status === 'running'
        ? { ...entry, status: 'blocked', label: `${entry.label}（已停止）`,
            durationMs: entry.kind === 'tool' ? perToolMs : undefined }
        : entry), now)
    const userText = streamUserTextRef.current
    const retryOptions = streamSendOptionsRef.current
    if (turnRef.current || partialReply.trim() || partialSteps.length > 0 || partialEntries.length > 0) {
      restoreInputOnAbortRef.current = false
      setStoppedTurn({
        userText,
        reply: partialReply,
        processEntries: partialEntries,
        retryOptions,
      })
    }
    const active = turnRef.current
    if (active) {
      void stopAssistantTurn(active.id, active.turn).then(async ({ stopping }) => {
        toast(stopping ? '已请求停止，请核对已完成的操作' : '请查看会话中的最终结果')
        await recoverConversation(active.id)
      }).catch(() => setError('无法确认停止状态，请核对会话和相关记录。'))
    }
    abortRef.current.abort()
    abortRef.current = null
    writeInflight(null)
  }

  async function send(
    overrideText?: string,
    options?: SendOptions,
  ) {
    if (!currentModelConfig) {
      toast('请先在设置中添加并启用 AI 模型', 'error')
      return
    }
    const rawImages = options?.images ?? (overrideText === undefined ? images : [])
    const activeImages = currentModelConfig.supportsVision ? rawImages : []
    if (rawImages.length > 0 && !currentModelConfig.supportsVision) {
      setError('当前模型不支持识图，请切换模型或移除图片后再发。')
      return
    }
    const input = overrideText ?? message
    if (overrideText === undefined && attachments.blocked) return
    if (messageOverflow(input)) {
      setError('正文超过 50000 字符，请缩短或转为附件。')
      return
    }
    const typedText = input.trim() ? input : ''
    const activeReferences = options?.references ?? (overrideText === undefined ? references : [])
    if (activeReferences.some(r => r.kind === 'file' && !isReadyFile(r))) {
      setError('历史记录只保存了文件名，请在输入框重新附加原文件后发送。')
      return
    }
    const hasFileRef = activeReferences.some((r) => r.kind === 'file')
    const automaticTurn = (options?.originalAuto ?? autoExecute) && !hasFileRef
    const raw = typedText || (activeImages.length > 0 ? '请帮我解析这张图片的内容。' : hasFileRef ? '请帮我解析这个文件的内容。' : '')
    if (!raw) return
    if (pending === 'send' && streamingConvId !== currentId) {
      toast('另一条对话正在回复中，请稍候')
      return
    }
    if (pending) return

    if (!USE_MOCK && overrideText === undefined && isAnalysisGoal(raw)) {
      setAnalysisGoal(raw)
      return
    }

    const recipient = JSON.stringify([currentModelConfig, activeWriter].map(item => item && [item.id, item.baseUrl, item.modelId]))
    const preview = /预览|只看方案|(?:先别|别|不用|不要|暂不|禁止|无需)(?:自动|直接|立即)?(?:存|保存|执行|改|启动|开始|提交|删除)|(?:等|待|先).{0,8}(?:确认|同意)|确认后再/.test(raw.replace(/(?:不用|无需|不要|跳过)预览/g, ''))
    const allowDevice = !preview && !options?.readOnly && useAuth.getState().user?.id === owner
    const draft = declineDraftContext(raw) ? undefined : options?.attachedDraft ?? (overrideText === undefined ? attached : undefined)
    if (draft && (draft.ownerId !== owner || !readDrafts().some(item => item.id === draft.id && item.savedAt === draft.savedAt))) {
      setError('草稿已变化，请重新选择')
      return
    }

    let draftPayload = draft ? serializeDraftSelection([draft], readDrafts().length) : options?.draftPayload
    let singleMatchedDraft = draft
    let selectedDrafts = options?.selectedDrafts
    if (options?.retryDrafts) {
      const local = readDrafts()
      const valid = options.retryDrafts.map(d => local.find(item => d.ownerId === owner && item.id === d.id && item.savedAt === d.savedAt))
      if (options.retryRecipient !== recipient || valid.some(item => !item) || declineDraftContext(raw)) {
        setError('草稿或接收模型已变化，请重新选择草稿后发送')
        return
      }
      selectedDrafts = valid.filter((item): item is Draft => !!item)
      draftPayload = serializeDraftSelection(selectedDrafts, local.length)
    }
    if (!options?.readOnly && !draft && draftPayload === undefined) {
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
          setReport(undefined)
          setPlan({ data: { scope: 'draft', action: 'list', ids: [], query: '' }, autoExecute })
        }
        return
      }
      if (decision.kind === 'local-clear') {
        if (overrideText === undefined) setMessage('')
        setError('')
        if (!decision.resolved) {
          setLocalDraftNotice({ text: '请指定要删除的草稿。若要删除全部草稿，请说「清空草稿箱」。', count: decision.count })
          return
        }
        if (decision.count === 0) {
          setLocalDraftNotice({ text: '当前浏览器的草稿箱是空的。', count: 0 })
        } else if (allowDevice && autoExecute && owner != null) {
          setPending('edit')
          try {
            const text = await runAutomaticNotePlan({ scope: 'draft', action: 'delete', ids: [], query: '', selectedDrafts: readDrafts() }, owner, queryClient)
            if (useAuth.getState().user?.id === owner) setLocalDraftNotice({ text, count: readDrafts().length })
          } finally {
            setPending(undefined)
          }
        } else {
          setLocalDraftNotice(null)
          setReport(undefined)
          setPlan({ data: { scope: 'draft', action: 'delete', ids: [], query: '', selectedDrafts: readDrafts() }, autoExecute })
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
          options: { ...options, images: activeImages, references: activeReferences },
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
          options: { ...options, images: activeImages, references: activeReferences },
        })
        return
      }
      if (decision.kind === 'send') {
        draftPayload = decision.payload
        singleMatchedDraft = decision.drafts[0]
      }
    }

    if (selectedDrafts && (!draftPayload || JSON.parse(draftPayload).items.length !== selectedDrafts.length)) {
      setError('草稿总量过大，请减少选择后重试')
      return
    }
    setLocalDraftNotice(null)
    setStoppedTurn(null)
    setFailedTurn(null)
    autoScrollRef.current = true
    restoreInputOnAbortRef.current = options?.restoreInputOnAbort ?? overrideText === undefined
    streamUserTextRef.current = raw
    const retrySelection = singleMatchedDraft ? [singleMatchedDraft] : selectedDrafts
    const turnId = crypto.randomUUID()
    const retryOptions: SendOptions = {
      images: activeImages, references: activeReferences, readOnly: options?.readOnly,
      resumeFrom: turnId, originalAuto: automaticTurn,
      retryDrafts: retrySelection?.map(({ id, ownerId, savedAt }) => ({ id, ownerId, savedAt })),
      retryRecipient: retrySelection ? recipient : undefined,
    }
    streamSendOptionsRef.current = retryOptions
    streamReplyRef.current = ''
    streamToolStepsRef.current = []
    streamProcessEntriesRef.current = []

    const controller = new AbortController()
    abortRef.current = controller

    setPending('send')
    setPendingUserText(raw)
    setPendingReferences(activeReferences)
    setPendingImages(activeImages)
    setStreamStatus('正在连接助手')
    setStreamReply('')
    setStreamProcessExpanded(false)
    setStreamStartedAt(Date.now())
    setStreamToolSteps([])
    setStreamProcessEntries([])
    setMentionState({ open: false, query: '', triggerStart: null })
    if (overrideText === undefined) {
      attachments.setBudgetError('')
      setMessage('')
      setReferences([])
      setImages([])
    }
    setEditingMessageId(null)
    setError('')

    let id = currentId
    try {
      if (id == null) {
        id = String((await ensureNewConversation()).id)
        setParams({ conversation: id }, { replace: true })
      }
      if (controller.signal.aborted) return
      turnRef.current = { id, turn: turnId }
      conversationModel.remember(id, activeWriter ? { orchestration: true } : { model: currentModelConfig.id })
      setStreamingConvId(id)
      const key = [...historyKey, id]
      writeInflight({ convId: id, turnId, startedAt: Date.now() })
      let streamError = ''

      let automaticWork: Promise<void> | undefined

      await streamConversationMessage(
        id,
        { message: raw, turnId, readOnly: options?.readOnly, resumeFrom: options?.resumeFrom,
          model: currentModelConfig.id,
          outputModel: activeWriter?.id,
          thinkingEffort: currentModelConfig.supportsThinking ? thinkingEffort : undefined,
          deepThinking: currentModelConfig.supportsThinking && (thinkingEffort === 'medium' || thinkingEffort === 'high'),
          autoExecute: allowDevice && automaticTurn,
          draftEntryIds: [...new Set(readDrafts().flatMap(item => item.at === null ? [] : [item.at]))],
          references: activeReferences.length > 0 ? activeReferences : undefined,
          images: activeImages.length > 0
            ? activeImages.map(({ source, name, dataUrl }) => source ? { source } : { name, dataUrl })
            : undefined,
          draft: draftPayload },
        {
          onReasoning(chunk) {
            const previous = streamProcessEntriesRef.current
            const last = previous.at(-1)
            const now = performance.now()
            const entries: ProcessEntry[] = last?.kind === 'reasoning' && last.thinking != null && last.durationMs == null
              ? [...previous.slice(0, -1), { ...last, thinking: last.thinking + chunk }]
              : [...finalizeProcessEntries(previous, now), {
                  id: `reasoning-${previous.length}`, kind: 'reasoning', thinking: chunk, startedAt: now,
                }]
            streamProcessEntriesRef.current = entries
            setStreamProcessEntries(entries)
          },
          onReasoningEnd(durationMs) {
            const entries = finalizeProcessEntries(streamProcessEntriesRef.current, performance.now(), durationMs)
            streamProcessEntriesRef.current = entries
            setStreamProcessEntries(entries)
          },
          onProcess(step) {
            const now = performance.now()
            const previous = streamProcessEntriesRef.current
            const index = step.status === 'running' ? -1 : previous.findIndex(entry =>
              entry.status === 'running' && entry.kind === step.kind && entry.tool === step.tool)
            const next = [...previous]
            if (index >= 0) {
              next[index] = { ...step, id: previous[index].id }
            } else {
              next.push({ ...step, id: `process-${next.length}`, startedAt: now })
            }
            streamProcessEntriesRef.current = next
            setStreamProcessEntries(next)
            setStreamStatus(processStatusText(step))
          },
          onStatus(text, tool) {
            setStreamStatus(text)
            const now = performance.now()
            const finished = finalizeProcessEntries(streamProcessEntriesRef.current, now)
            if (tool) {
              const nextSteps: ToolStep[] = [
                ...finalizeToolSteps(streamToolStepsRef.current, now),
                {
                  id: `${tool}-${now}-${streamToolStepsRef.current.length}`,
                  tool,
                  label: text,
                  status: 'running',
                  startedAt: now,
                },
              ]
              streamToolStepsRef.current = nextSteps
              setStreamToolSteps(nextSteps)
              const nextEntries: ProcessEntry[] = [
                ...finished,
                {
                  id: `tool-${tool}-${now}-${streamProcessEntriesRef.current.length}`,
                  kind: 'tool',
                  tool,
                  label: text,
                  status: 'running',
                  startedAt: now,
                },
              ]
              streamProcessEntriesRef.current = nextEntries
              setStreamProcessEntries(nextEntries)
            } else {
              streamProcessEntriesRef.current = finished
              setStreamProcessEntries(finished)
            }
          },
          onResetReply() {
            streamReplyRef.current = ''
            setStreamReply('')
            setStreamProcessExpanded(false)
          },
          onDelta(chunk) {
            const firstDelta = !streamReplyRef.current
            if (firstDelta) {
              const now = performance.now()
              if (streamToolStepsRef.current.length > 0) {
                const doneSteps = finalizeToolSteps(streamToolStepsRef.current, now)
                streamToolStepsRef.current = doneSteps
                setStreamToolSteps(doneSteps)
              }
              if (streamProcessEntriesRef.current.length > 0) {
                const doneEntries = finalizeProcessEntries(streamProcessEntriesRef.current, now)
                streamProcessEntriesRef.current = doneEntries
                setStreamProcessEntries(doneEntries)
                if (firstDelta) setStreamProcessExpanded(false)
              }
            }
            streamReplyRef.current += chunk
            setStreamReply((prev) => prev + chunk)
          },
          onDone(turn) {
            writeInflight(null)
            const finalSteps = finalizeToolSteps(streamToolStepsRef.current)
            const finalEntries = finalizeProcessEntries(streamProcessEntriesRef.current)
            const lastMsg = turn.messages.at(-1)
            const device = allowDevice && useAuth.getState().user?.id === owner
            const automatic = device && automaticTurn && owner != null && lastMsg?.role === 'assistant'
            if (lastMsg?.role === 'assistant') {
              setPartialTurn(turn.resumable ? {
                id: lastMsg.id, text: raw, options: retryOptions,
                label: turn.resumeKind === 'review' ? '重新审查原稿' : turn.resumeKind === 'continue' ? '继续生成' : '继续未完成阶段',
              } : undefined)
              if (finalSteps.length > 0 && (!lastMsg.toolSteps || lastMsg.toolSteps.length === 0)) {
                setMessageToolSteps((prev) => ({ ...prev, [lastMsg.id]: finalSteps }))
              }
              if (finalEntries.length > 0 && (!lastMsg.processSteps || lastMsg.processSteps.length === 0)) {
                setMessageProcessEntries((prev) => ({ ...prev, [lastMsg.id]: finalEntries }))
              }
            }
            const notePlan = turn.notePlan && {
              ...turn.notePlan,
              attached: singleMatchedDraft && turn.notePlan.scope === 'draft' ? singleMatchedDraft : undefined,
              selectedDrafts: turn.notePlan.scope === 'draft' ? selectedDrafts : undefined,
            }
            const autoSchedule = automatic && automaticScheduleAction(turn.schedulePlan)
            const autoMap = automatic && automaticMindMapAction(turn.mindMapPlan)
            const autoUtility = automatic && automaticUtilityAction(turn.utilityPlan)
            const autoNote = automatic && automaticNoteAction(notePlan)
            const record = async (status: ClientStatus) => {
              if (!lastMsg || !id || useAuth.getState().user?.id !== owner) return
              try {
                const receipt = await reportClientResult(id, lastMsg.id, status)
                queryClient.setQueryData<Transcript>(key, previous => previous && ({
                  ...previous, messages: previous.messages.map(m => m.id === lastMsg.id ? { ...m, ...receipt, clientPending: false } : m),
                }))
              } catch {
                toast('本机回执未同步，请核对原设备，避免重复操作。', 'error')
              }
            }
            let reported = false
            setReport(lastMsg?.clientResult ? () => (status: ClientStatus) => {
              if (reported && status === 'cancelled') return
              reported = true
              void record(status)
            } : undefined)
            if (device && notePlan && !autoNote) {
              setPlan({ data: notePlan, autoExecute: automaticTurn })
            }
            if (device && turn.schedulePlan && !autoSchedule) {
              setSchedulePlan({ data: turn.schedulePlan, autoExecute: automaticTurn })
            }
            if (lastMsg?.scheduleChanges?.status === 'applied' && lastMsg.scheduleChanges.writeKind === 'papers') {
              void queryClient.invalidateQueries({ queryKey: [...practicePapersKey, owner] })
              void queryClient.invalidateQueries({ queryKey: ['practice-paper-detail', owner] })
            } else if (lastMsg?.scheduleChanges?.status === 'applied' && lastMsg.scheduleChanges.writeKind === 'notes') {
              void queryClient.invalidateQueries({ queryKey: ['diary', owner] })
            } else if (turn.scheduleMutated || lastMsg?.scheduleChanges?.status === 'applied') {
              void queryClient.invalidateQueries({ queryKey: ['schedule', owner] })
            }
            if (lastMsg?.scheduleChanges?.creation && lastMsg.scheduleChanges.status === 'applied') {
              void queryClient.invalidateQueries({ queryKey: ['diary', owner] })
              void queryClient.invalidateQueries({ queryKey: ['mind-maps', owner] })
            }
            if (lastMsg?.noteEdit?.status === 'applied' || lastMsg?.renamePlan?.status === 'applied') {
              void queryClient.invalidateQueries({ queryKey: ['diary', owner] })
            }
            if (lastMsg?.renamePlan?.status === 'applied') {
              void queryClient.invalidateQueries({ queryKey: ['mind-maps', owner] })
              void queryClient.invalidateQueries({ queryKey: ['mind-map', owner] })
            }
            if (device && turn.mindMapPlan && !autoMap) {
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
            if (device && turn.utilityPlan) {
              const up = turn.utilityPlan
              if (up.action === 'start_timer') {
                const max = up.mode === 'break' ? MAX_BREAK_MINUTES : MAX_FOCUS_MINUTES
                const invalid = up.minutes != null && (!Number.isInteger(up.minutes) || up.minutes < 1 || up.minutes > max)
                automaticWork = record(invalid ? 'duration' : startSession(up) ? 'started' : 'busy')
              } else if (up.action === 'pause_timer') {
                automaticWork = record(pauseTimer() ? 'paused' : 'inactive')
              } else if (up.action === 'resume_timer') {
                automaticWork = record(resumeTimer() ? 'resumed' : 'running')
              } else if (!autoUtility) {
                setUtilityPlan(up)
              }
            }
            if (attached && overrideText === undefined) setAttached(undefined)
            const fallbackCreatedAt = new Date().toISOString()
            const stampedMessages = turn.messages.map((m) => {
              const stamped = m.createdAt ? m : { ...m, createdAt: fallbackCreatedAt }
              return m.role === 'user' && activeReferences.some(ref => ref.kind === 'file')
                ? { ...stamped, references: activeReferences }
                : stamped
            })
            queryClient.setQueryData<Transcript>(key, (previous) => {
              if (!previous) return { conversation: turn.conversation, messages: stampedMessages }
              return {
                hasMore: previous.hasMore,
                conversation: turn.conversation,
                messages: [...previous.messages.filter((item) => item.id < stampedMessages[0].id), ...stampedMessages],
              }
            })
            void queryClient.invalidateQueries({ queryKey: historyKey, exact: true })
            if (automatic && (autoSchedule || autoMap || autoUtility || autoNote) && !automaticWork) {
              setAutomaticResults(prev => ({ ...prev, [lastMsg.id]: '正在自动执行…' }))
              automaticWork = (async () => {
                const messages: string[] = []
                let receipt: ClientStatus = 'failed'
                const collect = (status: ClientStatus) => { receipt = status }
                if (autoSchedule || autoMap || autoUtility) {
                  const result = await runAutomaticActions(turn, owner, queryClient, controller.signal, {
                    endTimer: async () => {
                      if (!timerActive || saving) throw new Error('没有可结束的计时')
                      await endTimer()
                    },
                  }, collect)
                  if (result) messages.push(result)
                }
                if (autoNote && notePlan) {
                  messages.push(await runAutomaticNotePlan(notePlan, owner, queryClient, controller.signal, collect))
                }
                if (messages.length && useAuth.getState().user?.id === owner) {
                  setAutomaticResults(prev => ({ ...prev, [lastMsg.id]: messages.join(' ') }))
                  await record(receipt)
                }
              })()
            }
          },
          onError(msg) {
            writeInflight(null)
            streamError = msg
          },
        },
        controller.signal,
      )
      await automaticWork

      if (streamError) {
        const recovered = await recoverConversation(id)
        if (useAuth.getState().user?.id !== owner) return
        if (recovered?.messages.at(-1)?.turnId === turnId) return
        if (/上下文|转为?附件|预算/.test(streamError)) {
          if (useAuth.getState().user?.id === owner && (options?.editingId != null || overrideText === undefined || options?.restoreInputOnAbort)) {
            setBudgetDraft({ key: composerDraftKey(owner, id), reason: streamError, text: input,
              references: activeReferences, images: activeImages, editingId: options?.editingId })
          }
          if (!streamReplyRef.current.trim()) return
        }
        setFailedTurn({ conversationId: id, userText: raw, reply: streamReplyRef.current, error: streamError, options: retryOptions })
      }
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') {
        if (restoreInputOnAbortRef.current) {
          setMessage((next) => next || raw)
          setReferences((next) => next.length > 0 ? next : activeReferences)
          setImages((next) => next.length > 0 ? next : activeImages)
        }
      } else if (id != null) {
        const recovered = await recoverConversation(id)
        if (useAuth.getState().user?.id !== owner) return
        const last = recovered?.messages.at(-1)
        if (last?.turnId === turnId) {
          writeInflight(null)
        } else {
          const reason = failure instanceof Error ? failure.message : '连接中断'
          setFailedTurn({ conversationId: id, userText: raw, reply: streamReplyRef.current,
            error: reason + '。重试前将核对本轮回执。', options: retryOptions })
        }
      } else {
        const errMsg = failure instanceof Error ? failure.message : '发送失败，请重试'
        setFailedTurn({ conversationId: id, userText: raw, error: errMsg, options: retryOptions })
      }
    } finally {
      turnRef.current = undefined
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setPending(undefined)
      setStreamingConvId(null)
      setPendingUserText('')
      setPendingReferences([])
      setPendingImages([])
      setStreamStatus('')
      setStreamReply('')
      setStreamStartedAt(null)
      setStreamToolSteps([])
      setStreamProcessEntries([])
    }
  }

  async function recoverConversation(id: string, target?: number) {
    if (useAuth.getState().user?.id !== owner) return
    const fresh = await getConversation(id, target == null ? undefined : target + 1).catch(() => undefined)
    if (!fresh || useAuth.getState().user?.id !== owner) return
    queryClient.setQueryData<Transcript>([...historyKey, id], previous => {
      if (!previous || target == null) return fresh
      const current = fresh.messages.find(m => m.id === target)
      if (!current) return previous
      return { ...previous, messages: previous.messages.map(m => m.id === target ? current : m) }
    })
    void queryClient.invalidateQueries({ queryKey: historyKey, exact: true })
    for (const key of ['diary', 'mind-maps', 'mind-map', 'schedule', 'practice-paper-detail', 'focus', 'fortune']) {
      void queryClient.invalidateQueries({ queryKey: [key, owner] })
    }
    void queryClient.invalidateQueries({ queryKey: [...practicePapersKey, owner] })
    return fresh
  }

  async function checkAction(id: string, messageId: number, failure: unknown) {
    const fresh = await recoverConversation(id, messageId)
    const item = fresh?.messages.find(message => message.id === messageId)
    const status = item?.noteEdit?.status ?? item?.renamePlan?.status ?? item?.scheduleChanges?.status
    if (status === 'applied' || status === 'cancelled' || (item?.noteId && !status)) return ''
    const reason = failure instanceof Error ? failure.message : '未收到确认结果'
    return reason + '。请先核对最新记录，避免重复提交。'
  }

  async function handleEditAction(edit:
    | { kind: 'note'; id: number; action: 'confirm' | 'cancel' }
    | { kind: 'rename'; id: number; action: TitleRenameAction; revision: number }
    | { kind: 'schedule'; id: number; action: ScheduleChangeAction; revision: number },
  ) {
    if (pending || currentId == null) return
    setError('')
    setPending('edit')
    try {
      let updated = edit.kind === 'note'
        ? await updateNoteEdit(currentId, edit.id, edit.action)
        : edit.kind === 'rename'
          ? await updateTitleRename(currentId, edit.id, edit.action, edit.revision)
          : await updateScheduleChanges(currentId, edit.id, edit.action, edit.revision)
      let applied = edit.action === 'confirm'
      if (autoExecute && useAuth.getState().user?.id === owner) {
        if (edit.kind === 'rename' && edit.action === 'retry' && updated.renamePlan?.retry?.length) {
          updated = await updateTitleRename(currentId, edit.id, 'confirm', updated.renamePlan.revision)
          applied = true
        } else if (edit.kind === 'schedule' && (edit.action === 'retry' || edit.action === 'reduce-note-tags') &&
            updated.scheduleChanges && (updated.scheduleChanges.status === 'pending' || updated.scheduleChanges.retry?.length)) {
          updated = await updateScheduleChanges(currentId, edit.id, 'confirm', updated.scheduleChanges.revision)
          applied = true
        }
      }
      queryClient.setQueryData<Transcript>(transcriptKey, (previous) =>
        previous
          ? {
              ...previous,
              messages: previous.messages.map((item) => (item.id === updated.id ? { ...item, ...updated, processSteps: item.processSteps } : item)),
            }
          : previous,
      )
      const renameApplied = applied && updated.renamePlan?.status === 'applied' && !updated.renamePlan.retry
      if (updated.noteEdit?.status === 'applied' || renameApplied) {
        void queryClient.invalidateQueries({ queryKey: ['diary', owner] })
      }
      if (renameApplied) {
        void queryClient.invalidateQueries({ queryKey: ['mind-maps', owner] })
        void queryClient.invalidateQueries({ queryKey: ['mind-map', owner] })
      }
      if (applied && updated.scheduleChanges?.status === 'applied' && !updated.scheduleChanges.retry) {
        const { writeKind } = updated.scheduleChanges
        if (writeKind === 'papers') {
          void queryClient.invalidateQueries({ queryKey: [...practicePapersKey, owner] })
          void queryClient.invalidateQueries({ queryKey: ['practice-paper-detail', owner] })
        } else if (writeKind === 'notes') {
          void queryClient.invalidateQueries({ queryKey: ['diary', owner] })
        } else {
          void queryClient.invalidateQueries({ queryKey: ['schedule', owner] })
        }
        if (updated.scheduleChanges.creation) {
          void queryClient.invalidateQueries({ queryKey: [...practicePapersKey, owner] })
          void queryClient.invalidateQueries({ queryKey: ['diary', owner] })
          void queryClient.invalidateQueries({ queryKey: ['mind-maps', owner] })
        }
      }
    } catch (failure) {
      const notice = await checkAction(currentId, edit.id, failure)
      if (useAuth.getState().user?.id === owner) setError(notice)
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
          void queryClient.invalidateQueries({ queryKey: historyKey, exact: true })
          toast('已删除对话', 'ok')
        } catch (failure) {
          toast(failure instanceof Error ? failure.message : '删除失败，请重试', 'error')
        }
      },
    })
  }

  function handleRegenerate(assistantIndex: number) {
    if (!messages || pending) return
    for (let i = assistantIndex - 1; i >= 0; i -= 1) {
      const item = messages[i]
      if (item.role === 'user') {
        void send(item.content, {
          readOnly: true,
          restoreInputOnAbort: false,
          references: item.references,
          images: item.images?.map((image, index) => referenceMessageImage(image, item.id, index)),
        })
        return
      }
    }
  }

  async function loadEarlier() {
    if (loadingEarlier || !currentId || !messages?.length) return
    setLoadingEarlier(true)
    const before = messages[0].id
    try {
      const page = await getConversation(currentId, before)
      if (useAuth.getState().user?.id !== owner) return
      autoScrollRef.current = false
      queryClient.setQueryData<Transcript>(transcriptKey, previous =>
        previous?.messages[0]?.id === before
          ? { ...previous, hasMore: page.hasMore, messages: [...page.messages, ...previous.messages] }
          : previous)
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : '加载历史失败', 'error')
    } finally {
      setLoadingEarlier(false)
    }
  }

  function syncActiveTurn() {
    const el = messageListRef.current
    if (!el) return
    const nodes = Array.from(el.querySelectorAll<HTMLElement>('[data-turn-anchor]'))
    if (nodes.length === 0) return
    const threshold = el.getBoundingClientRect().top + 72
    let current = nodes[0].dataset.turnAnchor ?? ''
    for (const node of nodes) {
      if (node.getBoundingClientRect().top <= threshold) {
        current = node.dataset.turnAnchor ?? current
      } else {
        break
      }
    }
    setActiveTurnId(current)
  }

  function jumpToTurn(anchorId: string) {
    const el = messageListRef.current
    if (!el) return
    const target = el.querySelector<HTMLElement>(`[data-turn-anchor="${anchorId}"]`)
    if (!target) return
    autoScrollRef.current = false
    const nextTop = Math.max(0, el.scrollTop + (target.getBoundingClientRect().top - el.getBoundingClientRect().top) - 12)
    el.scrollTo({ top: nextTop, behavior: 'smooth' })
    setActiveTurnId(anchorId)
  }

  useEffect(() => {
    syncActiveTurn()
  }, [currentId, turnAnchors.length, hasMessages])

  function handleFeedScroll() {
    const el = messageListRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    if (distance > 80) {
      autoScrollRef.current = false
      setShowScrollBottom(true)
    } else if (distance <= 40) {
      autoScrollRef.current = true
      setShowScrollBottom(false)
    }
    syncActiveTurn()
  }

  function scrollToBottom() {
    autoScrollRef.current = true
    setShowScrollBottom(false)
    const el = messageListRef.current
    if (el) el.scrollTop = el.scrollHeight
  }

  function toggleHistoryPane() {
    if (window.innerWidth < 1024) {
      setDrawerOpen((open) => !open)
    } else {
      setSidebarOpen((open) => !open)
    }
  }

  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    const wasAtBottom = autoScrollRef.current
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 144) + 'px'
    if (wasAtBottom && messageListRef.current) {
      messageListRef.current.scrollTop = messageListRef.current.scrollHeight
      setShowScrollBottom(false)
    }
  }, [message, sidebarOpen, images.length, references.length, attached])

  function handleComposerChange(nextValue: string, selectionStart: number | null) {
    setMessage(nextValue)
    if (selectionStart == null) return
    const beforeCaret = nextValue.slice(0, selectionStart)
    const match = /(?:^|\s)@([^\s@]{0,24})$/.exec(beforeCaret)
    if (match) {
      const triggerStart = beforeCaret.length - match[1].length - 1
      setMentionState({ open: true, query: match[1], triggerStart })
    } else if (mentionState.open && mentionState.triggerStart != null) {
      setMentionState({ open: false, query: '', triggerStart: null })
    }
  }

  function handleSelectReference(ref: ChatReference) {
    const exists = references.some((item) => item.kind === ref.kind && item.id === ref.id)
    const isTrigger = mentionState.triggerStart != null
    if (exists && !isTrigger) {
      setReferences((prev) => prev.filter((item) => !(item.kind === ref.kind && item.id === ref.id)))
      return
    }
    if (!exists && references.length >= MAX_REFERENCES) {
      toast(`单轮最多引用 ${MAX_REFERENCES} 项资料或文件`, 'error')
      if (isTrigger) setMentionState({ open: false, query: '', triggerStart: null })
      return
    }
    if (!exists) {
      setReferences((prev) => [...prev, ref])
    }
    if (isTrigger) {
      const before = message.slice(0, mentionState.triggerStart!)
      const after = message.slice(mentionState.triggerStart! + 1 + mentionState.query.length)
      const next = `${before}@${ref.title} ${after.replace(/^\s+/, '')}`
      setMessage(next)
      setMentionState({ open: false, query: '', triggerStart: null })
      requestAnimationFrame(() => textareaRef.current?.focus())
    }
  }

  async function addImageFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList).filter((f) => f.type.startsWith('image/'))
    if (incoming.length === 0) return
    if (!currentModelConfig?.supportsVision) {
      toast(`当前模型不支持图片视觉理解，请切换支持视觉的模型`, 'error')
      return
    }
    const remaining = MAX_IMAGES - images.length
    if (remaining <= 0) {
      toast(`单轮最多上传 ${MAX_IMAGES} 张图片`, 'error')
      return
    }
    const batch = incoming.slice(0, remaining)
    try {
      const compressed = await Promise.all(batch.map((file) => compressImageFile(file)))
      setImages((prev) => [...prev, ...compressed].slice(0, MAX_IMAGES))
      if (incoming.length > remaining) {
        toast(`已截取前 ${MAX_IMAGES} 张图片`, 'ok')
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '图片处理失败', 'error')
    }
  }

  const composerDisabled = (!!pending && !isStreaming) || (currentId != null && !transcript.data && !USE_MOCK)

  const statusText = error || (USE_MOCK && !isStreaming ? '本地演示模式' : '')
  const showComposerBelow = Boolean(statusText)

  const composerNode = (
    <>
      <div className={`bs-input-shell ${styles.composerBox}`}>
        <MentionPopover
          open={mentionState.open}
          owner={owner}
          query={mentionState.query}
          triggerMode={mentionState.triggerStart != null}
          selected={references}
          maxReferences={MAX_REFERENCES}
          onSelect={handleSelectReference}
          onClose={() => setMentionState({ open: false, query: '', triggerStart: null })}
        />
        {localDraftNotice && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]" role="status">
            <span className="min-w-0 break-words">{localDraftNotice.text}</span>
            <div className="flex items-center gap-2 shrink-0">
              {localDraftNotice.count > 0 && (
                <button type="button" className={styles.textAction} onClick={() => { setReport(undefined); setPlan({ data: { scope: 'draft', action: 'list', ids: [], query: '' }, autoExecute }) }}>查看草稿</button>
              )}
              <button type="button" className={styles.textAction} onClick={() => setLocalDraftNotice(null)}>关闭</button>
            </div>
          </div>
        )}
        {attached && (
          <button type="button" className="bh-btn bh-btn-ghost max-w-full" disabled={!!pending} onClick={() => setAttached(undefined)}>
            <span className="truncate">本轮将发送草稿《{attached.title || '无标题'}》给模型 · 移除 ×</span>
          </button>
        )}
        {(references.length > 0 || images.length > 0) && (
          <div className={`${styles.attachmentStrip} ${attachmentStyles.strip}`} aria-label="已添加的附件与引用">
            {[
              ...references.map((item) => ({ kind: 'ref' as const, item, order: attachOrder(item) })),
              ...images.map((item, idx) => ({ kind: 'img' as const, item, idx, order: attachOrder(item) })),
            ]
              .sort((a, b) => a.order - b.order)
              .map((entry) =>
                entry.kind === 'ref' ? (
                  <ReferenceChips
                    key={`ref-${entry.item.kind}-${entry.item.id}`}
                    items={[entry.item]}
                    onRemove={attachments.onRemove}
                    onRestore={attachments.onRestore}
                  />
                ) : (
                  <ImageAttachments
                    key={`img-${entry.idx}`}
                    images={[entry.item]}
                    onRemove={() => setImages((prev) => prev.filter((_, i) => i !== entry.idx))}
                    onPreview={(img) => setPreviewImage(img)}
                  />
                ),
              )}
          </div>
        )}
        {images.length > 0 && currentModelConfig && !currentModelConfig.supportsVision && (
          <div className={styles.visionDowngradeBanner} role="status">
            当前模型「{currentModelConfig.name}」不支持视觉识别，发送时将忽略图片并仅提交文字。
          </div>
        )}
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) void addImageFiles(e.target.files)
            e.target.value = ''
          }}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_FILE_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) {
              const files = Array.from(e.target.files)
              void addImageFiles(files)
              attachments.enqueue(files.filter(file => !file.type.startsWith('image/')))
            }
            e.target.value = ''
          }}
        />
        {attachments.controls}
        <textarea
          ref={textareaRef}
          className={styles.composerInput}
          rows={1}
          aria-label="消息"
          aria-describedby={statusText ? 'assistant-status' : undefined}
          aria-invalid={attachments.overflow > 0}
          placeholder={`向 ${name} 提问，输入 @ 引用资料，或上传图片/文件…`}
          value={message}
          disabled={composerDisabled}
          onChange={(e) => handleComposerChange(e.target.value, e.target.selectionStart)}
          onPaste={(e) => {
            attachments.onPaste(e)
            if (e.defaultPrevented || e.clipboardData.getData('text/plain')) return
            const files = e.clipboardData?.files
            if (files && Array.from(files).some((f) => f.type.startsWith('image/'))) {
              e.preventDefault()
              void addImageFiles(files)
            }
          }}
          onKeyDown={(event) => {
            if (mentionState.open && event.key === 'Escape') {
              event.preventDefault()
              setMentionState({ open: false, query: '', triggerStart: null })
              return
            }
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !pending && !mentionState.open) {
              event.preventDefault()
              void send()
            }
          }}
        />
        <div className={styles.composerFooter}>
          <div className={styles.composerToolsLeft}>
            <div ref={attachMenuRef} className={styles.menuAnchor}>
              <button
                type="button"
                className={styles.composerPlusBtn}
                aria-label="添加图片或引用资料"
                aria-expanded={attachMenuOpen}
                aria-haspopup="menu"
                title="添加图片或引用资料"
                disabled={composerDisabled}
                onClick={() => {
                  setModelMenuOpen(false)
                  setPermissionMenuOpen(false)
                  setAttachMenuOpen((open) => !open)
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
              </button>
              {attachMenuOpen && (
                <div className={styles.composerMenu} role="menu" aria-label="添加附件或引用">
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.composerMenuItem}
                    disabled={!currentModelConfig?.supportsVision}
                    onClick={() => {
                      setAttachMenuOpen(false)
                      if (!currentModelConfig?.supportsVision) {
                        toast(`当前模型不支持图片视觉理解`, 'error')
                        return
                      }
                      imageInputRef.current?.click()
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
                      <circle cx="9" cy="9" r="2" />
                      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
                    </svg>
                    <span className={styles.composerMenuTitle}>上传图片</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.composerMenuItem}
                    onClick={() => {
                      setAttachMenuOpen(false)
                      fileInputRef.current?.click()
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                      <polyline points="14 2 14 8 20 8" />
                    </svg>
                    <span className={styles.composerMenuTitle}>上传文件</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.composerMenuItem}
                    onClick={() => {
                      setAttachMenuOpen(false)
                      setMentionState((prev) =>
                        prev.open ? { open: false, query: '', triggerStart: null } : { open: true, query: '', triggerStart: null },
                      )
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="4" />
                      <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
                    </svg>
                    <span className={styles.composerMenuTitle}>引用资料</span>
                  </button>
                  {!USE_MOCK && <button type="button" role="menuitem" className={styles.composerMenuItem} disabled={!!pending}
                    onClick={() => {
                      setAttachMenuOpen(false)
                      if (!currentModelConfig) toast('请先在设置中添加并启用 AI 模型', 'error')
                      else setAnalysisGoal(message.trim() ? message : '逐篇阅读全部笔记，按学科整理知识点、疑问与错误。')
                    }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <rect x="4" y="3" width="16" height="18" rx="2" />
                      <path d="M8 8h8M8 12h8M8 16h5" />
                    </svg>
                    <span className={styles.composerMenuTitle}>全量分析笔记</span>
                  </button>}
                </div>
              )}
            </div>
            <div ref={permissionMenuRef} className={styles.menuAnchor}>
              <button type="button" className={`${styles.composerToolBtn} ${styles.permissionButton}`}
                aria-expanded={permissionMenuOpen} aria-controls="assistant-permissions"
                data-automatic={autoExecute} disabled={owner == null}
                onClick={() => {
                  setAttachMenuOpen(false)
                  setModelMenuOpen(false)
                  setPermissionMenuOpen(open => !open)
                }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3l7 3v5c0 4.5-2.6 7.5-7 10-4.4-2.5-7-5.5-7-10V6z" />
                  {autoExecute ? <path d="M12 8v4m0 4h.01" /> : <path d="m9 12 2 2 4-4" />}
                </svg>
                {autoExecute ? '自动执行' : '默认权限'}
                <svg className={styles.permissionChevron} width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              {permissionMenuOpen && (
                <div id="assistant-permissions" className={`${styles.composerMenu} ${styles.permissionMenu}`}>
                  <p>{autoExecute
                    ? '助手操作会直接执行，包括删除和批量改动。需要本机文件时，选择文件后直接执行。'
                    : '需要确认的操作会先请你确认。'}</p>
                  <label className={styles.autoExecuteToggle}>
                    自动执行
                    <input type="checkbox" role="switch" checked={autoExecute}
                      onChange={event => setAutoExecute(event.target.checked)} />
                    <span className={styles.autoExecuteTrack} aria-hidden="true" />
                  </label>
                </div>
              )}
            </div>
          </div>
          <div className={styles.composerToolsRight}>
            <AssistantModelMenu
              containerRef={modelMenuRef}
              models={availableModels}
              model={currentModelConfig?.id}
              orchestration={orchestrationAvailable ? {
                active: Boolean(activeWriter), plannerName: planner.name, select: () => conversationModel.select({ orchestration: true }),
              } : undefined}
              thinkingEffort={thinkingEffort}
              open={modelMenuOpen}
              onToggle={() => {
                setAttachMenuOpen(false)
                setPermissionMenuOpen(false)
                setModelMenuOpen((open) => !open)
              }}
              onSelectModel={id => conversationModel.select({ model: id })}
              onSelectThinkingEffort={setThinkingEffort}
            />
            <button
              type="button"
              className={`bh-btn bh-btn-grape ${styles.sendBtn}`}
              aria-label={isStreaming ? '停止生成' : '发送消息'}
              title={isStreaming ? '停止' : '发送'}
              disabled={!isStreaming && (composerDisabled || attachments.blocked || !currentModelConfig || (!message.trim() && images.length === 0 && !references.some((r) => r.kind === 'file')))}
              onClick={() => (isStreaming ? cancelStreaming() : void send())}
            >
              {isStreaming ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                </svg>
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 19V5" />
                  <path d="m5 12 7-7 7 7" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </div>
      {showComposerBelow && (
        <div className={styles.composerBelow}>
          <p id="assistant-status" className={styles.composerStatus} role={error ? 'alert' : 'status'}>
            {statusText}
          </p>
        </div>
      )}
    </>
  )

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div ref={contentRef} className={`app-page-content ${styles.pageContent}`}>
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
              onClick={startConversation}
            >
              <span aria-hidden="true">＋</span>
              <span>新建对话</span>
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

          <div className={styles.historyListWrap}>
            {history.isError && (
              <p className={styles.historyError} role="alert">
                {history.error instanceof Error ? history.error.message : '会话历史加载失败'}
              </p>
            )}
            {filteredHistory.length > 0 ? (
              groupedHistory.map((group) => (
                <div key={group.label} className={styles.sidebarGroup}>
                  <div className={styles.sidebarGroupHead}>
                    <span>{group.label}</span>
                  </div>
                  <ul className={styles.manageList}>
                    {group.items.map((item) => {
                      const isActive = String(item.id) === currentId
                      return (
                        <li key={item.id} className={styles.historyRow} data-active={isActive ? 'true' : 'false'}>
                          <button
                            type="button"
                            className={styles.historyItemBtn}
                            aria-current={isActive ? 'true' : undefined}
                            onClick={() => selectConversation(item.id)}
                          >
                            <span className={styles.manageItemTitle} title={item.title}>{item.title}</span>
                          </button>
                          <div className={styles.historyRowActions}>
                            <button
                              type="button"
                              className={iconStyles.button}
                              aria-label={`重命名「${item.title}」`}
                              title="重命名"
                              onClick={() => openRenameModal(item)}
                            >
                              <EditIcon />
                            </button>
                            <DeleteIconButton aria-label={`删除「${item.title}」`} title="删除对话" onClick={() => confirmDeleteSingle(item)} />
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))
            ) : !history.isLoading && !history.isError ? (
              <p className={styles.historyEmpty}>{searchQuery.trim() ? '无匹配对话' : '暂无历史对话'}</p>
            ) : null}
          </div>
          <div className={styles.sidebarFooter}>
            <Link to="/settings#ai-models" className={styles.settingsLink}>
              <NavigationIcon icon={settingsIcon} />
              设置
            </Link>
          </div>
        </aside>

        <section ref={stageRef} className={styles.stage} aria-label="助手对话">
          <header className={styles.stageHeader}>
            <button
              type="button"
              className={styles.floatToggleBtn}
              onClick={toggleHistoryPane}
              aria-label="切换会话历史栏"
              title="切换会话历史栏"
            >
              <svg
                width="16"
                height="16"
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
            </button>
            {hasMessages && (
              <>
                <span className={styles.floatTitle}>{currentConversation?.title || `${name} · 新对话`}</span>
                {currentConversation && (
                  <button
                    type="button"
                    className={iconStyles.button}
                    title="重命名对话"
                    aria-label="重命名对话"
                    onClick={() => openRenameModal(currentConversation)}
                  >
                    <EditIcon />
                  </button>
                )}
              </>
            )}
          </header>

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
            <>
              <div
                className={styles.feed}
                ref={messageListRef}
                onScroll={handleFeedScroll}
                role="log"
                aria-label="对话消息"
                tabIndex={0}
              >
                <div className={styles.feedInner}>
                  <div className={styles.messageList}>
                    {transcript.data?.hasMore && (
                      <button type="button" className="bh-btn bh-btn-ghost" disabled={loadingEarlier || !!pending} onClick={() => void loadEarlier()}>
                        {loadingEarlier ? '正在加载…' : '加载更早消息'}
                      </button>
                    )}
                    {transcript.data?.unpairedReceipts?.map((detail, index) => (
                      <p role="status" key={index}>已保存{detail}。本轮答复尚未同步，请勿重复提交。</p>
                    ))}
                    {messages?.map((item, idx) => {
                      const isLatest = idx === messages.length - 1 && !pendingUserText && !stoppedTurn && !failedTurn
                      const msgSteps: ToolStep[] | undefined =
                        messageToolSteps[item.id] ??
                        item.toolSteps?.map((step, sIdx) => ({
                          id: `persisted-${item.id}-${sIdx}`,
                          tool: step.tool,
                          label: step.label,
                          status: 'done' as const,
                          startedAt: 0,
                          durationMs: step.durationMs,
                        }))
                      const msgEntries: ProcessEntry[] =
                        item.processSteps && item.processSteps.length > 0
                          ? item.processSteps.map((step, pIdx) => ({
                              id: `persisted-proc-${item.id}-${pIdx}`,
                              kind: step.kind,
                              thinking: step.thinking,
                              tool: step.tool,
                              label: step.label,
                              status: step.status ?? (step.kind === 'tool' ? ('done' as const) : undefined),
                              durationMs: step.durationMs,
                            }))
                          : messageProcessEntries[item.id] ?? [
                              ...(msgSteps ?? []).map((step) => ({
                                id: step.id,
                                kind: 'tool' as const,
                                tool: step.tool,
                                label: step.label,
                                status: step.status,
                                durationMs: step.durationMs,
                              })),
                            ]
                      if (item.processSteps?.some(step => step.kind === 'phase')) {
                        const batch = item.scheduleChanges ?? item.renamePlan
                        const status = batch?.status ?? item.noteEdit?.status
                        const delivery = (label: string, state: ProcessEntry['status']) =>
                          msgEntries.push({ id: 'delivery', kind: 'phase', label, status: state })
                        if (item.createdNote) delivery('已保存学习笔记', 'done')
                        else if (status === 'pending' || batch?.retry?.length) delivery('等待确认', 'warning')
                        else if (status === 'cancelled') delivery('已取消操作', 'skipped')
                        else if (batch?.items.some(row => row.status === 'failed' || row.status === 'deferred')) {
                          delivery('部分操作未完成', 'blocked')
                        } else if (status === 'applied') delivery('已处理确认请求', 'done')
                      }
                      return (
                      <div key={item.id} className={styles.messageRow} data-role={item.role} data-turn-anchor={item.role === 'user' ? String(item.id) : undefined} data-latest={isLatest ? 'true' : undefined}>
                        {item.role === 'user' ? (
                          editingMessageId === item.id ? (
                            <div className={styles.editUserBox}>
                              {editFiles.references.length > 0 && (
                                <div className={`${styles.attachmentStrip} ${attachmentStyles.strip}`}>
                                  <ReferenceChips items={editFiles.references} onRemove={editFiles.onRemove} onRestore={editFiles.onRestore} />
                                </div>
                              )}
                              {editFiles.controls}
                              <textarea
                                className="bh-input"
                                style={{ height: 'auto' }}
                                rows={4}
                                aria-label="编辑消息"
                                aria-invalid={editFiles.overflow > 0}
                                onPaste={editFiles.onPaste}
                                value={editingMessageText}
                                onChange={(e) => setEditingMessageText(e.target.value)}
                              />
                              <p>保留原消息及后续 {messages?.filter(m => m.id > item.id).length} 条记录。只读重发不会执行操作。</p>
                              <div className={styles.editUserActions} style={{ flexWrap: 'wrap' }}>
                                <button type="button" className="bh-btn bh-btn-ghost" disabled={editDisabled}
                                  onClick={() => void send(editingMessageText, {
                                    editingId: item.id,
                                    restoreInputOnAbort: false, references: editFiles.references,
                                    images: item.images?.map((image, index) => referenceMessageImage(image, item.id, index)),
                                  })}>执行新任务</button>
                                <button type="button" className="bh-btn bh-btn-ghost" onClick={() => { editFiles.reset(); setEditingMessageId(null) }}>取消</button>
                                <button
                                  type="button"
                                  className="bh-btn bh-btn-grape"
                                  disabled={editDisabled}
                                  onClick={() => void send(editingMessageText, {
                                    editingId: item.id,
                                    readOnly: true,
                                    restoreInputOnAbort: false,
                                    references: editFiles.references,
                                    images: item.images?.map((image, index) => referenceMessageImage(image, item.id, index)),
                                  })}
                                >
                                  只读重发
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              {((item.references && item.references.length > 0) || (item.images && item.images.length > 0)) && (
                                <div className={styles.attachmentStrip} aria-label="消息附件与引用">
                                  {item.references && item.references.length > 0 && <ReferenceChips items={item.references} />}
                                  {item.images && item.images.length > 0 && (
                                    <ImageAttachments
                                      images={item.images}
                                      onPreview={setPreviewImage}
                                    />
                                  )}
                                </div>
                              )}
                              <div className={styles.userBubble}>{item.content}</div>
                            </>
                          )
                        ) : (
                          <div className={styles.bubbleContent}>
                            <AssistantAvatarHeader name={name} />
                            {msgEntries.length > 0 && (
                              <ThinkingProcess
                                entries={msgEntries}
                                fallbackTotalMs={item.reasoningMs}
                                expanded={!!expandedProcessByMsg[item.id]}
                                onToggle={() => setExpandedProcessByMsg((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                              />
                            )}
                            {automaticResults[item.id]
                              ? <p role="status">{automaticResults[item.id]}</p>
                              : <MarkdownReply content={item.content} />}
                            {item.analysisId != null && owner != null && <AnalysisCard id={item.analysisId} owner={owner} />}
                            {item.clientResult && (
                              <p role="status">
                                {item.clientResult}
                                {currentId && item.clientPending && (
                                  <button type="button" className={styles.textAction} disabled={isPendingCurrent} onClick={async () => {
                                    const fresh = await recoverConversation(currentId, item.id)
                                    const latest = fresh?.messages.find(m => m.id === item.id)?.clientResult
                                    if (!latest) toast('暂时无法核对，请稍后重试。', 'error')
                                    else if (latest === item.clientResult) toast('仍未收到回执，请在原设备核对，避免重复执行。')
                                  }}>重新核对回执</button>
                                )}
                              </p>
                            )}
                            {item.noteEdit && (
                              <NoteEditCard
                                noteEdit={item.noteEdit}
                                disabled={isPendingCurrent}
                                onAction={(action) => void handleEditAction({ kind: 'note', id: item.id, action })}
                              />
                            )}
                            {item.renamePlan && (
                              <TitleRenameCard
                                plan={item.renamePlan}
                                disabled={isPendingCurrent}
                                onAction={(action, revision) => void handleEditAction({ kind: 'rename', id: item.id, action, revision })}
                              />
                            )}
                            {item.scheduleChanges && (
                              <ScheduleChangeCard
                                plan={item.scheduleChanges}
                                disabled={isPendingCurrent}
                                onAction={(action, revision) => void handleEditAction({ kind: 'schedule', id: item.id, action, revision })}
                              />
                            )}
                            {item.noteId && <NoteLinkCard noteId={item.noteId} noteTitle={item.noteTitle} />}
                            {isLatest && item.suggestions && item.suggestions.length > 0 && (
                              <FollowUpSuggestions
                                items={item.suggestions}
                                disabled={isPendingCurrent}
                                onPick={(prompt) => void send(prompt, { restoreInputOnAbort: false })}
                              />
                            )}
                          </div>
                        )}
                        {editingMessageId !== item.id && (
                          <div className={styles.turnActions}>
                            {item.role === 'user' && formatMessageTime(item.createdAt) && (
                              <time className={styles.messageTime} dateTime={item.createdAt}>
                                {formatMessageTime(item.createdAt)}
                              </time>
                            )}
                            <button
                              type="button"
                              className={styles.iconActionBtn}
                              aria-label={copiedId === item.id ? '已复制' : '复制消息'}
                              title={copiedId === item.id ? '已复制' : '复制'}
                              data-copied={copiedId === item.id ? 'true' : undefined}
                              onClick={() => void copyContent(item.id, item.content)}
                            >
                              {copiedId === item.id ? (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              ) : (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                                  <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                                </svg>
                              )}
                            </button>
                            {item.role === 'user' ? (
                              <button
                                type="button"
                                className={styles.iconActionBtn}
                                aria-label="编辑并重发"
                                title="编辑并重发"
                                disabled={!!pending}
                                onClick={() => {
                                  setEditingMessageId(item.id)
                                  setEditingMessageText(item.content)
                                  editFiles.reset(item.references)
                                }}
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                </svg>
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={styles.iconActionBtn}
                                aria-label="重新生成"
                                title="重新回答并保留原记录，不重复执行操作"
                                disabled={!!pending}
                                onClick={() => handleRegenerate(idx)}
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                                  <path d="M3 3v5h5" />
                                </svg>
                              </button>
                            )}
                            {isLatest && item.role === 'assistant' && partialTurn?.id === item.id && (
                              <button type="button" className="bh-btn bh-btn-ghost" disabled={!!pending}
                                onClick={() => void send(partialTurn.text, { ...partialTurn.options, restoreInputOnAbort: false })}>
                                {partialTurn.label}
                              </button>
                            )}
                            {item.role === 'assistant' && formatMessageTime(item.createdAt) && (
                              <time className={styles.messageTime} dateTime={item.createdAt}>
                                {formatMessageTime(item.createdAt)}
                              </time>
                            )}
                          </div>
                        )}
                      </div>
                    )})}
                    {pendingUserText && streamingConvId === currentId && (
                      <>
                        <div className={styles.messageRow} data-role="user" data-turn-anchor="pending">
                          {(pendingReferences.length > 0 || pendingImages.length > 0) && (
                            <div className={styles.attachmentStrip} aria-label="消息附件与引用">
                              {pendingReferences.length > 0 && <ReferenceChips items={pendingReferences} />}
                              {pendingImages.length > 0 && (
                                <ImageAttachments images={pendingImages} onPreview={(img) => setPreviewImage(img)} />
                              )}
                            </div>
                          )}
                          <div className={styles.userBubble}>{pendingUserText}</div>
                        </div>
                        <div className={styles.messageRow} data-role="assistant" data-latest="true">
                          <div className={styles.bubbleContent}>
                            <AssistantAvatarHeader name={name} />
                            <ThinkingProcess
                              entries={streamProcessEntries}
                              streaming={!streamReply}
                              waitingStatus={streamStatus}
                              expanded={streamProcessExpanded}
                              onToggle={() => setStreamProcessExpanded((open) => !open)}
                            />
                            {streamReply ? (
                              <MarkdownReply content={streamReply} streaming />
                            ) : streamProcessEntries.length === 0 ? (
                              <ThinkingIndicator status={streamStatus} />
                            ) : null}
                          </div>
                        </div>
                      </>
                    )}
                    {!(pendingUserText && streamingConvId === currentId) && stoppedTurn && (
                      <>
                        <div className={styles.messageRow} data-role="user" data-turn-anchor="stopped"><div className={styles.userBubble}>{stoppedTurn.userText}</div></div>
                        <div className={styles.messageRow} data-role="assistant" data-latest="true">
                          <div className={styles.bubbleContent}>
                            <AssistantAvatarHeader name={name} badge="已停止生成" />
                            {stoppedTurn.processEntries.length > 0 && (
                              <ThinkingProcess
                                entries={stoppedTurn.processEntries}
                                expanded={streamProcessExpanded}
                                onToggle={() => setStreamProcessExpanded((open) => !open)}
                              />
                            )}
                            {stoppedTurn.reply ? (
                              <MarkdownReply content={stoppedTurn.reply} />
                            ) : (
                              <p className={styles.stoppedEmpty}>未输出正文前已停止。</p>
                            )}
                          </div>
                          <div className={styles.turnActions}>
                            {stoppedTurn.reply && (
                              <button
                                type="button"
                                className={styles.iconActionBtn}
                                aria-label="复制已生成内容"
                                title="复制"
                                onClick={() => void copyContent(-1, stoppedTurn.reply)}
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                                  <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                                </svg>
                              </button>
                            )}
                            <button
                              type="button"
                              className={styles.iconActionBtn}
                              aria-label="继续执行"
                              title="继续执行未完成的任务"
                              disabled={!!pending}
                              onClick={() => void send(stoppedTurn.userText, { ...stoppedTurn.retryOptions, restoreInputOnAbort: false })}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                                <path d="M3 3v5h5" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                    {!pendingUserText && failedTurn && (
                      <>
                        <div className={styles.messageRow} data-role="user" data-turn-anchor="failed"><div className={styles.userBubble}>{failedTurn.userText}</div></div>
                        <div className={styles.messageRow} data-role="assistant" data-latest="true">
                          <div className={styles.bubbleContent}>
                            <AssistantAvatarHeader name={name} />
                            {failedTurn.reply && (
                              <>
                                <strong>已接收部分正文，尚未核实</strong>
                                <MarkdownReply content={failedTurn.reply} />
                              </>
                            )}
                            <ErrorReplyCard
                              message={failedTurn.error}
                              disabled={!!pending}
                              onRetry={() => void send(failedTurn.userText, { ...failedTurn.options, restoreInputOnAbort: false })}
                              onDismiss={() => setFailedTurn(null)}
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className={styles.welcomeCenter}>
              <div className={styles.welcomeHeading}>
                <img className={styles.welcomeIcon} src="/brand-logo.png" width="56" height="56" alt="" />
                <h1 className={styles.welcomeTitle}>{welcomeGreeting}</h1>
              </div>
            </div>
          )}
          <div className={styles.composerWrap}>
            {hasMessages && showScrollBottom && (
              <div className={styles.scrollBottomWrap}>
                <button
                  type="button"
                  className={styles.scrollBottomBtn}
                  aria-label="回到底部"
                  title="回到底部"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={scrollToBottom}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 5v14" />
                    <path d="m19 12-7 7-7-7" />
                  </svg>
                </button>
              </div>
            )}
            {composerNode}
          </div>
          {hasMessages && turnAnchors.length > 1 && (
            <>
              <nav
                className={styles.turnDotsNav}
                aria-label="对话轮次导航"
                onMouseLeave={() => setHoveredTurn(null)}
              >
                {turnAnchors.map((turn, idx) => (
                  <button
                    key={turn.id}
                    type="button"
                    className={styles.turnDotBtn}
                    data-active={activeTurnId === turn.id ? 'true' : undefined}
                    aria-label={`跳转到第 ${idx + 1} 轮对话`}
                    onMouseEnter={(e) => {
                      const stage = stageRef.current
                      if (!stage) return
                      const rect = e.currentTarget.getBoundingClientRect()
                      const stageRect = stage.getBoundingClientRect()
                      const rawTop = rect.top + rect.height / 2 - stageRect.top
                      const clamped = Math.min(Math.max(72, rawTop), Math.max(72, stageRect.height - 90))
                      setHoveredTurn({ idx, top: clamped })
                    }}
                    onFocus={(e) => {
                      const stage = stageRef.current
                      if (!stage) return
                      const rect = e.currentTarget.getBoundingClientRect()
                      const stageRect = stage.getBoundingClientRect()
                      const rawTop = rect.top + rect.height / 2 - stageRect.top
                      const clamped = Math.min(Math.max(72, rawTop), Math.max(72, stageRect.height - 90))
                      setHoveredTurn({ idx, top: clamped })
                    }}
                    onBlur={() => setHoveredTurn(null)}
                    onClick={() => jumpToTurn(turn.id)}
                  />
                ))}
              </nav>
              {hoveredTurn && turnAnchors[hoveredTurn.idx] && (
                <div className={styles.turnPreviewCard} style={{ top: hoveredTurn.top }} aria-hidden="true">
                  <div className={styles.turnPreviewPrompt}>
                    {turnAnchors[hoveredTurn.idx].prompt || '无内容'}
                  </div>
                  {turnAnchors[hoveredTurn.idx].reply && (
                    <div className={styles.turnPreviewReply}>
                      {turnAnchors[hoveredTurn.idx].reply}
                    </div>
                  )}
                  {formatMessageTime(turnAnchors[hoveredTurn.idx].createdAt) && (
                    <div className={styles.turnPreviewMeta}>
                      <span>{formatMessageTime(turnAnchors[hoveredTurn.idx].createdAt)}</span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
        </div>
      </div>

      {analysisGoal !== undefined && owner != null && currentModelConfig && (
        <AnalysisDialog key={owner} owner={owner} initial={analysisGoal} model={currentModelConfig}
          hasExtras={!!attached || images.length > 0 || references.length > 0} start={startAnalysis} close={() => setAnalysisGoal(undefined)} />
      )}
      {plan && owner != null && <NotePlanDialog report={report} plan={plan.data} owner={owner} autoExecute={plan.autoExecute} attach={draft => { report?.('success'); setAttached(draft); setPlan(undefined); textareaRef.current?.focus() }} close={() => { report?.('cancelled'); setPlan(undefined) }} />}
      {schedulePlan && owner != null && <SchedulePlanDialog report={report} plan={schedulePlan.data} owner={owner} autoExecute={schedulePlan.autoExecute} close={() => { report?.('cancelled'); setSchedulePlan(undefined) }} />}
      {mindMapPlan && owner != null && <MindMapPlanDialog report={report} plan={mindMapPlan} owner={owner} close={() => { report?.('cancelled'); setMindMapPlan(undefined) }} />}
      {utilityPlan && owner != null && <UtilityPlanDialog report={report} plan={utilityPlan} owner={owner} close={() => { report?.('cancelled'); setUtilityPlan(undefined) }} />}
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
                  if (JSON.parse(payload).items.length !== valid.length) {
                    setError('草稿总量过大，请减少选择后重试')
                    return
                  }
                  if (scope.fromComposer) { setMessage(''); setReferences([]); setImages([]) }
                  void send(scope.text, {
                    ...scope.options,
                    restoreInputOnAbort: scope.fromComposer,
                    draftPayload: payload,
                    selectedDrafts: valid,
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
                  ? '无法唯一确定目标。仅会把你勾选的草稿内容发送给模型。'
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
      <Modal
        open={previewImage !== null}
        wide
        title={previewImage?.name || '图片预览'}
        onClose={() => setPreviewImage(null)}
      >
        {previewImage && (
          <div className={styles.imageLightbox}>
            <img src={previewImage.dataUrl} alt={previewImage.name || '预览图片'} />
          </div>
        )}
      </Modal>
    </main>
  )
}
