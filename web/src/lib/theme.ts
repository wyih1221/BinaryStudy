import { USE_MOCK } from './token'
import { toast } from './toast'
import { updateAccountSettings, useAuth } from '../stores/auth'
import { create } from 'zustand'

export type ThemeMode = 'light' | 'dark' | 'system'

export const nextTheme: Record<ThemeMode, ThemeMode> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
}

const STORAGE_KEY = USE_MOCK ? 'bh.theme' : 'bh.real.theme'

function systemPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function resolveDark(mode: ThemeMode): boolean {
  return mode === 'dark' || (mode === 'system' && systemPrefersDark())
}

function apply(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark)
}

function readStored(): ThemeMode {
  const v = localStorage.getItem(STORAGE_KEY)
  return v === 'light' || v === 'dark' || v === 'system' ? v : 'system'
}

interface ThemeState {
  mode: ThemeMode
  dark: boolean
  setMode: (mode: ThemeMode) => void
  toggle: () => void
}

function applyMode(mode: ThemeMode) {
  const dark = resolveDark(mode)
  try { localStorage.setItem(STORAGE_KEY, mode) } catch { /* storage unavailable */ }
  apply(dark)
  useTheme.setState({ mode, dark })
}

export const useTheme = create<ThemeState>((_set, get) => ({
  mode: readStored(),
  dark: resolveDark(readStored()),

  setMode(mode) {
    if (USE_MOCK || !useAuth.getState().token) {
      applyMode(mode)
      return
    }
    void updateAccountSettings({ theme: mode }).catch((error: unknown) => {
      toast(error instanceof Error ? error.message : '主题保存失败', 'error')
    })
  },

  toggle() {
    const next: ThemeMode = get().dark ? 'light' : 'dark'
    get().setMode(next)
  },
}))

// 系统主题变化时，仅当用户选择「跟随系统」才响应
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (useTheme.getState().mode === 'system') applyMode('system')
})

if (!USE_MOCK) {
  useAuth.subscribe((state, previous) => {
    const mode = state.user?.settings?.theme
    if (mode && mode !== useTheme.getState().mode) applyMode(mode)
    if (!state.user && previous.user) applyMode('system')
  })
}
