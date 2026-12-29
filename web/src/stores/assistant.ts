import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { setMockActiveModel } from '../api/aiModels'
import { USE_MOCK } from '../lib/token'
import { updateAccountSettings, useAuth } from './auth'

export const DEFAULT_ASSISTANT_NAME = '智能助手'
export const ASSISTANT_NAME_LIMIT = 24

export type AssistantModelId = string
export type ConversationModel = { model: AssistantModelId } | { orchestration: true }

interface ConversationModels {
  latest?: ConversationModel
  byId: Record<string, ConversationModel>
}

export const ASSISTANT_THINKING_EFFORTS = [
  { id: 'low', label: '低' },
  { id: 'medium', label: '中' },
  { id: 'high', label: '高' },
  { id: 'auto', label: '自动' },
] as const

export type AssistantThinkingEffort = (typeof ASSISTANT_THINKING_EFFORTS)[number]['id']
export const DEFAULT_ASSISTANT_THINKING_EFFORT: AssistantThinkingEffort = 'auto'

interface AssistantPreferences {
  orchestration: Record<string, { planner: string; writer: string; active?: boolean }>
  setOrchestration: (userId: string, role: 'planner' | 'writer', model: string) => void
  setOrchestrationActive: (userId: string, active: boolean) => void
  names: Record<string, string>
  models: Record<string, AssistantModelId>
  conversationModels: Record<string, ConversationModels>
  deepThinking: Record<string, boolean>
  autoExecute: Record<string, boolean>
  thinkingEfforts: Record<string, AssistantThinkingEffort>
  setName: (userId: string, name: string) => void
  setModel: (userId: string, model: AssistantModelId) => void
  setConversationModel: (userId: string, conversationId: string | null, choice: ConversationModel, selected: boolean) => void
  setDeepThinking: (userId: string, enabled: boolean) => void
  setAutoExecute: (userId: string, enabled: boolean) => void
  setThinkingEffort: (userId: string, effort: AssistantThinkingEffort) => void
}

const useAssistantPreferences = create<AssistantPreferences>()(persist(
  (set) => ({
    orchestration: {},
    setOrchestration: (userId, role, model) => set((state) => ({
      orchestration: { ...state.orchestration, [userId]: { ...(state.orchestration[userId] ?? { planner: '', writer: '' }), [role]: model } },
    })),
    setOrchestrationActive: (userId, active) => set((state) => {
      const config = state.orchestration[userId]
      if (!config) return state
      return { orchestration: { ...state.orchestration, [userId]: { ...config, active } } }
    }),
    names: {},
    models: {},
    conversationModels: {},
    deepThinking: {},
    autoExecute: {},
    thinkingEfforts: {},
    setName: (userId, name) => set((state) => ({ names: { ...state.names, [userId]: name } })),
    setModel: (userId, model) => set((state) => ({ models: { ...state.models, [userId]: model } })),
    setConversationModel: (userId, conversationId, choice, selected) => set((state) => {
      const current = state.conversationModels[userId]
      const byId = current?.byId ?? {}
      if (!selected && (conversationId === null || byId[conversationId])) return state
      return {
        conversationModels: {
          ...state.conversationModels,
          [userId]: {
            latest: selected ? choice : current?.latest,
            byId: conversationId === null ? byId : { ...byId, [conversationId]: choice },
          },
        },
      }
    }),
    setDeepThinking: (userId, enabled) => set((state) => ({ deepThinking: { ...state.deepThinking, [userId]: enabled } })),
    setAutoExecute: (userId, enabled) => set((state) => ({ autoExecute: { ...state.autoExecute, [userId]: enabled } })),
    setThinkingEffort: (userId, effort) => set((state) => ({ thinkingEfforts: { ...state.thinkingEfforts, [userId]: effort } })),
  }),
  { name: 'bh.assistant' },
))

export function useAssistantOrchestration() {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const config = useAssistantPreferences((state) => state.orchestration[userId])
  const set = useAssistantPreferences((state) => state.setOrchestration)
  const setActive = useAssistantPreferences((state) => state.setOrchestrationActive)
  return {
    config,
    setModel: (role: 'planner' | 'writer', model: string) => set(userId, role, model),
    setActive: (active: boolean) => setActive(userId, active),
  }
}

export function useAssistantName() {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const localName = useAssistantPreferences((state) => state.names[userId])
  const accountName = useAuth((state) => state.user?.settings?.assistantName)
  return (USE_MOCK ? localName : accountName) || DEFAULT_ASSISTANT_NAME
}

export function useSetAssistantName() {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const setName = useAssistantPreferences((state) => state.setName)
  return (name: string) => setName(userId, name.trim().slice(0, ASSISTANT_NAME_LIMIT))
}

export function useAssistantModel(): AssistantModelId {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const localModel = useAssistantPreferences((state) => state.models[userId])
  const accountModel = useAuth((state) => state.user?.settings?.activeAIModel)
  return (USE_MOCK ? localModel : accountModel) ?? ''
}

export function useConversationModel(conversationId: string | null) {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const choice = useAssistantPreferences((state) => {
    const current = state.conversationModels[userId]
    return conversationId === null ? current?.latest : current?.byId[conversationId]
  })
  const set = useAssistantPreferences((state) => state.setConversationModel)
  return {
    choice,
    select: (model: ConversationModel) => set(userId, conversationId, model, true),
    remember: (id: string, model: ConversationModel) => {
      const latest = useAssistantPreferences.getState().conversationModels[userId]?.latest
      set(userId, id, conversationId === null && latest && latest !== choice ? latest : model, false)
    },
  }
}

export function useSetAssistantModel() {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const setModel = useAssistantPreferences((state) => state.setModel)
  return (model: AssistantModelId) => {
    setModel(userId, model)
    if (USE_MOCK) {
      setMockActiveModel(model)
      return
    }
    void updateAccountSettings({ activeAIModel: model }).catch(() => {
      // Keep local selection silently if offline; UI will re-sync on next fetch.
    })
  }
}

export function useAssistantDeepThinking(): boolean {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  return useAssistantPreferences((state) => Boolean(state.deepThinking?.[userId]))
}

export function useSetAssistantDeepThinking() {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const setDeepThinking = useAssistantPreferences((state) => state.setDeepThinking)
  return (enabled: boolean) => setDeepThinking(userId, enabled)
}

export function useAssistantAutoExecute(): boolean {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  return useAssistantPreferences((state) => Boolean(state.autoExecute?.[userId]))
}

export function useSetAssistantAutoExecute() {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const setAutoExecute = useAssistantPreferences((state) => state.setAutoExecute)
  return (enabled: boolean) => setAutoExecute(userId, enabled)
}

export function useAssistantThinkingEffort(): AssistantThinkingEffort {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const effort = useAssistantPreferences((state) => state.thinkingEfforts?.[userId])
  return ASSISTANT_THINKING_EFFORTS.some((e) => e.id === effort) ? effort : DEFAULT_ASSISTANT_THINKING_EFFORT
}

export function useSetAssistantThinkingEffort() {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const setThinkingEffort = useAssistantPreferences((state) => state.setThinkingEffort)
  return (effort: AssistantThinkingEffort) => setThinkingEffort(userId, effort)
}
