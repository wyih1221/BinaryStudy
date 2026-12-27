// 笔记的数据与图片处理。交互模型参考 Mini Diary（samuelmeuli/mini-diary, MIT, 1090★）：
// 左侧日历 + 搜索定位日期，右侧整页纸面写作，输入即自动保存草稿。
import { format, isMatch, startOfDay, subDays } from 'date-fns'
import { useAuth } from '../../stores/auth'
import type { NodeStyle } from '../mind-map/editor/model'

const ENTRIES_KEY = 'bh.diary'
export const DRAFT_KEY = 'bh.diary.draft'
export const UNCLAIMED_DRAFT_KEY = 'bh.diary.draft.unclaimed'
export const QUARANTINED_DRAFT_KEY = 'bh.diary.draft.quarantined'
export const LEGACY_DRAFT_BACKUP_KEY = 'bh.diary.draft.legacyBackup'
export const DRAFT_STORAGE_VERSION_KEY = 'bh.diary.draft.version'
const DRAFT_STORAGE_VERSION = '2'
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
  baseUpdatedAt?: string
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

export function validDiaryDay(value: string | null): value is string {
  return value !== null && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) && isMatch(value, 'yyyy-MM-dd')
}

export function entryDate(entry: Pick<DiaryEntry, 'date' | 'at'>): string {
  return entry.date ?? format(new Date(entry.at), 'yyyy-MM-dd')
}

export function sortEntries<T extends Pick<DiaryEntry, 'date' | 'at'>>(list: T[]) {
  return list
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => entryDate(b.entry).localeCompare(entryDate(a.entry)) || b.entry.at - a.entry.at || b.index - a.index)
    .map(({ entry }) => entry)
}

export function activeEntries<T extends Pick<DiaryEntry, 'deleted'>>(entries: T[]) {
  return entries.filter((entry) => !entry.deleted)
}

/** 连续记录：今天还没写就从昨天往前数，避免早上打开看到 0 天 */
export function computeStreak(entries: Pick<DiaryEntry, 'date' | 'at' | 'deleted'>[], today: Date): number {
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

export interface CorruptedDraftStorage {
  key: string
  raw: string
}

export type ClaimLegacyDraftResult =
  | { ok: true; status: 'claimed' | 'already-claimed'; draft: Draft }
  | { ok: false; status: 'unauthenticated' | 'not-found' | 'storage-error' | 'corrupted-storage' }

export interface ClaimLegacyDraftOptions {
  knownNoteIds?: ReadonlySet<number> | readonly number[]
}

export interface WriteDraftOptions {
  expectedSavedAt?: number
}

export interface MigrateLegacyDraftsResult {
  ok: boolean
  migrated: boolean
  corrupted: boolean
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorageList(key: string, list: unknown[]) {
  if (list.length) localStorage.setItem(key, JSON.stringify(list))
  else localStorage.removeItem(key)
}

function hasValidOwner(draft: { ownerId?: unknown }): draft is { ownerId: number } {
  return typeof draft.ownerId === 'number' && Number.isFinite(draft.ownerId)
}

function hasMissingOwner(draft: object): boolean {
  return !Object.prototype.hasOwnProperty.call(draft, 'ownerId') || (draft as { ownerId?: unknown }).ownerId === undefined
}

function isOwnerDraft(draft: Draft, owner: number | undefined): boolean {
  return owner !== undefined && Number.isFinite(owner) && draft.ownerId === owner
}

function legacyFingerprint(
  draft: Pick<Draft, 'id' | 'at' | 'savedAt' | 'time' | 'title' | 'body' | 'paper' | 'paperColor' | 'mood' | 'tags' | 'photos' | 'legacyKey'>,
  rawDate: string,
): string {
  if (typeof draft.legacyKey === 'string' && draft.legacyKey) return draft.legacyKey
  const payload = JSON.stringify([
    draft.id,
    draft.at,
    draft.savedAt,
    rawDate,
    draft.time ?? '',
    draft.title,
    draft.body,
    draft.paper,
    draft.paperColor ?? '',
    draft.mood,
    draft.tags,
    draft.photos,
  ])
  let hash = 0xcbf29ce484222325n
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= BigInt(payload.charCodeAt(i))
    hash = BigInt.asUintN(64, hash * 0x100000001b3n)
  }
  return `${draft.id}:${draft.savedAt}:${hash.toString(36)}`
}

type ParsedDraftStorage =
  | { ok: true; owned: Draft[]; unowned: Draft[]; quarantined: Array<Record<string, unknown>> }
  | { ok: false; raw: string }

function parseDraftStorage(raw: string | null): ParsedDraftStorage {
  if (raw === null) return { ok: true, owned: [], unowned: [], quarantined: [] }
  let stored: unknown
  try {
    stored = JSON.parse(raw)
  } catch {
    return { ok: false, raw }
  }
  if (!stored || typeof stored !== 'object') return { ok: false, raw }
  const list = Array.isArray(stored) ? stored : [stored]
  const owned: Draft[] = []
  const unowned: Draft[] = []
  const quarantined: Array<Record<string, unknown>> = []

  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { ok: false, raw }
    const rawObj = item as Record<string, unknown>
    if (typeof rawObj.title !== 'string' || typeof rawObj.body !== 'string') return { ok: false, raw }
    const { title, body } = rawObj

    if (!hasValidOwner(rawObj) && !hasMissingOwner(rawObj)) {
      quarantined.push(rawObj)
      continue
    }

    const draft = rawObj as Omit<Partial<Draft>, 'tags'> & { tags?: unknown }
    const at = typeof draft.at === 'number' && Number.isFinite(draft.at) ? draft.at : null
    const id = typeof draft.id === 'string' && draft.id ? draft.id : (at === null ? 'new' : String(at))
    const ownerId = hasValidOwner(draft) ? draft.ownerId : undefined
    const savedAt = typeof draft.savedAt === 'number' && Number.isFinite(new Date(draft.savedAt).getTime()) ? draft.savedAt : 0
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
    const date = validDiaryDay(rawDate)
      ? rawDate
      : format(savedAt > 0 ? new Date(savedAt) : new Date(), 'yyyy-MM-dd')
    const normalized: Draft = {
      ...draft,
      id,
      at,
      ownerId,
      title,
      body,
      date,
      paper,
      photos,
      mood,
      tags,
      savedAt,
    }
    if (ownerId === undefined) {
      normalized.legacyKey = legacyFingerprint(normalized, rawDate)
      unowned.push(normalized)
    } else {
      owned.push(normalized)
    }
  }

  owned.sort((a, b) => b.savedAt - a.savedAt)
  unowned.sort((a, b) => b.savedAt - a.savedAt)
  return { ok: true, owned, unowned, quarantined }
}

