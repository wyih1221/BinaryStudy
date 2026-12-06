import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'
import { renderDiaryBlocks } from './diaryMarkdown'
import type { Photo } from './diaryStore'
import styles from './DiaryPage.module.css'

const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' })
turndown.use(gfm)
turndown.addRule('diaryPhoto', {
  filter: (node) => node.hasAttribute('data-diary-photo'),
  replacement: (_, node) => {
    const alt = node.getAttribute('data-diary-alt')?.replace(/[\[\]()]/g, '') ?? ''
    return `![${alt}](photo:${node.getAttribute('data-diary-photo')})`
  },
})
turndown.addRule('diaryMath', {
  filter: (node) => node.matches('.katex-display, .katex, .katex-error'),
  replacement: (_, node) => {
    const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent
    if (tex == null) return node.textContent ?? ''
    return node.classList.contains('katex-display') ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`
  },
})

interface PreviewProps {
  body: string
  photos: Photo[]
  photoTick: number
  onChange: (body: string) => void
  onEditPhoto: (photo: Photo, image: HTMLImageElement) => void
}

interface BlockEdit {
  start: number
  end: number
  original: string
  current: string
}

interface EditableBlockProps {
  html: string
  index: number
  end: number
  active: boolean
  onFocus: () => void
  onBlur: () => void
  onChange: (value: string) => void
  onEditPhoto: (image: HTMLImageElement) => void
}

function EditableBlock({ html, index, end, active, onFocus, onBlur, onChange, onEditPhoto }: EditableBlockProps) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element || active) return
    element.innerHTML = html
    element.querySelectorAll<HTMLElement>('.katex, .katex-display, .katex-error, [data-diary-photo]').forEach((atom) => {
      atom.contentEditable = 'false'
    })
    element.querySelectorAll<HTMLImageElement>('img[data-diary-photo]').forEach((img) => {
      img.draggable = false
      img.tabIndex = 0
      img.title = '调整图片'
    })
  }, [html, active])

  return (
    <div
      ref={ref}
      className={`${styles.md} ${styles.blockMarkup}`}
      role="textbox"
      aria-label={`预览第 ${index + 1} 段`}
      aria-multiline="true"
      data-placeholder={html ? undefined : '在这里输入正文'}
      data-diary-end={end}
      contentEditable
      onFocus={onFocus}
      onBlur={onBlur}
      onInput={(event) => {
        if (!(event.nativeEvent as InputEvent).isComposing) onChange(turndown.turndown(event.currentTarget))
      }}
      onCompositionEnd={(event) => onChange(turndown.turndown(event.currentTarget))}
      onPaste={(event) => {
        event.preventDefault()
        document.execCommand('insertText', false, event.clipboardData.getData('text/plain'))
      }}
      onDrop={(event) => event.preventDefault()}
      onClick={(event) => {
        const target = event.target as HTMLElement
        if (target.closest('a')) event.preventDefault()
        if (target instanceof HTMLImageElement && target.dataset.diaryPhoto) onEditPhoto(target)
      }}
      onKeyDown={(event) => {
        const target = event.target as HTMLElement
        if ((event.key === 'Enter' || event.key === ' ') && target instanceof HTMLImageElement && target.dataset.diaryPhoto) {
          event.preventDefault()
          onEditPhoto(target)
        }
      }}
    />
  )
}

export function DiaryPreview({ body, photos, photoTick, onChange, onEditPhoto }: PreviewProps) {
  const [editing, setEditing] = useState<BlockEdit | null>(null)
  const active = editing?.current === body ? editing : null
  const source = active ? active.original : body
  const blocks = useMemo(() => renderDiaryBlocks(source, photos), [source, photos, photoTick])
  const visible = blocks.length ? blocks : [{ start: 0, end: source.length, html: '' }]

  return (
    <div className={styles.previewBlocks}>
      {visible.map(({ start, end, html }, index) => (
        <EditableBlock
          key={start}
          html={html}
          index={index}
          end={active && start >= active.start ? end + body.length - source.length : end}
          active={active?.start === start}
          onFocus={() => setEditing({ start, end, original: body, current: body })}
          onBlur={() => setEditing(null)}
          onEditPhoto={(image) => {
            const photo = photos.find((item) => item.id === image.dataset.diaryPhoto)
            if (photo) onEditPhoto(photo, image)
          }}
          onChange={(value) => {
            const edit = active?.start === start ? active : { start, end, original: body }
            const current = edit.original.slice(0, edit.start) + value + edit.original.slice(edit.end)
            setEditing({ ...edit, current })
            onChange(current)
          }}
        />
      ))}
    </div>
  )
}
