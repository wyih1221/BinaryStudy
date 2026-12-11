import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { mindMapTags } from '../mindMapTags'
import { mindMapCharacterWidth } from '../mindMapTitle'
import styles from '../MindMapPage.module.css'

const MAX_TAG_WIDTH = 190
const TAG_CHARACTER_BUDGET = 24

export function MindMapEditorTags({ tags }: { tags: ReturnType<typeof mindMapTags> }) {
  const container = useRef<HTMLDivElement>(null)
  const measureRow = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(tags.length)
  const [preferredWidth, setPreferredWidth] = useState(MAX_TAG_WIDTH)
  const [overfull, setOverfull] = useState(false)
  const candidates = useMemo(() => {
    let units = 0
    const end = tags.findIndex(({ tag }) => {
      for (const character of tag) units += mindMapCharacterWidth(character)
      return units > TAG_CHARACTER_BUDGET
    })
    return end === -1 ? tags : tags.slice(0, end)
  }, [tags])
  const more = candidates.length < tags.length

  useLayoutEffect(() => {
    const row = measureRow.current
    const frame = container.current
    if (!row || !frame) return

    const fit = () => {
      const items = Array.from(row.children, (item) => item.getBoundingClientRect().width)
      const marker = items.pop() ?? 0
      const gap = Number.parseFloat(getComputedStyle(row).columnGap)
      const total = items.reduce((sum, width) => sum + width + gap, -gap)
      function fitWithin(limit: number) {
        if (!more && total <= limit) return { width: total, count: items.length }
        let width = marker
        let count = 0
        for (const item of items) {
          if (width + gap + item > limit) break
          width += gap + item
          count++
        }
        return { width, count }
      }
      const preferred = fitWithin(MAX_TAG_WIDTH)
      setPreferredWidth(Math.ceil(preferred.width))
      setOverfull(more || preferred.count < items.length)
      setVisible(fitWithin(frame.getBoundingClientRect().width).count)
    }

    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(frame)
    observer.observe(row)
    return () => observer.disconnect()
  }, [candidates, more])

  const chip = ({ tag, builtIn }: ReturnType<typeof mindMapTags>[number]) => (
    <span key={tag} className={styles.hubTagChip} data-built-in={builtIn || undefined}>{tag}</span>
  )
  const ellipsis = <span className={styles.focusTagEllipsis}>⋯</span>
  const fullList = tags.map(({ tag }) => tag).join('、')

  return (
    <div ref={container} className={styles.focusTags} style={{ width: preferredWidth }} data-overfull={overfull || undefined} aria-label="导图标签" title={fullList}>
      <div className={styles.focusTagLine}>
        {candidates.slice(0, visible).map(chip)}
        {visible < tags.length && ellipsis}
      </div>
      <div ref={measureRow} className={`${styles.focusTagLine} ${styles.focusTagMeasure}`} aria-hidden="true">
        {candidates.map(chip)}
        {ellipsis}
      </div>
    </div>
  )
}
