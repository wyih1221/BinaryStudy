import { Annotation, EditorState, StateEffect, StateField, type Range } from '@codemirror/state'
import { history, historyKeymap } from '@codemirror/commands'
import { Decoration, EditorView, WidgetType, keymap } from '@codemirror/view'
import { useLayoutEffect, useRef, type MutableRefObject } from 'react'
import { photoSrc } from './photoDb'
import type { Photo } from './diaryStore'
import styles from './DiaryPage.module.css'

const external = Annotation.define<boolean>()
const refreshPhotos = StateEffect.define<null>()

interface SourceProps {
  body: string
  photos: Photo[]
  photoTick: number
  viewRef: MutableRefObject<EditorView | null>
  onChange: (body: string) => void
  onPreview: (photo: Photo) => void
  onResize: (id: string, width: number) => void
  onRemove: (photo: Photo) => void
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
      this.photo.name === other.photo.name && this.src === other.src
  }

  toDOM() {
    const wrap = document.createElement('span')
    wrap.className = styles.sourcePhoto
    wrap.contentEditable = 'false'

    const open = document.createElement('button')
    open.type = 'button'
    open.className = styles.sourcePhotoOpen
    open.setAttribute('aria-label', `查看照片 ${this.photo.name}`)
    open.onclick = () => this.actions.current.onPreview(this.photo)
    const image = document.createElement('img')
    image.src = this.src
    image.alt = this.photo.name
    open.append(image)

    const controls = document.createElement('span')
    controls.className = styles.sourcePhotoControls
    const size = document.createElement('input')
    size.type = 'range'
    size.min = '30'
    size.max = '100'
    size.step = '5'
    size.setAttribute('aria-label', `${this.photo.name} 显示宽度`)
    size.oninput = () => this.actions.current.onResize(this.photo.id, Number(size.value))

    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = '移除'
    remove.setAttribute('aria-label', `移除照片 ${this.photo.name}`)
    remove.onclick = () => this.actions.current.onRemove(this.photo)
    controls.append(size, remove)
    wrap.append(open, controls)
    this.updateDOM(wrap)
    return wrap
  }

  updateDOM(wrap: HTMLElement, _view?: EditorView, previous?: WidgetType) {
    if (previous instanceof PhotoWidget &&
      (previous.photo.id !== this.photo.id || previous.photo.name !== this.photo.name || previous.src !== this.src)) return false
    const width = this.photo.width ?? 100
    wrap.style.setProperty('--source-photo-width', `${width}%`)
    const size = wrap.querySelector('input')
    if (size) size.value = String(width)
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
          keymap.of(historyKeymap),
          EditorView.lineWrapping,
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
