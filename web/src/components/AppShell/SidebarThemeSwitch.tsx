// From Uiverse.io by Galahhad - https://uiverse.io/Galahhad/strong-squid-82
// MIT License, Copyright (c) https://youtu.be/S6T6hrc8cQo, Galahhad (Galahad)
import { useTheme } from '../../lib/theme'
import styles from './SidebarThemeSwitch.module.css'

const starPositions = [[133, 0], [31, 19], [0, 32], [54, 21], [81, 21], [136, 32], [99, 46]]
const starPath = 'M2.831 3.007C2.055 3.85 1.111 4.299 0 4.354C1.111 4.409 2.055 4.859 2.831 5.711C3.607 6.555 3.996 7.563 3.996 8.727C3.996 7.957 4.172 7.251 4.525 6.591C4.886 5.931 5.372 5.4 5.98 5.005C6.598 4.602 7.268 4.391 8 4.354C6.88 4.29 5.936 3.85 5.16 3.007C4.384 2.163 3.996 1.164 3.996 0C3.996 1.164 3.607 2.163 2.831 3.007Z'

export function SidebarThemeSwitch() {
  const dark = useTheme((state) => state.dark)
  const setMode = useTheme((state) => state.setMode)

  return (
    <label className={styles.switch} data-theme-switch title={dark ? '切换到浅色' : '切换到深色'}>
      <input
        className={styles.checkbox}
        type="checkbox"
        role="switch"
        aria-label="深色模式"
        checked={dark}
        onChange={(event) => setMode(event.currentTarget.checked ? 'dark' : 'light')}
      />
      <span className={styles.track} aria-hidden="true">
        <span className={styles.clouds} />
        <svg className={styles.stars} viewBox="0 0 144 55" fill="currentColor">
          {starPositions.map(([x, y]) => <path key={x} d={starPath} transform={`translate(${x} ${y})`} />)}
        </svg>
        <span className={styles.circle}>
          <span className={styles.sun}>
            <span className={styles.moon}>
              <span className={styles.spot} />
              <span className={styles.spot} />
              <span className={styles.spot} />
            </span>
          </span>
        </span>
      </span>
    </label>
  )
}
