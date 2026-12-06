import { useMemo, useState } from 'react'
import { renderDiaryBlocks } from './diaryMarkdown'
import type { Photo } from './diaryStore'
import styles from './DiaryPage.module.css'

interface PreviewProps {
  body: string
  photos: Photo[]
  photoTick: number
  onChange: (body: string) => void
}

interface BlockEdit {
  start: number
  end: number
  original: string
  value: string
  current: string
}

export function DiaryPreview({ body, photos, photoTick, onChange }: PreviewProps) {
  const [editing, setEditing] = useState<BlockEdit | null>(null)
  const active = editing?.current === body ? editing : null
  const source = active ? active.original : body
  const blocks = useMemo(() => renderDiaryBlocks(source, photos), [source, photos, photoTick])
  const visible = blocks.length ? blocks : [{ start: 0, end: source.length, html: '' }]

  function startEditing(start: number, end: number) {
    setEditing({ start, end, original: body, current: body, value: body.slice(start, end) })
  }

  function updateBlock(value: string) {
    if (!active) return
    const current = active.original.slice(0, active.start) + value + active.original.slice(active.end)
    setEditing({ ...active, current, value })
    onChange(current)
  }

  return (
    <div className={styles.previewBlocks}>
      {visible.map(({ start, end, html }, index) => (
        <div key={start} className={styles.previewBlock}>
          {active?.start === start ? (
            <>
              <textarea
                autoFocus
                aria-label={`编辑预览第 ${index + 1} 段`}
                className={styles.blockSource}
                rows={Math.min(12, Math.max(3, active.value.split('\n').length + 1))}
                value={active.value}
                onChange={(event) => updateBlock(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !event.nativeEvent.isComposing) setEditing(null)
                }}
              />
              <button type="button" className={styles.blockDone} onClick={() => setEditing(null)}>完成</button>
            </>
          ) : (
            <>
              {html
                ? <div className={`${styles.md} ${styles.blockMarkup}`} dangerouslySetInnerHTML={{ __html: html }} />
                : <p className={styles.previewEmpty}>写下正文，即可在这里预览。</p>}
              <button
                type="button"
                className={styles.blockEdit}
                aria-label={html ? `编辑第 ${index + 1} 段` : '在预览中写正文'}
                title={html ? '编辑本段' : '在预览中写正文'}
                onClick={() => startEditing(start, end)}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m14 6 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z" />
                </svg>
              </button>
            </>
          )}
        </div>
      ))}
    </div>
  )
}
