import { Annotation, EditorState, StateEffect, StateField, type Range } from '@codemirror/state'
import { history, historyKeymap, temporarilySetTabFocusMode } from '@codemirror/commands'
import { markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { Decoration, EditorView, WidgetType, keymap, placeholder } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { useLayoutEffect, useRef, type MutableRefObject } from 'react'
import { photoSrc } from './photoDb'
import { diaryPhotoAppearance } from './diaryPhotoAppearance'
import type { Photo } from './diaryStore'
import styles from './DiaryPage.module.css'

const external = Annotation.define<boolean>()
const refreshPhotos = StateEffect.define<null>()
const markdownHighlight = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--diary-syntax-keyword)', fontWeight: '700' },
  { tag: [tags.link, tags.url], color: 'var(--diary-syntax-name)', textDecoration: 'underline' },
  { tag: tags.monospace, color: 'var(--diary-syntax-string)' },
  { tag: tags.quote, color: 'var(--diary-syntax-comment)' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
])

interface SourceProps {
  body: string
  photos: Photo[]
  photoTick: number
  viewRef: MutableRefObject<EditorView | null>
  onChange: (body: string) => void
  onEditPhoto: (photo: Photo, image: HTMLImageElement) => void
}

class PhotoWidget extends WidgetType {
  constructor(
    private photo: Photo,
    private src: string,
    private actions: MutableRefObject<SourceProps>,
  ) {
    super()
  }

  eq(other: WidgetType) {
    return other instanceof PhotoWidget && this.photo.id === other.photo.id && this.photo.width === other.photo.width &&
      this.photo.ratio === other.photo.ratio && this.photo.name === other.photo.name &&
      this.photo.style === other.photo.style && this.src === other.src
  }

  toDOM() {
    const wrap = document.createElement('span')
    wrap.className = styles.sourcePhoto
    wrap.dataset.sourcePhoto = this.photo.id
    wrap.contentEditable = 'false'

    const open = document.createElement('button')
    open.type = 'button'
    open.className = `${styles.sourcePhotoOpen} ${styles.photoFrame}`
    open.setAttribute('aria-label', `调整图片 ${this.photo.name}`)
    const image = document.createElement('img')
    open.onclick = () => this.actions.current.onEditPhoto(this.photo, image)
    image.src = this.src
    image.alt = this.photo.name
    image.draggable = false
    open.append(image)

    wrap.append(open)
    this.updateDOM(wrap)
    return wrap
  }

  updateDOM(wrap: HTMLElement, _view?: EditorView, previous?: WidgetType) {
    if (previous instanceof PhotoWidget &&
      (previous.photo.id !== this.photo.id || previous.photo.name !== this.photo.name || previous.src !== this.src)) return false
    const width = this.photo.width ?? 100
    wrap.style.setProperty('--source-photo-width', `${width}%`)
    const image = wrap.querySelector('img')
    if (image) {
      const { imageCss, outline } = diaryPhotoAppearance(this.photo.style)
      if (outline) image.parentElement?.style.setProperty('--diary-photo-outline', outline)
      else image.parentElement?.style.removeProperty('--diary-photo-outline')
      image.style.cssText = imageCss
      const ratio = this.photo.ratio && Number.isFinite(this.photo.ratio) ? Math.min(5, Math.max(0.05, this.photo.ratio)) : 0
      image.style.aspectRatio = ratio ? String((1 / ratio).toFixed(4)) : ''
      image.style.objectFit = ratio ? 'fill' : ''
    }
    return true
  }
}

export function DiarySource(props: SourceProps) {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  latest.current = props
  const { viewRef, body, photos, photoTick } = props

  useLayoutEffect(() => {
    const photosField = StateField.define({
      create: decorate,
      update(value, transaction) {
        return transaction.docChanged || transaction.effects.some((effect) => effect.is(refreshPhotos))
          ? decorate(transaction.state) : value
      },
      provide: (field) => [
        EditorView.decorations.from(field),
        EditorView.atomicRanges.of((view) => view.state.field(field)),
      ],
    })

    function decorate(state: EditorState) {
      const ranges: Range<Decoration>[] = []
      for (const match of state.doc.toString().matchAll(/!\[[^\]\n]*\]\(photo:([\w-]+)\)/g)) {
        const photo = latest.current.photos.find((item) => item.id === match[1])
        const src = photo && photoSrc(photo)
        if (photo && src) ranges.push(Decoration.replace({ widget: new PhotoWidget(photo, src, latest) }).range(match.index, match.index + match[0].length))
      }
      return Decoration.set(ranges)
    }

    const view = new EditorView({
      parent: host.current ?? undefined,
      state: EditorState.create({
        doc: latest.current.body,
        extensions: [
          history(),
          markdownLanguage,
          syntaxHighlighting(markdownHighlight),
          keymap.of([
            { key: 'Tab', run: (view) => {
              view.dispatch(view.state.replaceSelection('\t'), { scrollIntoView: true, userEvent: 'input' })
              return true
            } },
            { key: 'Escape', run: temporarilySetTabFocusMode },
            ...historyKeymap,
          ]),
          EditorView.lineWrapping,
          placeholder('在这里输入正文，也可以直接拖入图片'),
          EditorView.contentAttributes.of({ 'aria-label': '手账正文', 'aria-multiline': 'true' }),
          photosField,
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(external))) {
              latest.current.onChange(update.state.doc.toString())
            }
          }),
        ],
      }),
    })
    viewRef.current = view
    return () => {
      viewRef.current = null
      view.destroy()
    }
  }, [viewRef])

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    const previous = view.state.doc.toString()
    if (previous !== body) {
      let start = 0
      while (start < previous.length && start < body.length && previous[start] === body[start]) start++
      let end = previous.length
      let nextEnd = body.length
      while (end > start && nextEnd > start && previous[end - 1] === body[nextEnd - 1]) {
        end--
        nextEnd--
      }
      view.dispatch({ changes: { from: start, to: end, insert: body.slice(start, nextEnd) }, annotations: external.of(true) })
    }
  }, [body, viewRef])

  useLayoutEffect(() => {
    viewRef.current?.dispatch({ effects: refreshPhotos.of(null) })
  }, [photos, photoTick, viewRef])

  return <div ref={host} className={styles.sourceEditor} />
}
