import { create } from 'zustand'

export type ThemeMode = 'light' | 'glass' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'glass' | 'dark'

const STORAGE_KEY = 'bh.theme'

/** 侧栏 / 登录页那个按钮的循环顺序：浅色 → 液态玻璃 → 深色 → 跟随系统 */
export const THEME_CYCLE: Record<ThemeMode, ThemeMode> = {
  light: 'glass',
  glass: 'dark',
  dark: 'system',
  system: 'light',
}

function systemPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'glass') return 'glass'
  if (mode === 'dark') return 'dark'
  if (mode === 'light') return 'light'
  return systemPrefersDark() ? 'dark' : 'light'
}

function apply(theme: ResolvedTheme) {
  const root = document.documentElement
  root.classList.toggle('dark', theme === 'dark')
  root.classList.toggle('glass', theme === 'glass')
  root.dataset.theme = theme
  root.style.colorScheme = theme === 'dark' ? 'dark' : 'light'
}

function readStored(): ThemeMode {
  const v = localStorage.getItem(STORAGE_KEY)
  return v === 'light' || v === 'glass' || v === 'dark' || v === 'system' ? v : 'system'
}

interface ThemeState {
  mode: ThemeMode
  /** 解析后的实际外观（跟随系统会落到 light / dark） */
  theme: ResolvedTheme
  /** 兼容旧用法：是否深色 */
  dark: boolean
  setMode: (mode: ThemeMode) => void
  toggle: () => void
}

const initialMode = readStored()
const initialTheme = resolveTheme(initialMode)

// 首屏的 class 由 index.html 的内联脚本先挂上，这里补齐 data-theme / color-scheme
apply(initialTheme)

export const useTheme = create<ThemeState>((set, get) => ({
  mode: initialMode,
  theme: initialTheme,
  dark: initialTheme === 'dark',

  setMode(mode) {
    const theme = resolveTheme(mode)
    localStorage.setItem(STORAGE_KEY, mode)
    apply(theme)
    set({ mode, theme, dark: theme === 'dark' })
  },

  toggle() {
    get().setMode(THEME_CYCLE[get().mode])
  },
}))

// 系统主题变化时，仅当用户选择「跟随系统」才响应
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  const { mode, setMode } = useTheme.getState()
  if (mode === 'system') setMode('system')
})
