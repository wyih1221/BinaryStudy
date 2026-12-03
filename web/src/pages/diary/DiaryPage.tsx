import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useState } from 'react'
import { format } from 'date-fns'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useLocalValue } from '../../lib/useLocalList'
import styles from './DiaryPage.module.css'

const papers = { cream: '奶油米', rose: '樱花粉', blue: '天空蓝', mint: '薄荷绿' } as const
type Paper = keyof typeof papers
const paperOptions = Object.keys(papers) as Paper[]
const diaryKey = 'bh.diary'
const maxPhotos = 4
const moods = ['开心', '平静', '专注', '疲惫', '低落']

interface Photo {
  id: string
  src: string
  name: string
}

interface DiaryEntry {
  title: string
  body: string
  at: number
  date?: string
  paper?: Paper
  deleted?: boolean
  photos?: Photo[]
  mood?: string
  tags?: string[]
}

interface Draft {
  entry?: DiaryEntry
  title: string
  body: string
  date: string
  paper: Paper
  photos: Photo[]
  mood: string
  tags: string
}

function readEntries(): DiaryEntry[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(diaryKey) ?? '[]')
    return Array.isArray(stored) ? stored : []
  } catch {
    return []
  }
}

async function preparePhoto(file: File): Promise<Photo> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const ratio = Math.min(1, 960 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image processing unavailable')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { id: crypto.randomUUID(), src: canvas.toDataURL('image/webp', 0.75), name: file.name }
  } finally {
    URL.revokeObjectURL(url)
  }
}

function entryDate(entry: DiaryEntry) {
  return entry.date ?? format(entry.at, 'yyyy-MM-dd')
}

