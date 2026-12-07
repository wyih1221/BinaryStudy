import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import styles from './Skeleton.module.css'

export function SkeletonBlock({ width, height = 14 }: {
  width?: CSSProperties['width']; height?: CSSProperties['height']
}) {
  return <span className={styles.block} style={{ width, height }} />
}

export function SkeletonRows({ count = 3 }: { count?: number }) {
  return <div className={styles.rows}>
    {Array.from({ length: count }, (_, index) => <div className={styles.row} key={index}>
      <div className={styles.lines}><SkeletonBlock width="46%" /><SkeletonBlock width="72%" height={12} /></div>
    </div>)}
  </div>
}

export function Skeleton({ pending, label, placeholder, children }: {
  pending: boolean; label: string; placeholder: ReactNode; children?: ReactNode
}) {
  const layer = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(pending)

  useLayoutEffect(() => {
    if (pending) {
      setVisible(true)
      return
    }
    if (!visible || !layer.current || !content.current) return
    const targets = Array.from(content.current.querySelectorAll<HTMLElement>('[data-reveal]'))
    const ordered = targets.map((target) => ({ target, top: target.getBoundingClientRect().top }))
      .sort((a, b) => a.top - b.top)
    const blocks = ordered.length ? ordered.map(({ target }) => target) : [content.current]
    const placeholders = [...layer.current.querySelectorAll<HTMLElement>(`.${styles.block}`)]
    const duration = 220
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const animations = reduced ? [] : [
      ...blocks.map((block, index) => block.animate(
        [{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }],
        { delay: Math.min(index, 11) * 60, duration, easing: 'ease-out', fill: 'backwards' },
      )),
      ...placeholders.map((block, index) => block.animate(
        [{ opacity: 1 }, { opacity: 0 }],
        { delay: Math.min(index, blocks.length - 1, 11) * 60, duration, fill: 'forwards' },
      )),
    ]
    if (!animations.length) {
      setVisible(false)
      return
    }
    const timer = window.setTimeout(() => setVisible(false), duration + Math.min(blocks.length - 1, 11) * 60)
    return () => {
      window.clearTimeout(timer)
      animations.forEach((animation) => animation.cancel())
    }
  }, [pending, visible])

  return <div className={styles.region} aria-busy={pending || undefined}>
    {(pending || visible) && <div ref={layer} className={styles.placeholder} data-pending={pending || undefined}>
      {pending && <span className={styles.label} role="status">{label}</span>}
      <div aria-hidden="true">{placeholder}</div>
    </div>}
    {!pending && <div ref={content}>{children}</div>}
  </div>
}
