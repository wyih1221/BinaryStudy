import { nextTheme, useTheme } from '../../lib/theme'
import styles from './ThemeToggle.module.css'

const LABEL = {
  light: '浅色',
  dark: '深色',
  glass: '液态玻璃',
  system: '跟随系统',
} as const

export function ThemeToggle() {
  const { mode, setMode } = useTheme()

  function cycle() {
    setMode(nextTheme[mode])
  }

  return (
    <button type="button" className={styles.btn} onClick={cycle}>
      外观：{LABEL[mode]}
    </button>
  )
}
