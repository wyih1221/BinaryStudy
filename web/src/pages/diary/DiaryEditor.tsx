import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import type { EditorView } from '@codemirror/view'
import { isolateHistory } from '@codemirror/commands'
import { format, parseISO } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { useBeforeUnload, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { TagInput } from './TagInput'
import { DiaryPreview } from './DiaryPreview'
import { DiaryPhotoEditor } from './DiaryPhotoEditor'
import { DiarySource } from './DiarySource'
import { paperColorStyle } from './paperColor'
import { ensurePhotos, persistPhotos } from './photoDb'
import { endsWithDiaryPhoto, joinAdjacentPhotoLines, photoTokenIds, startsWithDiaryPhoto } from './diaryMarkdown'
import {
  clearDraft,
  entryDate,
  moodIcons,
  moods,
  paperOptions,
  papers,
  presetTags,
  preparePhoto,
  readDrafts,
  readEntries,
  writeDraft,
  writeEntries,
  type DiaryEntry,
  type Draft,
  type Photo,
} from './diaryStore'
import styles from './DiaryPage.module.css'

function hasContent(form: Draft) {
  return Boolean(form.title.trim() || form.body.trim())
}

function photoAlt(name: string) {
  return name.replace(/[[\]()]/g, '').slice(0, 40) || '照片'
}

function withInlinePhotos(form: Draft): Draft {
  const inserted = photoTokenIds(form.body)
  const legacy = form.photos.filter((photo) => !photo.inline && !inserted.has(photo.id))
  const tokens = legacy.map((photo) => `![${photoAlt(photo.name)}](photo:${photo.id})`)
  const body = legacy.length ? [form.body, tokens.join(' ')].filter(Boolean).join('\n\n') : form.body
  return { ...form, body: joinAdjacentPhotoLines(body) }
}

function buildInitial(atParam: string | undefined, searchParams: URLSearchParams): { form: Draft; restored: boolean } {
  const targetAt = atParam ? Number(atParam) : null
  const draftId = searchParams.get('draft')
  const draft = draftId ? readDrafts().find((item) => item.id === draftId && item.at === targetAt) : undefined
  if (draft) {
    return { form: withInlinePhotos(draft), restored: true }
  }

  if (targetAt) {
    const entry = readEntries().find((item) => item.at === targetAt && !item.deleted)
    if (entry) {
      return {
        form: withInlinePhotos({
          id: String(entry.at),
          at: entry.at,
          title: entry.title,
          body: entry.body,
          date: entryDate(entry),
          paper: entry.paper ?? 'cream',
          paperColor: entry.paperColor,
          photos: entry.photos ?? [],
          mood: entry.mood ?? '',
          tags: entry.tags ?? [],
          savedAt: Date.now(),
        }),
        restored: false,
      }
    }
  }

  const prompt = searchParams.get('prompt')
  return {
    form: {
      id: crypto.randomUUID(),
      at: null,
      title: '',
      body: prompt ? `${prompt}\n\n` : '',
      date: searchParams.get('day') ?? format(new Date(), 'yyyy-MM-dd'),
      paper: 'cream',
      photos: [],
      mood: '',
      tags: [],
      savedAt: Date.now(),
    },
    restored: false,
  }
}

export function DiaryEditor() {
  const { at } = useParams()
  const [params] = useSearchParams()
  return <DiaryEditorForm key={JSON.stringify([at, params.get('draft'), params.get('prompt')])} />
}

function DiaryEditorForm() {
  const navigate = useNavigate()
  const location = useLocation()
  const { at: atParam } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const [initial] = useState(() => buildInitial(atParam, searchParams))
  const [form, setForm] = useState<Draft>(initial.form)
  const [entries, setEntries] = useState(readEntries)
  const [touched, setTouched] = useState(false)
  const [loadingPhotos, setLoadingPhotos] = useState(false)
  const [mobilePane, setMobilePane] = useState<'source' | 'preview'>('source')
  const [photoTick, setPhotoTick] = useState(0)
  const [selectedPhoto, setSelectedPhoto] = useState<{ id: string; pane: HTMLElement } | null>(null)
  const [selectedImage, setSelectedImage] = useState<HTMLImageElement | null>(null)
  const [dropPane, setDropPane] = useState<'source' | 'preview' | null>(null)
  const photoTask = useRef(false)
  const [pendingDelete, setPendingDelete] = useState(false)
  const sourceRef = useRef<EditorView | null>(null)
  const restoredRef = useRef(initial.restored)
  const latest = useRef(form)
  const finished = useRef(false)
  const from = (location.state as { from?: string } | null)?.from ?? '/diary'

  const editing = entries.find((entry) => entry.at === form.at && !entry.deleted)
  const needsDraftChoice = touched && (hasContent(form) || loadingPhotos)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (finished.current || !needsDraftChoice) return false
    const currentParams = new URLSearchParams(currentLocation.search)
    const nextParams = new URLSearchParams(nextLocation.search)
    return currentLocation.pathname !== nextLocation.pathname ||
      currentParams.get('draft') !== nextParams.get('draft') ||
      currentParams.get('prompt') !== nextParams.get('prompt')
  })
  useBeforeUnload((event) => {
    if (finished.current || !needsDraftChoice) return
    event.preventDefault()
    event.returnValue = true
  })
  const date = parseISO(form.date)
  const chars = form.body.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\s/g, '').length
  const isPresetMood = (moods as readonly string[]).includes(form.mood)
  const customPaper = paperColorStyle(form.paperColor)
  const tagPool = useMemo(() => {
    const counts = new Map<string, number>()
    entries.forEach((entry) => entry.tags?.forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1)))
    const history = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([tag]) => tag)
    return [...new Set([...history, ...presetTags])]
  }, [entries])

  useEffect(() => {
    if (restoredRef.current) {
      restoredRef.current = false
      toast('已恢复上次未保存的草稿', 'ok')
    }
  }, [])

  // 照片可能只在 IndexedDB 里，读进缓存后再刷新一次缩略图和预览
  useEffect(() => {
    let alive = true
    void ensurePhotos(form.photos).then(() => {
      if (alive) setPhotoTick((tick) => tick + 1)
    })
    return () => { alive = false }
  }, [form.photos])

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setTouched(true)
    setForm((current) => ({ ...current, [key]: value }))
  }

  function changeDate(value: string) {
    set('date', value)
    const params = new URLSearchParams(searchParams)
    if (value) params.set('day', value)
    else params.delete('day')
    setSearchParams(params, { replace: true, state: location.state })
  }

  useLayoutEffect(() => {
    latest.current = form
  }, [form])

  function saveDraft() {
    if (!hasContent(form)) {
      toast('写点什么或添加一张照片再存草稿吧', 'error')
      return false
    }
    const ok = writeDraft({ ...form, savedAt: Date.now() })
    if (ok) setTouched(false)
    toast(ok ? '草稿已保存' : '草稿保存失败，请检查本地空间', ok ? 'ok' : 'error')
    return ok
  }

  function leave() {
    navigate(from, { replace: true })
  }

  /** 在光标处插入一段文本，并把光标放到插入内容后面 */
  function insertAtCursor(text: string, position?: number) {
    const view = sourceRef.current
    const selection = view?.state.selection.main
    const body = latest.current.body
    const start = position ?? selection?.from ?? body.length
    const end = position ?? selection?.to ?? start
    const before = body.slice(0, start)
    const after = body.slice(end)
    const lead = endsWithDiaryPhoto.test(before) ? ' ' : before && !before.endsWith('\n') ? '\n\n' : ''
    const tail = startsWithDiaryPhoto.test(after) ? ' ' : after && !after.startsWith('\n') ? '\n\n' : ''
    const insertedText = `${lead}${text}${tail}`
    if (view) {
      view.dispatch({
        changes: { from: start, to: end, insert: insertedText },
        selection: { anchor: start + insertedText.length },
        scrollIntoView: true,
      })
      if (position === undefined && view.dom.getClientRects().length) view.focus()
    } else {
      set('body', before + insertedText + after)
    }
  }

  async function addPhotos(files: File[], position?: number) {
    if (photoTask.current) return
    photoTask.current = true
    const original = latest.current.body
    setTouched(true)
    setLoadingPhotos(true)
    const results = await Promise.allSettled(files.map(preparePhoto))
    const prepared = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : [])
    if (!prepared.length) {
      photoTask.current = false
      setLoadingPhotos(false)
      toast('照片读取失败，请尝试 JPG、PNG 或 WebP', 'error')
      return
    }
    const next: Photo[] = prepared.map((photo) => ({ ...photo, width: 100, inline: true }))
    // 先落 IndexedDB，条目和草稿里只留引用，避免 localStorage 被撑爆
    const stored = await persistPhotos(next)
    const refs: Photo[] = next.map((photo) => stored.has(photo.id)
      ? { id: photo.id, name: photo.name, width: photo.width, inline: true }
      : photo)
    const tokens = refs.map((photo) => `![${photoAlt(photo.name)}](photo:${photo.id})`).join(' ')
    setForm((current) => ({ ...current, photos: [...current.photos, ...refs] }))
    setLoadingPhotos(false)
    photoTask.current = false
    insertAtCursor(tokens, original === latest.current.body ? position : undefined)
    if (prepared.length < results.length) toast('有照片无法读取，请尝试 JPG、PNG 或 WebP', 'error')
  }

  function fileDropHandlers(pane: 'source' | 'preview') {
    return {
      onDragOverCapture(event: DragEvent<HTMLElement>) {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = photoTask.current ? 'none' : 'copy'
        setDropPane(pane)
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropPane(null)
      },
      onDropCapture(event: DragEvent<HTMLElement>) {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        setDropPane(null)
        const files = Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith('image/'))
        if (!files.length) {
          toast('请拖入图片文件', 'error')
          return
        }
        const target = event.target as Element
        const position = pane === 'source'
          ? sourceRef.current?.posAtCoords({ x: event.clientX, y: event.clientY })
          : target.closest<HTMLElement>('[data-diary-end]')?.dataset.diaryEnd
        void addPhotos(files, position == null ? latest.current.body.length : Number(position))
      },
    }
  }

  useLayoutEffect(() => {
    if (!selectedPhoto) return
    const id = CSS.escape(selectedPhoto.id)
    setSelectedImage(selectedPhoto.pane.querySelector<HTMLImageElement>(`[data-source-photo="${id}"] img, img[data-diary-photo="${id}"]`))
  }, [selectedPhoto, form.photos, form.body])

  function selectPhoto(photo: Photo, image: HTMLImageElement) {
    const pane = image.closest('section')
    if (!pane) return
    setSelectedImage(image)
    setSelectedPhoto({ id: photo.id, pane })
  }

  async function applyPhotoChanges(changes: Partial<Pick<Photo, 'width' | 'height'>>, source?: string) {
    const photo = form.photos.find((item) => item.id === selectedPhoto?.id)
    if (!photo) return
    const id = photo.id
    // 给新像素分配单独的 ID，放弃编辑时旧手账和已存草稿仍引用原图。
    let updated = { ...photo, ...changes }
    if (source) {
      updated = { ...updated, id: crypto.randomUUID(), src: source }
      if ((await persistPhotos([updated])).has(updated.id)) updated = { ...updated, src: undefined }
    }
    setTouched(true)
    setForm((current) => ({
      ...current,
      photos: current.photos.map((photo) => photo.id === id ? updated : photo),
      body: source ? current.body.replaceAll(`](photo:${id})`, `](photo:${updated.id})`) : current.body,
    }))
    if (source) setSelectedPhoto((current) => current?.id === id ? { ...current, id: updated.id } : current)
  }

  function removeSelectedPhoto() {
    if (!selectedPhoto) return
    const view = sourceRef.current
    const body = view?.state.doc.toString() ?? latest.current.body
    const matches = [...body.matchAll(/!\[[^\]\n]*\]\(photo:([\w-]+)\)/g)].filter((match) => match[1] === selectedPhoto.id)
    setSelectedPhoto(null)
    if (!matches.length) return
    if (!view) {
      set('body', body.replace(/!\[[^\]\n]*\]\(photo:([\w-]+)\)/g, (token, id) => id === selectedPhoto.id ? '' : token))
      return
    }
    view.dispatch({
      changes: matches.map((match) => ({ from: match.index, to: match.index + match[0].length })),
      selection: { anchor: matches[0].index },
      annotations: isolateHistory.of('full'),
      userEvent: 'delete',
    })
    if (view.dom.getClientRects().length) view.focus()
  }

  async function save() {
    if (loadingPhotos) return
    if (!form.date) {
      toast('先选一个日期', 'error')
      return
    }
    if (!hasContent(form)) {
      toast('写点什么或添加一张照片再保存吧', 'error')
      return
    }
    const inserted = photoTokenIds(form.body)
    const referencedPhotos = form.photos.filter((photo) => inserted.has(photo.id))
    const persisted = await persistPhotos(referencedPhotos)
    const photos = referencedPhotos.map((photo) => persisted.has(photo.id)
      ? { id: photo.id, name: photo.name, width: photo.width, height: photo.height, inline: true }
      : { ...photo, inline: true })
    const saved: DiaryEntry = {
      at: editing?.at ?? Date.now(),
      title: form.title.trim(),
      body: form.body.trim(),
      date: form.date,
      paper: form.paper,
      paperColor: form.paperColor,
      photos,
      mood: form.mood,
      tags: [...new Set(form.tags.map((tag) => tag.trim()).filter(Boolean))],
    }
    const next = editing
      ? entries.map((entry) => entry.at === editing.at ? saved : entry)
      : [...entries, saved]
    if (!writeEntries(next)) {
      toast('保存失败，本地空间可能已满，请减少照片后重试', 'error')
      return
    }
    finished.current = true
    clearDraft(form.id, form.at)
    setEntries(next)
    toast('已保存手账', 'ok')
    navigate(`/diary?day=${saved.date}&at=${saved.at}`, { replace: true })
  }

  function remove() {
    if (!editing) return
    if (!writeEntries(entries.map((entry) => entry.at === editing.at ? { ...entry, deleted: true } : entry))) {
      toast('删除失败，请稍后重试', 'error')
      return
    }
    finished.current = true
    clearDraft(form.id, form.at)
    setPendingDelete(false)
    toast('已移到最近删除', 'ok')
    navigate('/diary', { replace: true })
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void save()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div className={`app-page-content ${styles.editorPage}`}>
        <div className={styles.editorBar}>
          <button type="button" className={styles.back} onClick={leave}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
            返回手账
          </button>
          <div className={styles.barActions}>
            {editing && <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPendingDelete(true)}>删除</button>}
            <button type="button" className="bh-btn bh-btn-ghost" disabled={loadingPhotos} onClick={saveDraft}>存草稿</button>
            <button type="button" className="bh-btn bh-btn-grape" disabled={loadingPhotos} onClick={() => void save()}>保存</button>
          </div>
        </div>

        <section className={styles.sheet} aria-label="撰写手账">
          <div className={styles.sheetHead}>
            <label className={styles.dateField}>
              <input
                type="date"
                value={form.date}
                aria-label="手账日期"
                onClick={(event) => {
                  try { event.currentTarget.showPicker() } catch { /* 旧浏览器退回原生行为 */ }
                }}
                onChange={(event) => changeDate(event.target.value)}
              />
              <span>{date.getTime() ? format(date, 'yyyy 年 M 月 d 日 · EEEE', { locale: zhCN }) : '选择日期'}</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
                <rect x="3" y="5" width="18" height="16" rx="2" />
                <path d="M16 3v4M8 3v4M3 11h18" />
              </svg>
            </label>
          </div>

          <input
            className={styles.titleInput}
            value={form.title}
            onChange={(event) => set('title', event.target.value)}
            placeholder="无标题"
            aria-label="标题"
          />

          <div className={styles.paneSwitch} role="group" aria-label="正文视图">
            <button type="button" aria-pressed={mobilePane === 'source'} onClick={() => setMobilePane('source')}>写正文</button>
            <button type="button" aria-pressed={mobilePane === 'preview'} onClick={() => setMobilePane('preview')}>预览与编辑</button>
          </div>
          <div className={styles.panes} data-mobile-pane={mobilePane}>
            <section className={styles.sourcePane} aria-label="原文" data-photo-drop={dropPane === 'source'} {...fileDropHandlers('source')}>
              <div className={styles.paneHeading}>
                <h2>原文</h2>
                <span className={styles.count}>{chars} 字</span>
              </div>
              <DiarySource
                viewRef={sourceRef}
                body={form.body}
                photos={form.photos}
                photoTick={photoTick}
                onChange={(body) => set('body', body)}
                onEditPhoto={selectPhoto}
              />
            </section>
            <section className={styles.previewPane} aria-label="实时预览" data-photo-drop={dropPane === 'preview'} {...fileDropHandlers('preview')}>
              <div className={styles.paneHeading}>
                <h2>实时预览</h2>
                <span>点击正文直接编辑</span>
              </div>
              <div className={styles.previewSurface} data-paper={form.paper} style={customPaper}>
                <DiaryPreview body={form.body} photos={form.photos} photoTick={photoTick} onChange={(body) => set('body', body)} onEditPhoto={selectPhoto} />
              </div>
            </section>
          </div>
        </section>

        <section className={styles.tools} aria-label="手账详情">
          <div className={styles.paneHeading}><h2>手账详情</h2></div>
            <fieldset className={styles.moodPicker}>
              <legend>心情</legend>
              {moods.map((mood) => (
                <button
                  key={mood}
                  type="button"
                  aria-pressed={form.mood === mood}
                  onClick={() => set('mood', form.mood === mood ? '' : mood)}
                >
                  <span aria-hidden="true">{moodIcons[mood]}</span>
                  {mood}
                </button>
              ))}
              <label className={styles.moodCustom}>
                <span>自定义</span>
                <input
                  value={isPresetMood ? '' : form.mood}
                  aria-label="自定义心情"
                  onChange={(event) => set('mood', event.target.value)}
                />
              </label>
            </fieldset>

            <div className={styles.toolRow}>
              <div className={styles.tagsField}>
                <span>标签</span>
                <TagInput value={form.tags} onChange={(tags) => set('tags', tags)} suggestions={tagPool} />
              </div>

              <div className={styles.paperField}>
                <span>纸色</span>
                <div className={styles.paperPicker} role="group" aria-label="纸色">
                  {paperOptions.map((paper) => (
                    <button
                      key={paper}
                      type="button"
                      data-paper={paper}
                      aria-label={papers[paper]}
                      aria-pressed={!customPaper && form.paper === paper}
                      title={papers[paper]}
                      onClick={() => {
                        setTouched(true)
                        setForm((current) => ({ ...current, paper, paperColor: undefined }))
                      }}
                    />
                  ))}
                  <input
                    type="color"
                    className={styles.customColor}
                    aria-label="自定义纸色"
                    value={customPaper && form.paperColor ? form.paperColor : '#fcf3dd'}
                    onChange={(event) => set('paperColor', event.target.value)}
                  />
                </div>
              </div>

              <div className={styles.photoField}>
                <span>照片</span>
                <label className={styles.photoAdd}>
                  {loadingPhotos ? '正在处理…' : '＋ 添加照片'}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={loadingPhotos}
                    onChange={(event) => {
                      const files = Array.from(event.currentTarget.files ?? [])
                      event.currentTarget.value = ''
                      if (files.length) void addPhotos(files)
                    }}
                  />
                </label>
              </div>
            </div>
        </section>
      </div>

      <Modal
        open={blocker.state === 'blocked'}
        title="保存为草稿？"
        onClose={() => blocker.reset?.()}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => blocker.reset?.()}>继续写</button>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => blocker.proceed?.()}>不保存</button>
            <button type="button" className="bh-btn bh-btn-grape" disabled={loadingPhotos} onClick={() => { if (saveDraft()) blocker.proceed?.() }}>保存草稿</button>
          </>
        }
      >
        <p className="bh-modal-text">本次修改尚未保存。要保存为草稿后再离开吗？</p>
      </Modal>
      <Modal
        open={pendingDelete}
        title="删除手账？"
        onClose={() => setPendingDelete(false)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPendingDelete(false)}>取消</button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={remove}>确认删除</button>
          </>
        }
      >
        <p className="bh-modal-text">「{editing?.title || '无标题'}」会移到「最近删除」，可以在那里恢复。</p>
      </Modal>
      {selectedPhoto && selectedImage && <DiaryPhotoEditor image={selectedImage} onApply={applyPhotoChanges} onDelete={removeSelectedPhoto} onClose={() => setSelectedPhoto(null)} />}
    </main>
  )
}
