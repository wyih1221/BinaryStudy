import { create } from 'zustand'

export type ThemeMode = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'bh.theme'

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

export const useTheme = create<ThemeState>((set, get) => ({
  mode: readStored(),
  dark: resolveDark(readStored()),

  setMode(mode) {
    const dark = resolveDark(mode)
    localStorage.setItem(STORAGE_KEY, mode)
    apply(dark)
    set({ mode, dark })
  },

  toggle() {
    const next: ThemeMode = get().dark ? 'light' : 'dark'
    get().setMode(next)
  },
}))

// 系统主题变化时，仅当用户选择「跟随系统」才响应
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  const { mode, setMode } = useTheme.getState()
  if (mode === 'system') setMode('system')
})
