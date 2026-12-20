import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_AI_MODEL_CONFIG, DEFAULT_AI_MODEL_ID, setMockActiveModel } from '../api/aiModels'
import { USE_MOCK } from '../lib/token'
import { updateAccountSettings, useAuth } from './auth'

export const DEFAULT_ASSISTANT_NAME = '智能助手'
export const ASSISTANT_NAME_LIMIT = 24

export const ASSISTANT_MODELS = [
  { id: DEFAULT_AI_MODEL_ID, label: DEFAULT_AI_MODEL_CONFIG.name, desc: '默认模型' },
] as const

export type AssistantModelId = string
export const DEFAULT_ASSISTANT_MODEL: AssistantModelId = DEFAULT_AI_MODEL_ID
export const DEFAULT_ASSISTANT_MODEL_CONFIG = DEFAULT_AI_MODEL_CONFIG

export const ASSISTANT_THINKING_EFFORTS = [
  { id: 'low', label: '低' },
  { id: 'medium', label: '中' },
  { id: 'high', label: '高' },
] as const

export type AssistantThinkingEffort = (typeof ASSISTANT_THINKING_EFFORTS)[number]['id']
export const DEFAULT_ASSISTANT_THINKING_EFFORT: AssistantThinkingEffort = 'medium'

interface AssistantPreferences {
  names: Record<string, string>
  models: Record<string, AssistantModelId>
  deepThinking: Record<string, boolean>
  thinkingEfforts: Record<string, AssistantThinkingEffort>
  setName: (userId: string, name: string) => void
  setModel: (userId: string, model: AssistantModelId) => void
  setDeepThinking: (userId: string, enabled: boolean) => void
  setThinkingEffort: (userId: string, effort: AssistantThinkingEffort) => void
}

const useAssistantPreferences = create<AssistantPreferences>()(persist(
  (set) => ({
    names: {},
    models: {},
    deepThinking: {},
    thinkingEfforts: {},
    setName: (userId, name) => set((state) => ({ names: { ...state.names, [userId]: name } })),
    setModel: (userId, model) => set((state) => ({ models: { ...state.models, [userId]: model } })),
    setDeepThinking: (userId, enabled) => set((state) => ({ deepThinking: { ...state.deepThinking, [userId]: enabled } })),
    setThinkingEffort: (userId, effort) => set((state) => ({ thinkingEfforts: { ...state.thinkingEfforts, [userId]: effort } })),
  }),
  { name: 'bh.assistant' },
))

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
  if (USE_MOCK) return localModel || DEFAULT_ASSISTANT_MODEL
  return accountModel || localModel || DEFAULT_ASSISTANT_MODEL
}

export function useSetAssistantModel() {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const setModel = useAssistantPreferences((state) => state.setModel)
  return (model: AssistantModelId) => {
    const next = model || DEFAULT_ASSISTANT_MODEL
    setModel(userId, next)
    if (USE_MOCK) {
      setMockActiveModel(next)
      return
    }
    void updateAccountSettings({ activeAIModel: next }).catch(() => {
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
