import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import {
  clearDraft,
  entryDate,
  maxPhotos,
  moodIcons,
  moods,
  paperOptions,
  papers,
  preparePhoto,
  readDraft,
  readEntries,
  writeDraft,
  writeEntries,
  type DiaryEntry,
  type Draft,
  type Photo,
} from './diaryStore'
import styles from './DiaryPage.module.css'

const DRAFT_TTL = 7 * 24 * 60 * 60 * 1000

function hasContent(form: Draft) {
  return Boolean(form.title.trim() || form.body.trim() || form.photos.length)
}

function buildInitial(atParam: string | undefined, searchParams: URLSearchParams): { form: Draft; restored: boolean } {
  const targetAt = atParam ? Number(atParam) : null
  const draft = readDraft()
  if (draft && draft.at === targetAt && Date.now() - draft.savedAt < DRAFT_TTL) {
    return { form: draft, restored: true }
  }

  if (targetAt) {
    const entry = readEntries().find((item) => item.at === targetAt)
    if (entry) {
      return {
        form: {
          at: entry.at,
          title: entry.title,
          body: entry.body,
          date: entryDate(entry),
          paper: entry.paper ?? 'cream',
          photos: entry.photos ?? [],
          mood: entry.mood ?? '',
          tags: entry.tags?.join('、') ?? '',
          savedAt: Date.now(),
        },
        restored: false,
      }
    }
  }

  const prompt = searchParams.get('prompt')
  return {
    form: {
      at: null,
      title: '',
      body: prompt ? `${prompt}\n\n` : '',
      date: searchParams.get('day') ?? format(new Date(), 'yyyy-MM-dd'),
      paper: 'cream',
      photos: [],
      mood: '',
      tags: '',
      savedAt: Date.now(),
    },
    restored: false,
  }
}

