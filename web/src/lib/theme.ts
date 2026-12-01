import { create } from 'zustand'

export type ThemeMode = 'light' | 'glass' | 'glassDark' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'glass' | 'glassDark' | 'dark'

const STORAGE_KEY = 'bh.theme'

/** 侧栏 / 登录页那个按钮的循环顺序 */
export const THEME_CYCLE: Record<ThemeMode, ThemeMode> = {
  light: 'glass',
  glass: 'glassDark',
  glassDark: 'dark',
  dark: 'system',
  system: 'light',
}

function systemPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'glass' || mode === 'glassDark' || mode === 'dark' || mode === 'light') return mode
  return systemPrefersDark() ? 'dark' : 'light'
}

function apply(theme: ResolvedTheme) {
  const root = document.documentElement
  const glassy = theme === 'glass' || theme === 'glassDark'
  root.classList.toggle('dark', theme === 'dark')
  root.classList.toggle('glass', glassy)
  if (glassy) root.dataset.glass = theme === 'glassDark' ? 'dark' : 'light'
  else delete root.dataset.glass
  root.dataset.theme = theme
  root.style.colorScheme = theme === 'dark' || theme === 'glassDark' ? 'dark' : 'light'
}

function readStored(): ThemeMode {
  const v = localStorage.getItem(STORAGE_KEY)
  return v === 'light' || v === 'glass' || v === 'glassDark' || v === 'dark' || v === 'system'
    ? v
    : 'system'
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

// 首屏的 class 由 index.html 的内联脚本先挂上，这里补齐 data-glass / color-scheme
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
