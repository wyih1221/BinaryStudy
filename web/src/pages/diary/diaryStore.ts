// 笔记的数据与图片处理。交互模型参考 Mini Diary（samuelmeuli/mini-diary, MIT, 1090★）：
// 左侧日历 + 搜索定位日期，右侧整页纸面写作，输入即自动保存草稿。
import { format, startOfDay, subDays } from 'date-fns'
import { useAuth } from '../../stores/auth'
import type { NodeStyle } from '../mind-map/editor/model'

const ENTRIES_KEY = 'bh.diary'
export const DRAFT_KEY = 'bh.diary.draft'
export const UNCLAIMED_DRAFT_KEY = 'bh.diary.draft.unclaimed'
export const LEGACY_DRAFT_BACKUP_KEY = 'bh.diary.draft.legacyBackup'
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
  legacyKey?: string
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

export type ClaimLegacyDraftResult =
  | { ok: true; status: 'claimed' | 'already-claimed'; draft: Draft }
  | { ok: false; status: 'unauthenticated' | 'not-found' | 'storage-error' }

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorageList(key: string, list: Draft[]) {
  if (list.length) localStorage.setItem(key, JSON.stringify(list))
  else localStorage.removeItem(key)
}

function hasValidOwner(draft: { ownerId?: unknown }): draft is { ownerId: number } {
  return typeof draft.ownerId === 'number' && Number.isFinite(draft.ownerId)
}

function isOwnerDraft(draft: Draft, owner: number | undefined): boolean {
  return owner !== undefined && Number.isFinite(owner) && draft.ownerId === owner
}

