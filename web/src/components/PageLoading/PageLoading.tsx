// From Uiverse.io by Nawsome - https://uiverse.io/Nawsome/young-goat-78
// MIT License, Copyright (c) Nawsome
import clsx from 'clsx'
import { useEffect, useRef } from 'react'
import styles from './PageLoading.module.css'

const CYCLE_MS = 2000

export function PageLoading({
  label,
  ready,
  onCycleComplete,
}: {
  label: string
  ready?: boolean
  onCycleComplete?: (complete: true) => void
}) {
  const readyRef = useRef(ready)
  useEffect(() => {
    readyRef.current = ready
  }, [ready])

  useEffect(() => {
    if (!onCycleComplete) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const timer = window.setInterval(() => {
      if (reducedMotion.matches && readyRef.current) onCycleComplete(true)
    }, CYCLE_MS)
    return () => window.clearInterval(timer)
  }, [onCycleComplete])

  return (
    <main className={styles.page} data-page-loading>
      <LoadingIndicator label={label} onIteration={() => {
        if (readyRef.current) onCycleComplete?.(true)
      }} />
    </main>
  )
}

export function LoadingIndicator({ label, onIteration }: { label: string; onIteration?: () => void }) {
  return (
      <div className={styles.indicator} role="status">
        <span className={styles.label}>{label}</span>
        <svg className={styles.loader} width="240" height="240" viewBox="0 0 240 240" aria-hidden="true">
          <g fill="none" strokeWidth="20" strokeLinecap="round">
            <circle
              className={clsx(styles.ring, styles.ringA)}
              cx="120"
              cy="120"
              r="105"
              strokeDasharray="0 660"
              strokeDashoffset="-330"
              onAnimationIteration={onIteration}
            />
            <circle className={clsx(styles.ring, styles.ringB)} cx="120" cy="120" r="35" strokeDasharray="0 220" strokeDashoffset="-110" />
            <circle className={clsx(styles.ring, styles.ringC)} cx="85" cy="120" r="70" strokeDasharray="0 440" />
            <circle className={clsx(styles.ring, styles.ringD)} cx="155" cy="120" r="70" strokeDasharray="0 440" />
          </g>
        </svg>
      </div>
  )
}
