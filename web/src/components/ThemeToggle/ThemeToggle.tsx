import { THEME_CYCLE, useTheme } from '../../lib/theme'
import styles from './ThemeToggle.module.css'

const LABEL = {
  light: '浅色',
  glass: '液态玻璃·浅',
  glassDark: '液态玻璃·深',
  dark: '深色',
  system: '跟随系统',
} as const

export function ThemeToggle() {
  const { mode, setMode } = useTheme()

  return (
    <button type="button" className={styles.btn} onClick={() => setMode(THEME_CYCLE[mode])}>
      外观：{LABEL[mode]}
    </button>
  )
}
