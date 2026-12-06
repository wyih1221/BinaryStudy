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
  active: boolean
  onFocus: () => void
  onBlur: () => void
  onChange: (value: string) => void
}

function EditableBlock({ html, index, active, onFocus, onBlur, onChange }: EditableBlockProps) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element || active) return
    element.innerHTML = html
    element.querySelectorAll<HTMLElement>('.katex, .katex-display, .katex-error, [data-diary-photo]').forEach((atom) => {
      atom.contentEditable = 'false'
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
        if ((event.target as HTMLElement).closest('a')) event.preventDefault()
      }}
    />
  )
}

export function DiaryPreview({ body, photos, photoTick, onChange }: PreviewProps) {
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
          active={active?.start === start}
          onFocus={() => setEditing({ start, end, original: body, current: body })}
          onBlur={() => setEditing(null)}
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