type ParsedQuarantinedStorage =
  | { ok: true; items: Array<Record<string, unknown>> }
  | { ok: false; raw: string }

function parseQuarantinedStorage(raw: string | null): ParsedQuarantinedStorage {
  if (raw === null) return { ok: true, items: [] }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, raw }
  }
  if (!Array.isArray(parsed)) return { ok: false, raw }
  const items: Array<Record<string, unknown>> = []
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return { ok: false, raw }
    items.push(entry as Record<string, unknown>)
  }
  return { ok: true, items }
}

function dedupeUnclaimed(list: Draft[], claimedKeys: Set<string>): Draft[] {
  const seenKeys = new Set<string>()
  const merged: Draft[] = []
  for (const draft of list) {
    const key = draft.legacyKey ?? draft.id
    if (claimedKeys.has(key) || seenKeys.has(key)) continue
    seenKeys.add(key)
    merged.push(draft)
  }
  merged.sort((a, b) => b.savedAt - a.savedAt)
  return merged
}

function dedupeQuarantined(list: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const seen = new Set<string>()
  const merged: Array<Record<string, unknown>> = []
  for (const item of list) {
    const sig = JSON.stringify(item)
    if (seen.has(sig)) continue
    seen.add(sig)
    merged.push(item)
  }
  return merged
}

export function readCorruptedDraftStorage(): CorruptedDraftStorage | null {
  const rawMain = readStorage(DRAFT_KEY)
  const main = parseDraftStorage(rawMain)
  if (!main.ok) return { key: DRAFT_KEY, raw: main.raw }

  const rawUnclaimed = readStorage(UNCLAIMED_DRAFT_KEY)
  const unclaimed = parseDraftStorage(rawUnclaimed)
  if (!unclaimed.ok) return { key: UNCLAIMED_DRAFT_KEY, raw: unclaimed.raw }

  const rawQuarantined = readStorage(QUARANTINED_DRAFT_KEY)
  const quarantined = parseQuarantinedStorage(rawQuarantined)
  if (!quarantined.ok) return { key: QUARANTINED_DRAFT_KEY, raw: quarantined.raw }

  return null
}

