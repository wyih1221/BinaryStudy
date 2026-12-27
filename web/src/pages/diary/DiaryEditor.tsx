import { SegmentedSlider } from '../../components/SegmentedSlider'
import { useReveal } from '../../lib/useReveal'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { EditorView } from '@codemirror/view'
import { isolateHistory } from '@codemirror/commands'
import { format, parseISO } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { useBeforeUnload, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { UnsavedChangesDialog } from '../../components/UnsavedChangesDialog'
import { toast } from '../../lib/toast'
import { withSearch } from '../../lib/studyRoutes'
import { TagInput } from './TagInput'
import { DiaryPreview } from './DiaryPreview'
import { DiaryPhotoEditor } from './DiaryPhotoEditor'
import { DiarySource } from './DiarySource'
import { paperColorStyle } from './paperColor'
import { ensurePhotos } from './photoDb'
import { photoTokenIds, photoInsertion } from './diaryMarkdown'
import { diaryApi, diaryDetailQuery, diaryIndexQuery, photoUrl, type DiaryEntryDto, type DiaryInput } from '../../api/diary'
import { ApiError } from '../../api/http'
import { useAuth } from '../../stores/auth'
import {
  clearDraft,
  moodIcons,
  moods,
  paperOptions,
  papers,
  preparePhoto,
  presetTags,
  readCorruptedDraftStorage,
  readDrafts,
  validDiaryDay,
  writeDraft,
  type Draft,
  type Photo,
  type PhotoStyle,
} from './diaryStore'
import styles from './DiaryPage.module.css'

function hasContent(form: Draft) {
  return Boolean(form.title.trim() || form.body.trim())
}

function photoAlt(name: string) {
  return name.replace(/[[\]()]/g, '').slice(0, 40) || '照片'
}

async function toBlob(src: string) {
  const res = await fetch(src)
  if (!res.ok) throw new Error('image unavailable')
  return res.blob()
}

function withInlinePhotos(form: Draft): Draft {
  const inserted = photoTokenIds(form.body)
  const legacy = form.photos.filter((photo) => !photo.inline && !inserted.has(photo.id))
  const tokens = legacy.map((photo) => `![${photoAlt(photo.name)}](photo:${photo.id})`)
  const body = legacy.length ? [form.body, tokens.join(' ')].filter(Boolean).join('\n\n') : form.body
  return { ...form, body }
}

function initialDraft(atParam: string | undefined, searchParams: URLSearchParams): { form: Draft; restored: boolean; needsLoad: boolean } {
  const targetAt = atParam ? Number(atParam) : null
  const draftId = searchParams.get('draft')
  const draft = draftId ? readDrafts().find((item) => item.id === draftId && item.at === targetAt) : undefined
  if (draft) {
    return { form: withInlinePhotos(draft), restored: true, needsLoad: false }
  }

  const prompt = searchParams.get('prompt')
  const day = searchParams.get('day')
  return {
    form: {
      id: crypto.randomUUID(),
      at: targetAt,
      title: '',
      body: prompt ? `${prompt}\n\n` : '',
      date: day === null ? format(new Date(), 'yyyy-MM-dd') : validDiaryDay(day) ? day : '',
      paper: 'cream',
      photos: [],
      mood: '',
      tags: [],
      savedAt: Date.now(),
    },
    restored: false,
    needsLoad: targetAt !== null,
  }
}

function entryToDraft(dto: DiaryEntryDto): Draft {
  return {
    id: String(dto.id),
    at: dto.id,
    baseUpdatedAt: dto.updatedAt,
    title: dto.title,
    body: dto.body,
    date: dto.date,
    time: dto.time,
    paper: dto.paper as Draft['paper'],
    paperColor: dto.paperColor || undefined,
    photos: dto.photos.map((photo) => ({ ...photo, url: photoUrl(photo.id) })),
    mood: dto.mood,
    tags: dto.tags,
    savedAt: Date.now(),
  }
}

export function DiaryEditor() {
  const { at } = useParams()
  const [params] = useSearchParams()
  return <DiaryEditorForm key={JSON.stringify([at, params.get('draft'), params.get('prompt')])} />
}

function DiaryEditorForm() {
  const contentRef = useReveal()
  const navigate = useNavigate()
  const location = useLocation()
  const { at: atParam } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()
  const [initial] = useState(() => initialDraft(atParam, searchParams))
  const [cachedDetail] = useState(() => (
    initial.needsLoad && atParam && !Number.isNaN(Number(atParam))
      ? queryClient.getQueryData<DiaryEntryDto>(diaryDetailQuery(userId, Number(atParam)).queryKey)
      : undefined
  ))
  const [form, setForm] = useState<Draft>(() => (
    cachedDetail && !cachedDetail.deletedAt ? withInlinePhotos(entryToDraft(cachedDetail)) : initial.form
  ))
  const [loaded, setLoaded] = useState(() => !initial.needsLoad || Boolean(cachedDetail && !cachedDetail.deletedAt))
  const diaryList = useQuery(diaryIndexQuery(userId))
  const tagPool = useMemo(() => {
    const counts = new Map<string, number>()
    ;(diaryList.data ?? []).forEach((item) => item.tags?.forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1)))
    const history = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([tag]) => tag)
    return [...new Set([...history, ...presetTags])]
  }, [diaryList.data])
  const [touched, setTouched] = useState(false)
  const [loadingPhotos, setLoadingPhotos] = useState(false)
  const [conflict, setConflict] = useState<DiaryEntryDto>()
  const [saving, setSaving] = useState(false)
  const [mobilePane, setMobilePane] = useState<'source' | 'preview'>('source')
  const [photoTick, setPhotoTick] = useState(0)
  const [selectedPhoto, setSelectedPhoto] = useState<{ id: string; pane: HTMLElement } | null>(null)
  const [selectedImage, setSelectedImage] = useState<HTMLImageElement | null>(null)
  const [previewHidden, setPreviewHidden] = useState(false)
  const [dropPane, setDropPane] = useState<'source' | 'preview' | null>(null)
  const photoTask = useRef(false)
  const saveTask = useRef(false)
  const sourceRef = useRef<EditorView | null>(null)
  const restoredRef = useRef(initial.restored)
  const latest = useRef(form)
  const finished = useRef(false)
  const origin = location.state as { from?: string; fromDiaryPage?: boolean } | null
  const from = origin?.from ?? (atParam ? `/notes/${atParam}` : '/notes')

  useEffect(() => {
    if (!initial.needsLoad || !atParam) return
    if (cachedDetail) {
      if (cachedDetail.deletedAt) {
        toast('这篇笔记在最近删除里，先恢复再编辑', 'error')
        navigate('/notes', { replace: true })
      }
      return
    }
    let alive = true
    diaryApi.detail(Number(atParam))
      .then((dto) => {
        if (!alive) return
        if (dto.deletedAt) {
          toast('这篇笔记在最近删除里，先恢复再编辑', 'error')
          navigate('/notes', { replace: true })
          return
        }
        setForm(withInlinePhotos(entryToDraft(dto)))
        setLoaded(true)
      })
      .catch((error: unknown) => {
        if (!alive) return
        toast(error instanceof ApiError ? error.message : '读取笔记失败，请检查后端', 'error')
        navigate('/notes', { replace: true })
      })
    return () => { alive = false }
  }, [])

  const isSavedEntry = form.at !== null
  const needsDraftChoice = touched && (isSavedEntry || hasContent(form) || loadingPhotos)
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
    const nextSavedAt = Math.max(Date.now(), form.savedAt + 1)
    const ok = writeDraft({ ...form, savedAt: nextSavedAt }, { expectedSavedAt: form.savedAt })
    if (ok) {
      setForm((current) => ({ ...current, savedAt: nextSavedAt }))
      setTouched(false)
      toast('草稿已保存', 'ok')
      return true
    }
    const corrupted = readCorruptedDraftStorage()
    toast(
      corrupted
        ? '本地草稿数据异常，已停止覆盖，请先在草稿箱导出异常数据'
        : '草稿保存失败（可能已在其他标签页更新或本地空间不足）',
      'error',
    )
    return false
  }

  function leave() {
    if (origin?.fromDiaryPage) navigate(-1)
    else navigate(from, { replace: true })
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
    const insertedText = photoInsertion(text, before, after)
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
    if (photoTask.current || saveTask.current) return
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
    const refs: Photo[] = []
    for (const photo of next) {
      try {
        const uploaded = await diaryApi.uploadPhoto(await toBlob(photo.src ?? ''), photo.id)
        refs.push({ id: uploaded.id, name: photo.name, width: photo.width, ratio: photo.ratio, inline: true, url: uploaded.url })
      } catch {
        /* 单张失败先跳过，最后统一提示 */
      }
    }
    if (!refs.length) {
      photoTask.current = false
      setLoadingPhotos(false)
      toast('照片上传失败，请检查网络后重试', 'error')
      return
    }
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

  async function applyPhotoChanges(changes: Partial<Pick<Photo, 'width' | 'ratio'>>, source?: string) {
    const photo = form.photos.find((item) => item.id === selectedPhoto?.id)
    if (!photo) return
    const id = photo.id
    // 给新像素分配单独的 ID，放弃编辑时旧笔记和已存草稿仍引用原图。
    let updated = { ...photo, ...changes }
    if (source) {
      if (photoTask.current || saveTask.current) return
      photoTask.current = true
      setLoadingPhotos(true)
      try {
        const uploaded = await diaryApi.uploadPhoto(await toBlob(source))
        updated = { ...updated, id: uploaded.id, src: undefined, url: uploaded.url }
      } catch {
        toast('图片上传失败，请稍后重试', 'error')
        return
      } finally {
        photoTask.current = false
        setLoadingPhotos(false)
      }
    }
    setTouched(true)
    setForm((current) => ({
      ...current,
      photos: current.photos.map((photo) => photo.id === id ? updated : photo),
      body: source ? current.body.replaceAll(`](photo:${id})`, `](photo:${updated.id})`) : current.body,
    }))
    if (source) setSelectedPhoto((current) => current?.id === id ? { ...current, id: updated.id } : current)
  }

  function applyPhotoStyle(changes: PhotoStyle) {
    if (!selectedPhoto) return
    setTouched(true)
    const id = selectedPhoto.id
    setForm((current) => ({
      ...current,
      photos: current.photos.map((photo) => photo.id === id ? { ...photo, style: { ...photo.style, ...changes } } : photo),
    }))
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

  async function save(proceed?: () => void, copy = false) {
    if (loadingPhotos || photoTask.current || saveTask.current || finished.current) return
    if (!validDiaryDay(form.date)) {
      toast('请选择有效的笔记日期', 'error')
      return
    }
    if (!hasContent(form)) {
      toast('写点什么或添加一张照片再保存吧', 'error')
      return
    }
    const inserted = photoTokenIds(form.body)
    const referenced = form.photos.filter((photo) => inserted.has(photo.id))
    const photos: DiaryInput['photos'] = []
    let body = form.body
    saveTask.current = true
    setSelectedPhoto(null)
    setSaving(true)
    try {
      for (const photo of referenced) {
        // 旧数据里可能还有没上传的 dataURL，保存前补传
        if (!photo.url && photo.src) {
          const uploaded = await diaryApi.uploadPhoto(await toBlob(photo.src), photo.id)
          if (uploaded.id !== photo.id) body = body.split(`photo:${photo.id}`).join(`photo:${uploaded.id}`)
          photos.push({ id: uploaded.id, name: photo.name, width: photo.width, ratio: photo.ratio, inline: true, style: photo.style })
        } else {
          photos.push({ id: photo.id, name: photo.name, width: photo.width, ratio: photo.ratio, inline: true, style: photo.style })
        }
      }
      const input = {
        title: form.title.trim(),
        body,
        date: form.date,
        time: form.time,
        paper: form.paper,
        paperColor: form.paperColor ?? '',
        mood: form.mood,
        tags: [...new Set(form.tags.map((tag) => tag.trim()).filter(Boolean))],
        photos,
      }
      const saved = form.at && !copy
        ? await diaryApi.update(form.at, { ...input, baseUpdatedAt: form.baseUpdatedAt })
        : await diaryApi.create(input)
      queryClient.setQueryData(diaryDetailQuery(userId, saved.id).queryKey, saved)
      setConflict(undefined)
      finished.current = true
      const cleared = clearDraft(form.id, form.at, form.savedAt)
      void queryClient.invalidateQueries({ queryKey: ['diary', userId], refetchType: 'none' })
      toast(cleared ? '已保存笔记' : '笔记已保存，本地草稿未清除，请检查草稿箱', 'ok')
      if (proceed) {
        proceed()
        return
      }
      const notePath = `/notes/${saved.id}`
      if (origin?.fromDiaryPage) {
        const [pathname, search] = from.split('?')
        if (pathname === notePath) navigate(-1)
        else navigate(withSearch(notePath, new URLSearchParams(search)), { replace: true, state: { diaryFromList: true } })
      } else {
        navigate(notePath, { replace: true })
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === 40913) {
        blocker.reset?.()
        const latestEntry = error.data as DiaryEntryDto
        queryClient.setQueryData(diaryDetailQuery(userId, latestEntry.id).queryKey, latestEntry)
        setConflict(latestEntry)
        return
      }
      toast(error instanceof ApiError ? error.message : '保存失败，请稍后重试', 'error')
    } finally {
      if (!finished.current) {
        saveTask.current = false
        setSaving(false)
      }
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void save(isSavedEntry ? blocker.proceed : undefined)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })

  if (!loaded) return <main className="v3-theme min-h-screen md:ml-[260px] v41-main" aria-busy="true" />

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div ref={contentRef} className={`app-page-content ${styles.editorPage}`} aria-busy={saving} {...(saving ? { inert: '' } : {})}>
        <div className={styles.editorBar}>
          <button type="button" className={styles.back} onClick={leave}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
            返回笔记
          </button>
          <div className={styles.barActions}>
            {isSavedEntry && <button type="button" className="bh-btn bh-btn-ghost" onClick={leave}>取消</button>}
            {!isSavedEntry && <button type="button" className="bh-btn bh-btn-ghost" disabled={loadingPhotos || saving} onClick={saveDraft}>存草稿</button>}
            <button type="button" className="bh-btn bh-btn-grape" disabled={loadingPhotos || saving} onClick={() => void save()}>{saving ? '保存中' : isSavedEntry ? '保存' : '发布'}{needsDraftChoice && !saving && <span aria-label="有未保存的修改">*</span>}</button>
          </div>
        </div>

        {/* 正文和详情共用一个渐显区块。 */}
        <div>
          <section className={`v3-card ${styles.sheet}`} aria-label="撰写笔记">
            <div className={styles.sheetHead}>
              <label className={styles.dateField}>
                <input
                  type="date"
                  min="1000-01-01"
                  max="9999-12-31"
                  value={form.date}
                  aria-label="笔记日期"
                  onClick={(event) => {
                    try { event.currentTarget.showPicker() } catch { /* 旧浏览器退回原生行为 */ }
                  }}
                  onChange={(event) => changeDate(event.target.value)}
                />
                <span>{validDiaryDay(form.date) ? format(date, 'yyyy 年 M 月 d 日 · EEEE', { locale: zhCN }) : '选择日期'}</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
                  <rect x="3" y="5" width="18" height="16" rx="2" />
                  <path d="M16 3v4M8 3v4M3 11h18" />
                </svg>
              </label>
            </div>

            <input
              className={'bs-text-input ' + (styles.titleInput)}
              value={form.title}
              disabled={saving}
              onChange={(event) => set('title', event.target.value)}
              placeholder="无标题"
              aria-label="标题"
            />

            <SegmentedSlider variant="indigo" className={styles.paneSwitch} role="group" aria-label="正文视图">
              <button type="button" aria-pressed={mobilePane === 'source'} onClick={() => setMobilePane('source')}>写正文</button>
              <button type="button" aria-pressed={mobilePane === 'preview'} onClick={() => setMobilePane('preview')}>预览与编辑</button>
            </SegmentedSlider>
            <div className={styles.panes} data-mobile-pane={mobilePane} data-preview-hidden={previewHidden}>
              <section className={styles.sourcePane} aria-label="Markdown" data-photo-drop={dropPane === 'source'} {...fileDropHandlers('source')}>
                <div className={styles.paneHeading}>
                  <h2>Markdown</h2>
                  <span className={styles.headTail}>
                    <span className={styles.count}>{chars} 字</span>
                    {previewHidden && (
                      <button type="button" className={`${styles.previewToggle} ${styles.previewToggleIcon}`} aria-label="展开预览" title="展开预览" onClick={() => setPreviewHidden(false)}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
                      </button>
                    )}
                  </span>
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
                  <span className={styles.headTail}>
                    <button type="button" className={styles.previewToggle} onClick={() => setPreviewHidden(true)}>
                      收起
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                    </button>
                  </span>
                </div>
                <div className={styles.previewSurface} data-paper={form.paper} style={customPaper}>
                  <DiaryPreview body={form.body} photos={form.photos} photoTick={photoTick} onChange={(body) => set('body', body)} onEditPhoto={selectPhoto} />
                </div>
              </section>
            </div>
          </section>

          <section className={`v3-card ${styles.tools}`} aria-label="笔记详情">
            <div className={styles.paneHeading}><h2>笔记详情</h2></div>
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
                  <input className="bs-text-input"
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
      </div>

      {conflict && (
        <Modal open title="笔记版本冲突" onClose={() => { if (!saving) setConflict(undefined) }} footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={saving} onClick={() => setConflict(undefined)}>继续编辑</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={saving} onClick={() => void save(undefined, true)}>另存为副本</button>
        </>}>
          <p role="alert">原笔记已保留。你可以将当前编辑的内容另存为新笔记。</p>
          <label>服务器版本<textarea className="bh-input" readOnly rows={4} value={conflict.title + '\n' + conflict.body} /></label>
          <label>当前编辑<textarea className="bh-input" readOnly rows={4} value={form.title + '\n' + form.body} /></label>
        </Modal>
      )}
      {isSavedEntry ? (
        <UnsavedChangesDialog
          open={blocker.state === 'blocked'}
          description="不保存的话，这篇笔记会保留上次保存的版本。"
          continueLabel="继续写"
          saving={saving}
          saveDisabled={loadingPhotos}
          onContinue={() => { if (!saveTask.current) blocker.reset?.() }}
          onDiscard={() => blocker.proceed?.()}
          onSave={() => void save(blocker.proceed)}
        />
      ) : (
        <Modal
          open={blocker.state === 'blocked'}
          disablePointerDismissal
          title="保存为草稿？"
          onClose={() => { if (!saveTask.current) blocker.reset?.() }}
          footer={
            <>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={saving} onClick={() => blocker.reset?.()}>继续写</button>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={saving} onClick={() => blocker.proceed?.()}>不保存</button>
              <button type="button" className="bh-btn bh-btn-grape" disabled={loadingPhotos || saving} onClick={() => { if (saveDraft()) blocker.proceed?.() }}>保存草稿</button>
            </>
          }
        >
          <p className="bh-modal-text">本次修改尚未保存。要保存为草稿后再离开吗？</p>
        </Modal>
      )}
      {selectedPhoto && selectedImage && (
        <DiaryPhotoEditor
          key={selectedPhoto.id}
          image={selectedImage}
          photoStyle={form.photos.find((photo) => photo.id === selectedPhoto.id)?.style}
          onPhotoStyle={applyPhotoStyle}
          onApply={applyPhotoChanges}
          onDelete={removeSelectedPhoto}
          onClose={() => setSelectedPhoto(null)}
        />
      )}
    </main>
  )
}