function legacyFingerprint(
  draft: Pick<Draft, 'id' | 'at' | 'savedAt' | 'title' | 'body' | 'legacyKey'>,
  rawDate: string,
): string {
  if (typeof draft.legacyKey === 'string' && draft.legacyKey) return draft.legacyKey
  const payload = JSON.stringify([draft.id, draft.at, draft.savedAt, rawDate, draft.title, draft.body])
  let hash = 0x811c9dc5
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${draft.id}:${draft.savedAt}:${(hash >>> 0).toString(36)}`
}

function parseDraftList(raw: string | null): Draft[] {
  try {
    if (!raw) return []
    const stored = JSON.parse(raw) as unknown
    return (Array.isArray(stored) ? stored : [stored]).flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const draft = item as Omit<Partial<Draft>, 'tags'> & { tags?: unknown }
      if (typeof draft.body !== 'string' || typeof draft.title !== 'string') return []
      const at = typeof draft.at === 'number' && Number.isFinite(draft.at) ? draft.at : null
      const id = typeof draft.id === 'string' && draft.id ? draft.id : (at === null ? 'new' : String(at))
      const ownerId = hasValidOwner(draft) ? draft.ownerId : undefined
      const savedAt = typeof draft.savedAt === 'number' && Number.isFinite(draft.savedAt) ? draft.savedAt : 0
      const rawTags = draft.tags
      const tags = Array.isArray(rawTags)
        ? rawTags.filter((tag): tag is string => typeof tag === 'string')
        : typeof rawTags === 'string'
          ? rawTags.split(/[,，、]/).map((tag) => tag.trim()).filter(Boolean)
          : []
      const photos = Array.isArray(draft.photos) ? draft.photos : []
      const paper = (typeof draft.paper === 'string' && draft.paper in papers ? draft.paper : 'cream') as Paper
      const mood = typeof draft.mood === 'string' ? draft.mood : ''
      const rawDate = typeof draft.date === 'string' ? draft.date : ''
      const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : format(savedAt > 0 ? new Date(savedAt) : new Date(), 'yyyy-MM-dd')
      const normalized: Draft = {
        ...draft,
        id,
        at,
        ownerId,
        title: draft.title,
        body: draft.body,
        date,
        paper,
        photos,
        mood,
        tags,
        savedAt,
      }
      if (ownerId === undefined) normalized.legacyKey = legacyFingerprint(normalized, rawDate)
      return [normalized]
    }).sort((a, b) => b.savedAt - a.savedAt)
  } catch {
    return []
  }
}

function syncLegacyDrafts(): { owned: Draft[]; unclaimed: Draft[]; unmigrated: Draft[] } {
  const rawMain = readStorage(DRAFT_KEY)
  const rawUnclaimed = readStorage(UNCLAIMED_DRAFT_KEY)
  const parsedMain = parseDraftList(rawMain)
  const owned = parsedMain.filter((draft) => hasValidOwner(draft))
  const incomingUnowned = parsedMain.filter((draft) => !hasValidOwner(draft))
  const existingUnclaimed = parseDraftList(rawUnclaimed).filter((draft) => !hasValidOwner(draft))

  const claimedKeys = new Set(
    owned.map((draft) => draft.legacyKey).filter((key): key is string => Boolean(key)),
  )
  const seenKeys = new Set<string>()
  const mergedUnclaimed: Draft[] = []
  for (const draft of [...existingUnclaimed, ...incomingUnowned]) {
    const key = draft.legacyKey ?? draft.id
    if (claimedKeys.has(key) || seenKeys.has(key)) continue
    seenKeys.add(key)
    mergedUnclaimed.push(draft)
  }
  mergedUnclaimed.sort((a, b) => b.savedAt - a.savedAt)

  if (incomingUnowned.length > 0) {
    try {
      // 仅首次迁移时保留原始草稿文本副本，不覆盖已有备份
      if (localStorage.getItem(LEGACY_DRAFT_BACKUP_KEY) === null && rawMain !== null) {
        localStorage.setItem(LEGACY_DRAFT_BACKUP_KEY, rawMain)
      }
      writeStorageList(UNCLAIMED_DRAFT_KEY, mergedUnclaimed)
      writeStorageList(DRAFT_KEY, owned)
    } catch {
      return { owned, unclaimed: mergedUnclaimed, unmigrated: incomingUnowned }
    }
  } else if (mergedUnclaimed.length !== existingUnclaimed.length) {
    try {
      writeStorageList(UNCLAIMED_DRAFT_KEY, mergedUnclaimed)
    } catch {
      /* 隐私模式或配额不足时保留内存结果 */
    }
  }

  return { owned, unclaimed: mergedUnclaimed, unmigrated: [] }
}

export function readDrafts(): Draft[] {
  const owner = useAuth.getState().user?.id
  const { owned } = syncLegacyDrafts()
  return owned.filter((draft) => isOwnerDraft(draft, owner))
}

export function readUnclaimedDrafts(): Draft[] {
  return syncLegacyDrafts().unclaimed
}

export function readLegacyDraftBackup(): string | null {
  return readStorage(LEGACY_DRAFT_BACKUP_KEY)
}

export function writeDraft(draft: Draft): boolean {
  const owner = useAuth.getState().user?.id
  if (owner === undefined || !Number.isFinite(owner)) return false
  try {
    const { owned, unmigrated } = syncLegacyDrafts()
    const remaining = owned.filter(
      (item) => !isOwnerDraft(item, owner) || (item.id !== draft.id && (draft.at === null || item.at !== draft.at)),
    )
    localStorage.setItem(DRAFT_KEY, JSON.stringify([{ ...draft, ownerId: owner }, ...remaining, ...unmigrated]))
    return true
  } catch {
    return false
  }
}

export function clearDraft(id: string, at: Draft['at'] = null): boolean {
  const owner = useAuth.getState().user?.id
  if (owner === undefined || !Number.isFinite(owner)) return false
  try {
    const { owned, unmigrated } = syncLegacyDrafts()
    const remaining = owned.filter(
      (item) => !isOwnerDraft(item, owner) || (item.id !== id && (at === null || item.at !== at)),
    )
    writeStorageList(DRAFT_KEY, [...remaining, ...unmigrated])
    return true
  } catch {
    return false
  }
}

export function claimLegacyDraft(keyOrId: string): ClaimLegacyDraftResult {
  const owner = useAuth.getState().user?.id
  if (owner === undefined || !Number.isFinite(owner)) {
    return { ok: false, status: 'unauthenticated' }
  }
  const { owned, unclaimed, unmigrated } = syncLegacyDrafts()
  if (unmigrated.length > 0) {
    return { ok: false, status: 'storage-error' }
  }

  const target = unclaimed.find((draft) => draft.legacyKey === keyOrId || draft.id === keyOrId)
  if (!target) {
    const existing = owned.find(
      (draft) => isOwnerDraft(draft, owner) && (draft.legacyKey === keyOrId || draft.id === keyOrId),
    )
    return existing
      ? { ok: true, status: 'already-claimed', draft: existing }
      : { ok: false, status: 'not-found' }
  }

  const existingByKey = owned.find(
    (draft) => isOwnerDraft(draft, owner) && Boolean(target.legacyKey) && draft.legacyKey === target.legacyKey,
  )
  if (existingByKey) {
    const cleaned = unclaimed.filter((draft) => draft.legacyKey !== target.legacyKey)
    try {
      writeStorageList(UNCLAIMED_DRAFT_KEY, cleaned)
    } catch {
      /* 下次读取时会自动清理 */
    }
    return { ok: true, status: 'already-claimed', draft: existingByKey }
  }

  const ownerDrafts = owned.filter((draft) => isOwnerDraft(draft, owner))
  const baseKey = target.legacyKey ?? target.id
  let resolvedId = target.id
  if (ownerDrafts.some((draft) => draft.id === resolvedId)) {
    resolvedId = `legacy-${baseKey}`
    let suffix = 1
    while (ownerDrafts.some((draft) => draft.id === resolvedId)) {
      suffix += 1
      resolvedId = `legacy-${baseKey}-${suffix}`
    }
  }
  const resolvedAt = target.at !== null && ownerDrafts.some((draft) => draft.at === target.at) ? null : target.at
  const claimed: Draft = {
    ...target,
    id: resolvedId,
    at: resolvedAt,
    ownerId: owner,
    legacyKey: target.legacyKey,
  }

  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify([claimed, ...owned]))
  } catch {
    return { ok: false, status: 'storage-error' }
  }

  const remainingUnclaimed = unclaimed.filter(
    (draft) => draft !== target && (target.legacyKey ? draft.legacyKey !== target.legacyKey : draft.id !== target.id),
  )
  try {
    writeStorageList(UNCLAIMED_DRAFT_KEY, remainingUnclaimed)
  } catch {
    /* 已写入 DRAFT_KEY 的 legacyKey 会在下次同步时去重清理 */
  }
  return { ok: true, status: 'claimed', draft: claimed }
}

/** 导入后把草稿指向服务端 id */
export function remapDrafts(map: Record<string, number>) {
  const owner = useAuth.getState().user?.id
  if (owner === undefined || !Number.isFinite(owner)) return
  try {
    const { owned, unmigrated } = syncLegacyDrafts()
    const drafts = owned.map((draft) => {
      if (!isOwnerDraft(draft, owner) || draft.at === null) return draft
      const mapped = map[String(draft.at)]
      return mapped ? { ...draft, at: mapped, id: String(mapped) } : draft
    })
    writeStorageList(DRAFT_KEY, [...drafts, ...unmigrated])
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
