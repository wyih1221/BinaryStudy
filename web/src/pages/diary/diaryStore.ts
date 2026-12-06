// 手账的数据与图片处理。交互模型参考 Mini Diary（samuelmeuli/mini-diary, MIT, 1090★）：
// 左侧日历 + 搜索定位日期，右侧整页纸面写作，输入即自动保存草稿。
import { format, startOfDay, subDays } from 'date-fns'

const ENTRIES_KEY = 'bh.diary'
const DRAFT_KEY = 'bh.diary.draft'
const SKIP_DELETE_KEY = 'bh.diary.skipDeleteConfirmation'

export const papers = { cream: '奶油米', rose: '樱花粉', blue: '天空蓝', mint: '薄荷绿' } as const
export type Paper = keyof typeof papers
export const paperOptions = Object.keys(papers) as Paper[]

export const moods = ['开心', '平静', '专注', '疲惫', '低落'] as const
export const moodIcons: Record<string, string> = {
  开心: '☀️',
  平静: '🍃',
  专注: '🎯',
  疲惫: '🌙',
  低落: '🌧️',
}

export const maxPhotos = 4

export interface Photo {
  id: string
  src: string
  name: string
}

export interface DiaryEntry {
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

export interface Draft {
  at: number | null
  title: string
  body: string
  date: string
  paper: Paper
  photos: Photo[]
  mood: string
  tags: string
  savedAt: number
}

export function readEntries(): DiaryEntry[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(ENTRIES_KEY) ?? '[]')
    return Array.isArray(stored) ? (stored as DiaryEntry[]) : []
  } catch {
    return []
  }
}

/** 写入失败（多半是照片太多撑爆配额）返回 false，由调用方提示 */
export function writeEntries(next: DiaryEntry[]): boolean {
  try {
    localStorage.setItem(ENTRIES_KEY, JSON.stringify(next))
    return true
  } catch {
    return false
  }
}

export function entryDate(entry: DiaryEntry): string {
  return entry.date ?? format(new Date(entry.at), 'yyyy-MM-dd')
}

export function sortEntries(list: DiaryEntry[]) {
  return list
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => entryDate(b.entry).localeCompare(entryDate(a.entry)) || b.entry.at - a.entry.at || b.index - a.index)
    .map(({ entry }) => entry)
}

export function activeEntries(entries: DiaryEntry[]) {
  return entries.filter((entry) => !entry.deleted)
}

/** 连续记录：今天还没写就从昨天往前数，避免早上打开看到 0 天 */
export function computeStreak(entries: DiaryEntry[], today: Date): number {
  const days = new Set(activeEntries(entries).map(entryDate))
  let cursor = startOfDay(today)
  if (!days.has(format(cursor, 'yyyy-MM-dd'))) cursor = subDays(cursor, 1)
  let streak = 0
  while (days.has(format(cursor, 'yyyy-MM-dd'))) {
    streak += 1
    cursor = subDays(cursor, 1)
  }
  return streak
}

export function readDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const draft = JSON.parse(raw) as Draft
    return typeof draft?.body === 'string' && typeof draft?.title === 'string' ? draft : null
  } catch {
    return null
  }
}

export function writeDraft(draft: Draft): boolean {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

export function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY)
  } catch {
    /* 隐私模式忽略 */
  }
}

export function readSkipDelete(): boolean {
  try {
    return localStorage.getItem(SKIP_DELETE_KEY) === 'true'
  } catch {
    return false
  }
}

export function writeSkipDelete(value: boolean) {
  try {
    localStorage.setItem(SKIP_DELETE_KEY, String(value))
  } catch {
    /* 隐私模式忽略 */
  }
}

/** 缩到 960px 长边再转 WebP，避免照片把 localStorage 撑满 */
export async function preparePhoto(file: File): Promise<Photo> {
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
