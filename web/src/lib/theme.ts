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
const GUEST_MODE_KEY = 'bh.real.guest-theme'

function systemPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function resolveDark(mode: ThemeMode): boolean {
  return mode === 'dark' || (mode === 'system' && systemPrefersDark())
}

function apply(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark)
}

function readStored(key: string): ThemeMode | null {
  try {
    const value = localStorage.getItem(key)
    return value === 'light' || value === 'dark' || value === 'system' ? value : null
  } catch {
    return null
  }
}

function saveAccountMode(mode: ThemeMode) {
  void updateAccountSettings({ theme: mode }).catch((error: unknown) => {
    toast(error instanceof Error ? error.message : '主题保存失败', 'error')
  })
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

let guestMode = USE_MOCK ? null : readStored(GUEST_MODE_KEY)
const initialMode = readStored(STORAGE_KEY) ?? 'system'
const initialDark = resolveDark(initialMode)
apply(initialDark)

export const useTheme = create<ThemeState>((_set, get) => ({
  mode: initialMode,
  dark: initialDark,

  setMode(mode) {
    if (USE_MOCK || !useAuth.getState().token) {
      if (!USE_MOCK) {
        guestMode = mode
        try { localStorage.setItem(GUEST_MODE_KEY, mode) } catch { /* storage unavailable */ }
      }
      applyMode(mode)
      return
    }
    saveAccountMode(mode)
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
    if (state.token && !previous.token && guestMode) {
      const preferredMode = guestMode
      guestMode = null
      try { localStorage.removeItem(GUEST_MODE_KEY) } catch { /* storage unavailable */ }
      applyMode(preferredMode)
      if (preferredMode !== mode) saveAccountMode(preferredMode)
      return
    }
    if (mode && mode !== useTheme.getState().mode) applyMode(mode)
  })
}
