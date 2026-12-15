// 笔记的数据与图片处理。交互模型参考 Mini Diary（samuelmeuli/mini-diary, MIT, 1090★）：
// 左侧日历 + 搜索定位日期，右侧整页纸面写作，输入即自动保存草稿。
import { format, startOfDay, subDays } from 'date-fns'
import { useAuth } from '../../stores/auth'
import type { NodeStyle } from '../mind-map/editor/model'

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

/** 写标签时给 # 弹窗用的候选词，历史标签会排在前面 */
export const presetTags = [
  '数据结构', '计算机网络', '操作系统', '计算机组成原理',
  '数学', '英语', '政治', '真题', '复盘', '错题',
  '开心', '平静', '专注', '疲惫', '低落',
]

export type PhotoStyle = Pick<NodeStyle, 'shape' | 'radius' | 'borderColor' | 'borderWidth'>

export interface Photo {
  id: string
  name: string
  /** 服务端地址；有值时优先用它显示 */
  url?: string
  /** 旧数据直接存 dataURL；新数据落 IndexedDB，这里只在内存里出现 */
  src?: string
  /** 正文里的显示宽度（百分比） */
  width?: number
  /** 高 / 宽，跟容器宽度无关；省略时按原图比例 */
  ratio?: number
  /** 新流程插入正文的照片；旧照片没有这个标记，仍按末尾相册展示 */
  inline?: boolean
  style?: PhotoStyle
}

export interface DiaryEntry {
  title: string
  body: string
  /** 服务端 id；本地旧数据里是创建时间戳 */
  at: number
  createdAt?: string
  date?: string
  time?: string
  paper?: Paper
  paperColor?: string
  deleted?: boolean
  photos?: Photo[]
  mood?: string
  tags?: string[]
}

export interface Draft {
  ownerId?: number
  id: string
  at: number | null
  title: string
  body: string
  date: string
  time?: string
  paper: Paper
  paperColor?: string
  photos: Photo[]
  mood: string
  tags: string[]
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

function storedDrafts(): Draft[] {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return []
    const stored = JSON.parse(raw) as Draft | Draft[]
    return (Array.isArray(stored) ? stored : [stored]).flatMap((draft) => {
      if (typeof draft?.body !== 'string' || typeof draft?.title !== 'string') return []
      const tags = draft.tags as string[] | string | undefined
      return [{
        ...draft,
        id: draft.id ?? (draft.at === null ? 'new' : String(draft.at)),
        tags: Array.isArray(tags) ? tags : typeof tags === 'string' ? tags.split(/[,，、]/).map((tag) => tag.trim()).filter(Boolean) : [],
      }]
    }).sort((a, b) => b.savedAt - a.savedAt)
  } catch {
    return []
  }
}

export function readDrafts(): Draft[] {
  const owner = useAuth.getState().user?.id
  return storedDrafts().filter(draft => draft.ownerId === undefined || draft.ownerId === owner)
}

function otherDrafts(id: string, at: Draft['at']) {
  const owner = useAuth.getState().user?.id
  return storedDrafts().filter(item => (item.ownerId !== undefined && item.ownerId !== owner)
    || (item.id !== id && (at === null || item.at !== at)))
}

export function writeDraft(draft: Draft): boolean {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify([{ ...draft, ownerId: useAuth.getState().user?.id }, ...otherDrafts(draft.id, draft.at)]))
    return true
  } catch {
    return false
  }
}

export function clearDraft(id: string, at: Draft['at'] = null) {
  try {
    const remaining = otherDrafts(id, at)
    if (remaining.length) localStorage.setItem(DRAFT_KEY, JSON.stringify(remaining))
    else localStorage.removeItem(DRAFT_KEY)
    return true
  } catch {
    return false
  }
}

/** 导入后把草稿指向服务端 id */
export function remapDrafts(map: Record<string, number>) {
  try {
    const drafts = storedDrafts().map((draft) => {
      if (draft.ownerId !== undefined && draft.ownerId !== useAuth.getState().user?.id) return draft
      if (draft.at === null) return draft
      const mapped = map[String(draft.at)]
      return mapped ? { ...draft, at: mapped, id: String(mapped) } : draft
    })
    if (drafts.length) localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts))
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
    const ratio = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image processing unavailable')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { id: crypto.randomUUID().slice(0, 8), src: canvas.toDataURL('image/webp', 0.8), name: file.name }
  } finally {
    URL.revokeObjectURL(url)
  }
}
