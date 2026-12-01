import { useTheme } from '../../lib/theme'
import styles from './ThemeToggle.module.css'

const LABEL = {
  light: '浅色',
  dark: '深色',
  system: '跟随系统',
} as const

export function ThemeToggle() {
  const { mode, setMode } = useTheme()

  function cycle() {
    setMode(mode === 'system' ? 'light' : mode === 'light' ? 'dark' : 'system')
  }

  return (
    <button type="button" className={styles.btn} onClick={cycle}>
      明暗：{LABEL[mode]}
    </button>
  )
}
