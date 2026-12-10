// 把旧版本存在 localStorage / IndexedDB 的手账一次性搬到账号里。
// 用 bh.diary.importMap 记录「本地时间戳 -> 服务端 id」，失败重试不会重复导入。
import { diaryApi, type DiaryInput } from '../../api/diary'
import { entryDate, readEntries, remapDrafts } from './diaryStore'
import { ensurePhotos, photoSrc } from './photoDb'

const IMPORT_FLAG = 'bh.diary.imported'
const IMPORT_MAP = 'bh.diary.importMap'

function readMap(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(IMPORT_MAP) ?? '{}')
    return raw && typeof raw === 'object' ? raw as Record<string, number> : {}
  } catch {
    return {}
  }
}

function writeMap(map: Record<string, number>) {
  try {
    localStorage.setItem(IMPORT_MAP, JSON.stringify(map))
  } catch {
    /* 隐私模式忽略 */
  }
}

async function toBlob(src: string) {
  const res = await fetch(src)
  if (!res.ok) throw new Error('photo unavailable')
  return res.blob()
}

let running: Promise<number> | null = null

export function importLocalDiary(): Promise<number> {
  if (!running) {
    running = runImport().finally(() => { running = null })
  }
  return running
}

async function runImport(): Promise<number> {
  try {
    if (localStorage.getItem(IMPORT_FLAG) === '1') return 0
  } catch {
    return 0
  }
  const local = readEntries()
  if (!local.length) {
    try { localStorage.setItem(IMPORT_FLAG, '1') } catch { /* ignore */ }
    return 0
  }

  const map = readMap()
  let imported = 0
  for (const entry of local) {
    const key = String(entry.at)
    if (map[key]) continue
    await ensurePhotos(entry.photos ?? [])
    const photos: DiaryInput['photos'] = []
    let body = entry.body
    for (const photo of entry.photos ?? []) {
      const src = photoSrc(photo)
      if (!src) continue
      const uploaded = await diaryApi.uploadPhoto(await toBlob(src), photo.id)
      if (uploaded.id !== photo.id) body = body.split(`photo:${photo.id}`).join(`photo:${uploaded.id}`)
      photos.push({ id: uploaded.id, name: photo.name, width: photo.width, ratio: photo.ratio, inline: photo.inline, style: photo.style })
    }
    // 正文里没引用的照片补一行，不然保存后既不在正文也不在相册
    const inserted = new Set([...body.matchAll(/\(photo:([\w-]+)\)/g)].map((match) => match[1]))
    const missing = photos.filter((photo) => photo.inline && !inserted.has(photo.id))
    if (missing.length) {
      body = [body, ...missing.map((photo) => `![${photo.name.replace(/[[\]()]/g, '')}](photo:${photo.id})`)].filter(Boolean).join('\n\n')
    }
    const saved = await diaryApi.create({
      title: entry.title,
      body,
      date: entryDate(entry),
      paper: entry.paper ?? 'cream',
      paperColor: entry.paperColor ?? '',
      mood: entry.mood ?? '',
      tags: entry.tags ?? [],
      photos,
    })
    if (entry.deleted) await diaryApi.remove(saved.id)
    map[key] = saved.id
    writeMap(map)
    imported += 1
  }

  remapDrafts(map)
  try { localStorage.setItem(IMPORT_FLAG, '1') } catch { /* ignore */ }
  return imported
}