export function DiaryEditor() {
  const navigate = useNavigate()
  const location = useLocation()
  const { at: atParam } = useParams()
  const [searchParams] = useSearchParams()
  const [initial] = useState(() => buildInitial(atParam, searchParams))
  const [form, setForm] = useState<Draft>(initial.form)
  const [entries, setEntries] = useState(readEntries)
  const [touched, setTouched] = useState(initial.restored)
  const [saveState, setSaveState] = useState<'idle' | 'saved' | 'error'>('idle')
  const [loadingPhotos, setLoadingPhotos] = useState(false)
  const [preview, setPreview] = useState<Photo | null>(null)
  const [pendingDelete, setPendingDelete] = useState(false)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const restoredRef = useRef(initial.restored)
  const latest = useRef(form)
  const touchedRef = useRef(touched)
  const finished = useRef(false)
  const from = (location.state as { from?: string } | null)?.from ?? '/diary'

  const editing = atParam ? entries.find((entry) => String(entry.at) === atParam) : undefined
  const date = parseISO(form.date)
  const chars = form.body.replace(/\s/g, '').length

  useEffect(() => {
    if (restoredRef.current) {
      restoredRef.current = false
      toast('已恢复上次未保存的草稿', 'ok')
    }
  }, [])

  // 没保存的内容 500ms 后落到草稿，返回、切页都不会丢
  useEffect(() => {
    if (!touched) return
    if (!hasContent(form)) {
      clearDraft()
      setSaveState('idle')
      return
    }
    const timer = window.setTimeout(() => {
      setSaveState(writeDraft({ ...form, savedAt: Date.now() }) ? 'saved' : 'error')
    }, 500)
    return () => window.clearTimeout(timer)
  }, [form, touched])

  // 正文随内容长高，纸面不留死板的滚动框
  useEffect(() => {
    const node = bodyRef.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${Math.max(node.scrollHeight, 320)}px`
  }, [form.body])

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setTouched(true)
    setForm((current) => ({ ...current, [key]: value }))
  }

  useLayoutEffect(() => {
    latest.current = form
    touchedRef.current = touched
  }, [form, touched])

  // 浏览器后退或直接离开时，防抖还没落盘，这里补一次
  useEffect(() => () => {
    if (finished.current) return
    if (touchedRef.current && hasContent(latest.current)) {
      writeDraft({ ...latest.current, savedAt: Date.now() })
    }
  }, [])

  function leave() {
    if (hasContent(form)) {
      const ok = writeDraft({ ...form, savedAt: Date.now() })
      toast(ok ? '已保存草稿，下次可以接着写' : '草稿保存失败，建议先点保存', ok ? 'ok' : 'error')
    } else {
      clearDraft()
    }
    navigate(from, { replace: true })
  }

  async function addPhotos(files: File[]) {
    setTouched(true)
    setLoadingPhotos(true)
    const results = await Promise.allSettled(files.slice(0, maxPhotos - form.photos.length).map(preparePhoto))
    const photos = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : [])
    setForm((current) => ({ ...current, photos: [...current.photos, ...photos] }))
    setLoadingPhotos(false)
    if (photos.length < results.length) toast('有照片无法读取，请尝试 JPG、PNG 或 WebP', 'error')
    else if (files.length > maxPhotos - form.photos.length) toast(`每篇手账最多添加 ${maxPhotos} 张照片`, 'error')
  }

  function save() {
    if (!form.date) {
      toast('先选一个日期', 'error')
      return
    }
    if (!hasContent(form)) {
      toast('写点什么或添加一张照片再保存吧', 'error')
      return
    }
    const tags = [...new Set(form.tags.split(/[,，、]/).map((tag) => tag.trim()).filter(Boolean))]
    const saved: DiaryEntry = {
      at: editing?.at ?? Date.now(),
      title: form.title.trim(),
      body: form.body.trim(),
      date: form.date,
      paper: form.paper,
      photos: form.photos,
      mood: form.mood,
      tags,
    }
    const next = editing
      ? entries.map((entry) => entry.at === editing.at ? saved : entry)
      : [...entries, saved]
    if (!writeEntries(next)) {
      toast('保存失败，本地空间可能已满，请减少照片后重试', 'error')
      return
    }
    finished.current = true
    clearDraft()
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
    clearDraft()
    setPendingDelete(false)
    toast('已移到最近删除', 'ok')
    navigate('/diary', { replace: true })
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        save()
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
          <span className={styles.saveState} data-state={saveState} aria-live="polite">
            {!touched
              ? editing ? '已是最新' : '新的一页'
              : saveState === 'saved' ? '草稿已保存' : saveState === 'error' ? '草稿保存失败' : '正在保存…'}
          </span>
          <div className={styles.barActions}>
            {editing && <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPendingDelete(true)}>删除</button>}
            <button type="button" className="bh-btn bh-btn-grape" onClick={save}>保存</button>
          </div>
        </div>

        <section className={styles.sheet} data-paper={form.paper}>
          <div className={styles.sheetHead}>
            <label className={styles.dateField}>
              <input
                type="date"
                value={form.date}
                aria-label="手账日期"
                onClick={(event) => {
                  try { event.currentTarget.showPicker() } catch { /* 旧浏览器退回原生行为 */ }
                }}
                onChange={(event) => set('date', event.target.value)}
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

          <textarea
            ref={bodyRef}
            className={styles.textarea}
            value={form.body}
            onChange={(event) => set('body', event.target.value)}
            placeholder="今天发生了什么？"
            aria-label="手账正文"
          />
          <div className={styles.count}>{chars} 字</div>

          {form.photos.length > 0 && (
            <div className={styles.photos}>
              {form.photos.map((photo) => (
                <div key={photo.id}>
                  <button type="button" onClick={() => setPreview(photo)}>
                    <img src={photo.src} alt={photo.name} />
                  </button>
                  <button
                    type="button"
                    className={styles.removePhoto}
                    aria-label={`移除照片 ${photo.name}`}
                    onClick={() => set('photos', form.photos.filter((item) => item.id !== photo.id))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className={styles.tools}>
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
            </fieldset>

            <div className={styles.toolRow}>
              <label className={styles.tagsField}>
                <span>标签</span>
                <input
                  value={form.tags}
                  placeholder="复盘、数据结构"
                  onChange={(event) => set('tags', event.target.value)}
                />
              </label>

              <div className={styles.paperField}>
                <span>纸色</span>
                <div className={styles.paperPicker} role="group" aria-label="纸色">
                  {paperOptions.map((paper) => (
                    <button
                      key={paper}
                      type="button"
                      data-paper={paper}
                      aria-label={papers[paper]}
                      aria-pressed={form.paper === paper}
                      title={papers[paper]}
                      onClick={() => set('paper', paper)}
                    />
                  ))}
                </div>
              </div>

              <div className={styles.photoField}>
                <span>照片</span>
                <label className={styles.photoAdd}>
                  {loadingPhotos ? '正在处理…' : form.photos.length >= maxPhotos ? `${maxPhotos}/${maxPhotos}` : `＋ 添加 ${form.photos.length}/${maxPhotos}`}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={loadingPhotos || form.photos.length >= maxPhotos}
                    onChange={(event) => {
                      const files = Array.from(event.currentTarget.files ?? [])
                      event.currentTarget.value = ''
                      if (files.length) void addPhotos(files)
                    }}
                  />
                </label>
              </div>
            </div>
          </div>
        </section>
      </div>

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
      <Modal open={preview !== null} title="照片预览" onClose={() => setPreview(null)}>
        {preview && <img className={styles.preview} src={preview.src} alt={preview.name} />}
      </Modal>
    </main>
  )
}
