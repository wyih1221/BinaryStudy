// From Uiverse.io by Nawsome - https://uiverse.io/Nawsome/young-goat-78
// MIT License, Copyright (c) Nawsome
import clsx from 'clsx'
import { useEffect } from 'react'
import styles from './PageLoading.module.css'

// The last ring settles at 48% of the source's two-second sequence.
const FIRST_SWEEP_MS = 960

export function PageLoading({
  label,
  inShell = false,
  onCycleComplete,
}: {
  label: string
  inShell?: boolean
  onCycleComplete: (complete: true) => void
}) {
  useEffect(() => {
    let timer: number | undefined
    const frame = window.requestAnimationFrame(() => {
      timer = window.setTimeout(() => onCycleComplete(true), FIRST_SWEEP_MS)
    })
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [onCycleComplete])

  return (
    <main className={clsx(styles.page, inShell && styles.inShell)}>
      <div role="status">
        <span className={styles.label}>{label}</span>
        <svg className={styles.loader} width="240" height="240" viewBox="0 0 240 240" aria-hidden="true">
          <g fill="none" strokeWidth="20" strokeLinecap="round">
            <circle className={clsx(styles.ring, styles.ringA)} cx="120" cy="120" r="105" strokeDasharray="0 660" strokeDashoffset="-330" />
            <circle className={clsx(styles.ring, styles.ringB)} cx="120" cy="120" r="35" strokeDasharray="0 220" strokeDashoffset="-110" />
            <circle className={clsx(styles.ring, styles.ringC)} cx="85" cy="120" r="70" strokeDasharray="0 440" />
            <circle className={clsx(styles.ring, styles.ringD)} cx="155" cy="120" r="70" strokeDasharray="0 440" />
          </g>
        </svg>
      </div>
    </main>
  )
}