export function migrateLegacyDrafts(): MigrateLegacyDraftsResult {
  const rawMain = readStorage(DRAFT_KEY)
  const rawUnclaimed = readStorage(UNCLAIMED_DRAFT_KEY)
  const rawQuarantined = readStorage(QUARANTINED_DRAFT_KEY)
  const main = parseDraftStorage(rawMain)
  const unclaimed = parseDraftStorage(rawUnclaimed)
  const quarantined = parseQuarantinedStorage(rawQuarantined)
  if (!main.ok || !unclaimed.ok || !quarantined.ok) {
    return { ok: false, migrated: false, corrupted: true }
  }

  const claimedKeys = new Set(
    main.owned.map((draft) => draft.legacyKey).filter((key): key is string => Boolean(key)),
  )
  const mergedUnclaimed = dedupeUnclaimed([...unclaimed.unowned, ...main.unowned], claimedKeys)
  const mergedQuarantined = dedupeQuarantined([...quarantined.items, ...main.quarantined])

  if (
    readStorage(DRAFT_STORAGE_VERSION_KEY) === DRAFT_STORAGE_VERSION
    && main.unowned.length === 0
    && main.quarantined.length === 0
    && mergedUnclaimed.length === unclaimed.unowned.length
  ) {
    return { ok: true, migrated: false, corrupted: false }
  }

  if (main.unowned.length > 0 || main.quarantined.length > 0) {
    try {
      // 仅首次迁移时保留原始草稿文本副本，不覆盖已有备份
      if (localStorage.getItem(LEGACY_DRAFT_BACKUP_KEY) === null && rawMain !== null) {
        localStorage.setItem(LEGACY_DRAFT_BACKUP_KEY, rawMain)
      }
      writeStorageList(UNCLAIMED_DRAFT_KEY, mergedUnclaimed)
      writeStorageList(QUARANTINED_DRAFT_KEY, mergedQuarantined)
      writeStorageList(DRAFT_KEY, main.owned)
      localStorage.setItem(DRAFT_STORAGE_VERSION_KEY, DRAFT_STORAGE_VERSION)
      return { ok: true, migrated: true, corrupted: false }
    } catch {
      return { ok: false, migrated: false, corrupted: false }
    }
  }

  try {
    const cleaned = mergedUnclaimed.length !== unclaimed.unowned.length
    if (cleaned) writeStorageList(UNCLAIMED_DRAFT_KEY, mergedUnclaimed)
    localStorage.setItem(DRAFT_STORAGE_VERSION_KEY, DRAFT_STORAGE_VERSION)
    return { ok: true, migrated: cleaned, corrupted: false }
  } catch {
    return { ok: false, migrated: false, corrupted: false }
  }
}

export function readDrafts(): Draft[] {
  const owner = useAuth.getState().user?.id
  if (owner === undefined || !Number.isFinite(owner)) return []
  const main = parseDraftStorage(readStorage(DRAFT_KEY))
  return main.ok ? main.owned.filter((draft) => isOwnerDraft(draft, owner)) : []
}

export function readUnclaimedDrafts(): Draft[] {
  const main = parseDraftStorage(readStorage(DRAFT_KEY))
  const unclaimed = parseDraftStorage(readStorage(UNCLAIMED_DRAFT_KEY))
  const owned = main.ok ? main.owned : []
  const claimedKeys = new Set(
    owned.map((draft) => draft.legacyKey).filter((key): key is string => Boolean(key)),
  )
  return dedupeUnclaimed(
    [...(unclaimed.ok ? unclaimed.unowned : []), ...(main.ok ? main.unowned : [])],
    claimedKeys,
  )
}

export function readQuarantinedDrafts(): Array<Record<string, unknown>> {
  const main = parseDraftStorage(readStorage(DRAFT_KEY))
  const quarantined = parseQuarantinedStorage(readStorage(QUARANTINED_DRAFT_KEY))
  return dedupeQuarantined([
    ...(quarantined.ok ? quarantined.items : []),
    ...(main.ok ? main.quarantined : []),
  ])
}

export function readLegacyDraftBackup(): string | null {
  return readStorage(LEGACY_DRAFT_BACKUP_KEY)
}