export function DiaryPage() {
  const [entries, setEntries] = useState(readEntries)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [search, setSearch] = useState('')
  const [showDeleted, setShowDeleted] = useState(false)
  const [skipDeleteConfirmation, setSkipDeleteConfirmation] = useLocalValue('bh.diary.skipDeleteConfirmation', false)
  const [pendingDelete, setPendingDelete] = useState<DiaryEntry | null>(null)
  const [rememberDeleteChoice, setRememberDeleteChoice] = useState(false)
  const [loadingPhotos, setLoadingPhotos] = useState(false)
  const [preview, setPreview] = useState<Photo | null>(null)

  function persist(next: DiaryEntry[]) {
    try {
      localStorage.setItem(diaryKey, JSON.stringify(next))
      setEntries(next)
      return true
    } catch {
      toast('无法写入本地存储，请检查浏览器空间或减少照片后重试', 'error')
      return false
    }
  }

  function edit(entry?: DiaryEntry) {
    setDraft({
      entry,
      title: entry?.title ?? '',
      body: entry?.body ?? '',
      date: entry ? entryDate(entry) : format(new Date(), 'yyyy-MM-dd'),
      paper: entry?.paper ?? 'cream',
      photos: entry?.photos ?? [],
      mood: entry?.mood ?? '',
      tags: entry?.tags?.join('、') ?? '',
    })
  }

  function save(value: Draft) {
    const title = value.title.trim()
    const body = value.body.trim()
    if (loadingPhotos) return
    if (!title && !body && !value.photos.length) {
      toast('写点什么或添加一张照片再保存吧', 'error')
      return
    }
    const tags = [...new Set(value.tags.split(/[,，、]/).map((tag) => tag.trim()).filter(Boolean))]
    const updated = { title, body, date: value.date, paper: value.paper, photos: value.photos, mood: value.mood, tags }
    const next = value.entry
      ? entries.map((item) => item === value.entry ? { ...item, ...updated } : item)
      : [...entries, { ...updated, at: Date.now() }]
    if (!persist(next)) return
    setSearch('')
    setDraft(null)
    toast('已保存手账', 'ok')
  }

  function setDeleted(entry: DiaryEntry, deleted: boolean) {
    if (!persist(entries.map((item) => item === entry ? { ...item, deleted } : item))) return false
    toast(deleted ? '已移到最近删除' : '已恢复到全部手账', 'ok')
    return true
  }

  async function addPhotos(files: File[], available: number) {
    setLoadingPhotos(true)
    const results = await Promise.allSettled(files.slice(0, available).map(preparePhoto))
    const photos = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : [])
    setDraft((current) => current && { ...current, photos: [...current.photos, ...photos] })
    setLoadingPhotos(false)
    if (photos.length < results.length) toast('有照片无法读取，请尝试 JPG、PNG 或 WebP', 'error')
    else if (files.length > available) toast(`每篇手账最多添加 ${maxPhotos} 张照片`, 'error')
  }

  function requestDelete(entry: DiaryEntry) {
    if (skipDeleteConfirmation && !entry.deleted) {
      setDeleted(entry, true)
      return
    }
    setRememberDeleteChoice(false)
    setPendingDelete(entry)
  }

  function confirmDelete() {
    if (!pendingDelete) return
    if (pendingDelete.deleted) {
      if (!persist(entries.filter((item) => item !== pendingDelete))) return
      toast('已永久删除手账', 'ok')
    } else {
      if (!setDeleted(pendingDelete, true)) return
      if (rememberDeleteChoice) setSkipDeleteConfirmation(true)
    }
    setPendingDelete(null)
  }

  const query = search.trim().toLocaleLowerCase()
  const visible = entries
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => Boolean(entry.deleted) === showDeleted &&
      [entry.title, entry.body, entry.mood, ...(entry.tags ?? [])].join('\n').toLocaleLowerCase().includes(query))
    .sort((a, b) => entryDate(b.entry).localeCompare(entryDate(a.entry)) || b.entry.at - a.entry.at || b.index - a.index)

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div className={`app-page-content ${styles.page}`}>
        {draft ? (
          <form onSubmit={(event) => { event.preventDefault(); save(draft) }}>
            <header className={`v3-page-head ${styles.header}`}>
              <h1 className="flex items-center gap-2"><PageTitleIcon route="/diary" />{draft.entry ? '编辑手账' : '写手账'}</h1>
              <div className={styles.actions}>
                <button type="button" className="bh-btn bh-btn-ghost" disabled={loadingPhotos} onClick={() => setDraft(null)}>取消</button>
                <button type="submit" className="bh-btn bh-btn-grape" disabled={loadingPhotos}>保存手账</button>
              </div>
            </header>
            <div className={styles.editor}>
              <div className={styles.details}>
                <label className="bh-field">
                  <span>标题（可选）</span>
                  <input className="bh-input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="给这篇手账起个名字" />
                </label>
                <label className="bh-field">
                  <span>日期</span>
                  <input type="date" required className="bh-input" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
                </label>
              </div>
              <fieldset className={styles.paperPicker}>
                <legend>纸色</legend>
                {paperOptions.map((paper) => (
                  <button key={paper} type="button" data-paper={paper} aria-pressed={draft.paper === paper} onClick={() => setDraft({ ...draft, paper })}>
                    {papers[paper]}
                  </button>
                ))}
              </fieldset>
              <div className={styles.details}>
                <label className="bh-field">
                  <span>标签</span>
                  <input className="bh-input" value={draft.tags} placeholder="用逗号分隔，如复盘、数据结构" onChange={(e) => setDraft({ ...draft, tags: e.target.value })} />
                </label>
                <label className="bh-field">
                  <span>心情</span>
                  <select className="bh-input" value={draft.mood} onChange={(e) => setDraft({ ...draft, mood: e.target.value })}>
                    <option value="">选择心情（可选）</option>
                    {moods.map((mood) => <option key={mood}>{mood}</option>)}
                  </select>
                </label>
              </div>
              <textarea className={styles.paper} data-paper={draft.paper} aria-label="手账正文" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} placeholder="今天学到了什么？" />
              <section className={styles.photoPanel} aria-label="手账照片">
                <div className={styles.entryHead}>
                  <h2>照片 · {draft.photos.length}/{maxPhotos}</h2>
                  <label className={styles.photoUpload}>
                    <span>{loadingPhotos ? '正在处理…' : '添加照片'}</span>
                    <input type="file" accept="image/*" multiple disabled={loadingPhotos || draft.photos.length >= maxPhotos} onChange={(event) => {
                      const files = Array.from(event.currentTarget.files ?? [])
                      event.currentTarget.value = ''
                      if (files.length) void addPhotos(files, maxPhotos - draft.photos.length)
                    }} />
                  </label>
                </div>
                <div className={styles.gallery}>
                  {draft.photos.map((photo) => (
                    <div key={photo.id}>
                      <button type="button" onClick={() => setPreview(photo)}><img src={photo.src} alt={photo.name} /></button>
                      <button type="button" className={styles.removePhoto} aria-label={`移除照片 ${photo.name}`} onClick={() => setDraft({ ...draft, photos: draft.photos.filter((item) => item.id !== photo.id) })}>×</button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </form>
        ) : (
          <>
            <header className={`v3-page-head ${styles.header}`}>
              <h1 className="flex items-center gap-2"><PageTitleIcon route="/diary" />手账</h1>
              <button type="button" className="bh-btn bh-btn-grape" onClick={() => { setShowDeleted(false); edit() }}>＋ 写手账</button>
            </header>
            <div className={styles.toolbar}>
              <div className={styles.actions} role="group" aria-label="手账列表范围">
                <button type="button" aria-pressed={!showDeleted} onClick={() => setShowDeleted(false)}>全部手账</button>
                <button type="button" aria-pressed={showDeleted} onClick={() => setShowDeleted(true)}>最近删除</button>
              </div>
              <input type="search" className="bh-input" aria-label="搜索手账" placeholder="搜索标题、正文或标签" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {visible.length ? (
              <div className={styles.entries}>
                {visible.map(({ entry, index }) => (
                  <article key={`${entry.at}-${index}`} className={styles.entry} data-paper={entry.paper ?? 'cream'}>
                    <div className={styles.entryHead}>
                      <time dateTime={entryDate(entry)}>{entryDate(entry)}</time>
                      <div className={styles.actions}>
                        {showDeleted ? (
                          <>
                            <button type="button" onClick={() => setDeleted(entry, false)}>恢复</button>
                            <button type="button" onClick={() => requestDelete(entry)}>永久删除</button>
                          </>
                        ) : (
                          <>
                            <button type="button" onClick={() => edit(entry)}>编辑</button>
                            <button type="button" onClick={() => requestDelete(entry)}>删除</button>
                          </>
                        )}
                      </div>
                    </div>
                    <h2>{entry.title || '无标题'}</h2>
                    <p>{entry.body}</p>
                    {(entry.mood || Boolean(entry.tags?.length)) && (
                      <div className={styles.tags}>
                        {entry.mood && <span>{entry.mood}</span>}
                        {entry.tags?.map((tag) => <span key={tag}>#{tag}</span>)}
                      </div>
                    )}
                    {!!entry.photos?.length && (
                      <div className={styles.gallery}>
                        {entry.photos.map((photo) => (
                          <button key={photo.id} type="button" onClick={() => setPreview(photo)}><img loading="lazy" src={photo.src} alt={photo.name} /></button>
                        ))}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <div className={styles.empty}>
                {query ? '没有匹配的手账' : showDeleted ? '最近删除为空' : '还没有手账，写下今天的一个收获吧。'}
              </div>
            )}
          </>
        )}
      </div>
      <Modal
        open={pendingDelete !== null}
        title={pendingDelete?.deleted ? '永久删除手账？' : '删除手账？'}
        onClose={() => setPendingDelete(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPendingDelete(null)}>取消</button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={confirmDelete}>{pendingDelete?.deleted ? '永久删除' : '确认删除'}</button>
          </>
        }
      >
        <p className="bh-modal-text">
          「{pendingDelete?.title || '无标题'}」{pendingDelete?.deleted ? '及其照片将被永久删除，无法恢复。' : '会移到「最近删除」，可以在那里恢复。'}
        </p>
        {!pendingDelete?.deleted && (
          <label className={styles.deletePreference}>
            <input type="checkbox" checked={rememberDeleteChoice} onChange={(event) => setRememberDeleteChoice(event.target.checked)} />
            以后移到「最近删除」时不再询问
          </label>
        )}
      </Modal>
      <Modal open={preview !== null} title="照片预览" onClose={() => setPreview(null)}>
        {preview && <img className={styles.preview} src={preview.src} alt={preview.name} />}
      </Modal>
    </main>
  )
}
