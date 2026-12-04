import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { USE_MOCK } from '../lib/token'
import { useAuth } from './auth'

export const DEFAULT_ASSISTANT_NAME = '智能助手'
export const ASSISTANT_NAME_LIMIT = 24

interface AssistantPreferences {
  names: Record<string, string>
  setName: (userId: string, name: string) => void
}

const useAssistantPreferences = create<AssistantPreferences>()(persist(
  (set) => ({
    names: {},
    setName: (userId, name) => set((state) => ({ names: { ...state.names, [userId]: name } })),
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