export function writeDraft(draft: Draft, options?: WriteDraftOptions): boolean {
  const owner = useAuth.getState().user?.id
  if (owner === undefined || !Number.isFinite(owner)) return false
  const mig = migrateLegacyDrafts()
  if (mig.corrupted) return false
  const main = parseDraftStorage(readStorage(DRAFT_KEY))
  if (!main.ok) return false

  if (options?.expectedSavedAt !== undefined) {
    const existing = main.owned.find(
      (item) => isOwnerDraft(item, owner) && (item.id === draft.id || (draft.at !== null && item.at === draft.at)),
    )
    if (existing && existing.savedAt > options.expectedSavedAt) return false
  }

  try {
    const remaining = main.owned.filter(
      (item) => !isOwnerDraft(item, owner) || (item.id !== draft.id && (draft.at === null || item.at !== draft.at)),
    )
    const unmigrated = mig.ok ? [] : [...main.unowned, ...main.quarantined]
    localStorage.setItem(DRAFT_KEY, JSON.stringify([{ ...draft, ownerId: owner }, ...remaining, ...unmigrated]))
    return true
  } catch {
    return false
  }
}

export function clearDraft(id: string, at: Draft['at'] = null, expectedSavedAt?: number): boolean {
  const owner = useAuth.getState().user?.id
  if (owner === undefined || !Number.isFinite(owner)) return false
  const mig = migrateLegacyDrafts()
  if (mig.corrupted) return false
  const main = parseDraftStorage(readStorage(DRAFT_KEY))
  if (!main.ok) return false

  const matches = (item: Draft) => isOwnerDraft(item, owner) && (item.id === id || (at !== null && item.at === at))
  const targets = main.owned.filter(matches)
  if (!targets.length) return true
  if (expectedSavedAt !== undefined && targets.some((item) => item.id !== id || item.savedAt !== expectedSavedAt)) return false

  try {
    const remaining = main.owned.filter((item) => !matches(item))
    const unmigrated = mig.ok ? [] : [...main.unowned, ...main.quarantined]
    writeStorageList(DRAFT_KEY, [...remaining, ...unmigrated])
    return true
  } catch {
    return false
  }
}

export function claimLegacyDraft(keyOrId: string, options?: ClaimLegacyDraftOptions): ClaimLegacyDraftResult {
  const owner = useAuth.getState().user?.id
  if (owner === undefined || !Number.isFinite(owner)) {
    return { ok: false, status: 'unauthenticated' }
  }
  const mig = migrateLegacyDrafts()
  if (mig.corrupted) return { ok: false, status: 'corrupted-storage' }
  if (!mig.ok) return { ok: false, status: 'storage-error' }

  const main = parseDraftStorage(readStorage(DRAFT_KEY))
  const unclaimedParsed = parseDraftStorage(readStorage(UNCLAIMED_DRAFT_KEY))
  if (!main.ok || !unclaimedParsed.ok) {
    return { ok: false, status: 'corrupted-storage' }
  }

  const owned = main.owned
  const unclaimed = unclaimedParsed.unowned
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
      /* 下次迁移或读取时会自动去重 */
    }
    return { ok: true, status: 'already-claimed', draft: existingByKey }
  }

  const ownerDrafts = owned.filter((draft) => isOwnerDraft(draft, owner))
  const knownSet = options?.knownNoteIds ? new Set(options.knownNoteIds) : null
  const canKeepAt = target.at !== null
    && Boolean(knownSet?.has(target.at))
    && !ownerDrafts.some((draft) => draft.at === target.at)
  const resolvedAt = canKeepAt ? target.at : null

  const baseKey = target.legacyKey ?? target.id
  let resolvedId = target.id
  if (
    (!canKeepAt && target.at !== null && target.id === String(target.at))
    || ownerDrafts.some((draft) => draft.id === resolvedId)
  ) {
    resolvedId = `legacy-${baseKey}`
    let suffix = 1
    while (ownerDrafts.some((draft) => draft.id === resolvedId)) {
      suffix += 1
      resolvedId = `legacy-${baseKey}-${suffix}`
    }
  }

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
  const mig = migrateLegacyDrafts()
  if (mig.corrupted) return
  const main = parseDraftStorage(readStorage(DRAFT_KEY))
  if (!main.ok) return

  try {
    const drafts = main.owned.map((draft) => {
      if (!isOwnerDraft(draft, owner) || draft.at === null) return draft
      const mapped = map[String(draft.at)]
      return mapped ? { ...draft, at: mapped, id: String(mapped) } : draft
    })
    const unmigrated = mig.ok ? [] : [...main.unowned, ...main.quarantined]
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
