import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'
import { renderDiaryBlocks } from './diaryMarkdown'
import { hydrateMermaidBlocks } from '../../lib/mermaid'
import type { Photo } from './diaryStore'
import styles from './DiaryPage.module.css'

const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' })
const tabMarkup = '<span data-diary-tab>&#9;</span>'

function toMarkdown(element: HTMLElement) {
  if (!element.querySelector('[data-diary-tab]')) return turndown.turndown(element)
  const copy = element.cloneNode(true) as HTMLElement
  let marker = '\uE000'
  while (copy.textContent?.includes(marker)) marker += '\uE001'
  copy.querySelectorAll('[data-diary-tab]').forEach((tab) => tab.replaceWith(marker))
  return turndown.turndown(copy).replaceAll(marker, '\t')
}

turndown.use(gfm)
turndown.addRule('diaryMark', {
  filter: 'mark',
  replacement: (content) => `==${content}==`,
})
turndown.addRule('diaryStrike', {
  filter: 'del',
  replacement: (content) => `~~${content}~~`,
})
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
turndown.addRule('diaryMermaid', {
  filter: (node) => node.hasAttribute('data-mermaid-source'),
  replacement: (_, node) => {
    const source = node.getAttribute('data-mermaid-source') ?? ''
    return `\n\n\`\`\`mermaid\n${source}\n\`\`\`\n\n`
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
  const leaveOnTab = useRef(false)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element || active) return
    element.innerHTML = html
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const textNodes: Text[] = []
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      if (node.data.includes('\t') && !node.parentElement?.closest('.katex, .katex-display, .katex-error')) textNodes.push(node)
    }
    for (const node of textNodes) {
      const replacement = document.createDocumentFragment()
      node.data.split('\t').forEach((part, index) => {
        if (index) {
          const tab = document.createElement('span')
          tab.dataset.diaryTab = ''
          tab.textContent = '\t'
          replacement.append(tab)
        }
        replacement.append(part)
      })
      node.replaceWith(replacement)
    }
    element.querySelectorAll<HTMLElement>('.katex, .katex-display, .katex-error, [data-diary-photo]').forEach((atom) => {
      atom.contentEditable = 'false'
    })
    element.querySelectorAll<HTMLImageElement>('img[data-diary-photo]').forEach((img) => {
      img.draggable = false
      img.tabIndex = 0
      img.title = '调整图片'
    })
    return hydrateMermaidBlocks(element, { diagramClass: styles.mermaidDiagram, editable: true })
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
      onBlur={(event) => {
        leaveOnTab.current = false
        if (event.relatedTarget instanceof Element && event.relatedTarget.closest('[aria-label="图片调整"]')) return
        onBlur()
      }}
      onInput={(event) => {
        if (!(event.nativeEvent as InputEvent).isComposing) onChange(toMarkdown(event.currentTarget))
      }}
      onCompositionEnd={(event) => onChange(toMarkdown(event.currentTarget))}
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
        const allowTabNavigation = leaveOnTab.current
        leaveOnTab.current = event.key === 'Escape'
        if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey &&
          !event.nativeEvent.isComposing && event.target === event.currentTarget && !allowTabNavigation) {
          event.preventDefault()
          document.execCommand('insertHTML', false, tabMarkup)
        }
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
            if (photo) {
              setEditing(null)
              onEditPhoto(photo, image)
            }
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
