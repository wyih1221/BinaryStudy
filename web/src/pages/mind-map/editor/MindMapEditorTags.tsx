import { useLayoutEffect, useRef, useState } from 'react'
import type { mindMapTags } from '../mindMapTags'
import styles from '../MindMapPage.module.css'

const MAX_TAG_WIDTH = 190

export function MindMapEditorTags({ tags }: { tags: ReturnType<typeof mindMapTags> }) {
  const container = useRef<HTMLDivElement>(null)
  const measureRow = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(tags.length)
  const [preferredWidth, setPreferredWidth] = useState(MAX_TAG_WIDTH)
  const [overfull, setOverfull] = useState(false)

  useLayoutEffect(() => {
    const row = measureRow.current
    const frame = container.current
    if (!row || !frame) return

    const fit = () => {
      const items = Array.from(row.children, (item) => item.getBoundingClientRect().width)
      const marker = items.pop() ?? 0
      const gap = Number.parseFloat(getComputedStyle(row).columnGap)
      const total = items.reduce((sum, width) => sum + width + gap, -gap)
      setPreferredWidth(Math.min(MAX_TAG_WIDTH, Math.ceil(total)))
      setOverfull(total > MAX_TAG_WIDTH)
      const limit = frame.getBoundingClientRect().width
      if (total <= limit) {
        setVisible(items.length)
        return
      }
      let width = marker
      let count = 0
      for (const item of items) {
        if (width + gap + item > limit) break
        width += gap + item
        count++
      }
      setVisible(count)
    }

    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(frame)
    observer.observe(row)
    return () => observer.disconnect()
  }, [tags])

  const chip = ({ tag, builtIn }: ReturnType<typeof mindMapTags>[number]) => (
    <span key={tag} className={styles.hubTagChip} data-built-in={builtIn || undefined}>{tag}</span>
  )
  const ellipsis = <span className={styles.focusTagEllipsis}>⋯</span>
  const fullList = tags.map(({ tag }) => tag).join('、')

  return (
    <div ref={container} className={styles.focusTags} style={{ width: preferredWidth }} data-overfull={overfull || undefined} aria-label="导图标签" title={fullList}>
      <div className={styles.focusTagLine}>
        {tags.slice(0, visible).map(chip)}
        {visible < tags.length && ellipsis}
      </div>
      <div ref={measureRow} className={`${styles.focusTagLine} ${styles.focusTagMeasure}`} aria-hidden="true">
        {tags.map(chip)}
        {ellipsis}
      </div>
    </div>
  )
}
