import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { USE_MOCK } from '../lib/token'
import { useAuth } from './auth'

export const DEFAULT_ASSISTANT_NAME = '智能助手'
export const ASSISTANT_NAME_LIMIT = 24

export const ASSISTANT_MODELS = [
  { id: 'deepseek-flash', label: 'DeepSeek Flash', desc: '快速响应（默认）' },
  { id: 'deepseek-chat', label: 'DeepSeek Chat', desc: '均衡通用' },
  { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner', desc: '深度推理' },
] as const

export type AssistantModelId = (typeof ASSISTANT_MODELS)[number]['id']
export const DEFAULT_ASSISTANT_MODEL: AssistantModelId = 'deepseek-flash'

interface AssistantPreferences {
  names: Record<string, string>
  models: Record<string, AssistantModelId>
  setName: (userId: string, name: string) => void
  setModel: (userId: string, model: AssistantModelId) => void
}

const useAssistantPreferences = create<AssistantPreferences>()(persist(
  (set) => ({
    names: {},
    models: {},
    setName: (userId, name) => set((state) => ({ names: { ...state.names, [userId]: name } })),
    setModel: (userId, model) => set((state) => ({ models: { ...state.models, [userId]: model } })),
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
  const model = useAssistantPreferences((state) => state.models[userId])
  return ASSISTANT_MODELS.some((m) => m.id === model) ? model : DEFAULT_ASSISTANT_MODEL
}

export function useSetAssistantModel() {
  const userId = useAuth((state) => String(state.user?.id ?? 'guest'))
  const setModel = useAssistantPreferences((state) => state.setModel)
  return (model: AssistantModelId) => setModel(userId, model)
}
