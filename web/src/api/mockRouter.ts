import type { AuthResult, LoginInput, RegisterInput, User } from './types'
import type { FortuneDraw } from './fortune'
import type { FocusSession, FocusStats } from './focus'
import { delay, loadDb, makeToken, parseToken, saveDb, toPublic } from './mockDb'

export class MockError extends Error {
  readonly code: number
  constructor(code: number, message: string) {
    super(message)
    this.name = 'MockError'
    this.code = code
  }
}

function nextId(users: { id: number }[]): number {
  return users.reduce((max, u) => Math.max(max, u.id), 0) + 1
}

/** 模拟后端路由；返回值即 envelope 里的 data */
export async function mockRequest<T>(
  method: string,
  path: string,
  body?: unknown,
  token?: string | null,
): Promise<T> {
  await delay()
  const db = loadDb()

  if (method === 'POST' && path === '/api/auth/login') {
    const input = body as LoginInput
    const user = db.users.find(
      (u) => u.username === input.identifier || u.email === input.identifier,
    )
    if (!user) throw new MockError(40401, '账号不存在，先去注册')
    if (user.password !== input.password) throw new MockError(40003, '密码不正确，再试一次')
    const loginResult: AuthResult = { token: makeToken(user.id), user: toPublic(user) }
    return loginResult as T
  }

  if (method === 'POST' && path === '/api/auth/register') {
    const input = body as RegisterInput
    if (db.users.some((u) => u.username === input.username)) {
      throw new MockError(40901, '这个用户名已经被用了')
    }
    if (db.users.some((u) => u.email === input.email)) {
      throw new MockError(40902, '这个邮箱已经注册过了')
    }
    const user = {
      id: nextId(db.users),
      username: input.username,
      email: input.email,
      password: input.password,
      createdAt: new Date().toISOString(),
    }
    db.users.push(user)
    saveDb(db)
    const registerResult: AuthResult = { token: makeToken(user.id), user: toPublic(user) }
    return registerResult as T
  }

  if (method === 'GET' && path === '/api/me') {
    const id = parseToken(token ?? null)
    const user = id === null ? undefined : db.users.find((u) => u.id === id)
    if (!user) throw new MockError(40101, '登录状态已失效，请重新登录')
    return toPublic(user) as T
  }

  if (path.startsWith('/api/fortune/draws')) {
    const userId = parseToken(token ?? null)
    if (userId === null) throw new MockError(40101, '登录状态已失效，请重新登录')
    return handleMockFortune(method, path, body, userId) as T
  }

  if (path.startsWith('/api/focus/sessions')) {
    const userId = parseToken(token ?? null)
    if (userId === null) throw new MockError(40101, '登录状态已失效，请重新登录')
    return handleMockFocus(method, path, body, userId) as T
  }

  throw new MockError(40400, `mock 未实现的接口：${method} ${path}`)
}

const MOCK_FORTUNE_KEY = 'bh.mock.fortune'
const MOCK_LOTS: Array<Omit<FortuneDraw, 'id' | 'subject' | 'wish' | 'drawnAt'>> = [
  {
    lotNo: 1,
    level: '上上签',
    title: '登科破竹',
    poem: ['十年磨剑试新锋，', '落笔生花意气浓。', '莫问前路山几重，', '一鼓作气万难空。'],
    summary: '今日状态通透舒畅，思路清晰且行动力充足，适合把心里一直挂念的重要之事一气做成。',
    goodFor: '推进重要计划、集中攻克难点、收尾积压事项',
    avoidFor: '犹豫拖延错过顺风节奏',
    aspects: { rhythm: '专注投入一段完整时间，再留出片刻歇息', focus: '优先处理最重要、一直想完成的那件事', mindset: '顺势而为，自信落笔，做完再细看一遍' },
  },
  {
    lotNo: 5,
    level: '上签',
    title: '渐入佳境',
    poem: ['行至中盘气自沉，', '千回百转见真金。', '莫急一时未尽意，', '慢火熬茶始得醇。'],
    summary: '今天属于越走越顺的类型，开头或许稍慢半拍，进入状态后会越来越稳妥。',
    goodFor: '由易入难循序推进、补齐未完成的小事',
    avoidFor: '刚起步就给自己套上过重压力',
    aspects: { rhythm: '先用一件轻松小事热身，再处理重点', focus: '保持稳健节奏与细节落实', mindset: '允许起步慢一点，越到后面越有底气' },
  },
  {
    lotNo: 12,
    level: '中吉',
    title: '稳步前行',
    poem: ['步履不疾亦不迟，', '恰如春雨润新枝。', '今日所期今日毕，', '明朝自会添新知。'],
    summary: '没有大起大落，是一切安稳顺遂的好日子。按原本的步调完成手头之事便是好收获。',
    goodFor: '按部就班完成日常计划、散步透气、整理桌面',
    avoidFor: '临时起意给自己加过高期望',
    aspects: { rhythm: '作息规律，忙完记得留时间放松', focus: '把今天原本定好的小目标稳稳收尾', mindset: '平平淡淡的推进，日积月累最见功夫' },
  },
  {
    lotNo: 18,
    level: '中签',
    title: '稳中求细',
    poem: ['波澜微起莫惊慌，', '细看前因莫匆忙。', '一处看漏多费力，', '多留一分自安康。'],
    summary: '今天容易因为求快而漏掉关键细节，做事放慢半拍、多核对一遍反而更省心。',
    goodFor: '核对细节与约定时间、放慢节奏稳妥处理',
    avoidFor: '看个大概就急着下结论',
    aspects: { rhythm: '先做顺手熟悉的事，稳住今天的心气', focus: '容易忽略的边界条件、时间与数字', mindset: '慢一点看清全局，反而省下后面返工时间' },
  },
  {
    lotNo: 28,
    level: '平签',
    title: '心平气和',
    poem: ['签文原是心头镜，', '顺逆皆由心境生。', '今日无风亦无浪，', '安稳度日便是晴。'],
    summary: '平静本身就是难得的好运。不必等所谓完美契机，照顾好眼前的饮食起居与小事就很好。',
    goodFor: '散步放空、早点休息、安稳做完一件小事',
    avoidFor: '自己和自己较劲、过度担忧未知的事',
    aspects: { rhythm: '按平常的步调生活与做事，不急不躁', focus: '眼下正在面对的这一刻与这一件事', mindset: '签只是温柔提醒，真正的安心来自脚踏实地' },
  },
]

function readMockFortuneStore(): Record<string, FortuneDraw[]> {
  try {
    const raw = localStorage.getItem(MOCK_FORTUNE_KEY)
    return raw ? (JSON.parse(raw) as Record<string, FortuneDraw[]>) : {}
  } catch {
    return {}
  }
}

function writeMockFortuneStore(store: Record<string, FortuneDraw[]>) {
  try {
    localStorage.setItem(MOCK_FORTUNE_KEY, JSON.stringify(store))
  } catch {
    /* ignore */
  }
}

function handleMockFortune(method: string, path: string, body: unknown, userId: number) {
  const store = readMockFortuneStore()
  const key = String(userId)
  const list = store[key] ?? []
  const url = new URL(path, 'http://localhost')

  if (method === 'GET' && url.pathname === '/api/fortune/draws') {
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
    const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get('pageSize')) || 10))
    const level = (url.searchParams.get('level') ?? '').trim()
    const keyword = (url.searchParams.get('keyword') ?? '').trim().toLocaleLowerCase()
    const filtered = list.filter((item) => {
      if (level && item.level !== level) return false
      if (!keyword) return true
      return [item.wish, item.subject, item.title].some((text) => text.toLocaleLowerCase().includes(keyword))
    })
    const offset = (page - 1) * pageSize
    const items = filtered.slice(offset, offset + pageSize)
    return { items, total: filtered.length, totalAll: list.length, page, pageSize, hasMore: offset + items.length < filtered.length }
  }

  if (method === 'POST' && url.pathname === '/api/fortune/draws') {
    const input = (body ?? {}) as { subject?: string; wish?: string }
    const subject = (input.subject ?? '').trim()
    const wish = (input.wish ?? '').trim() || subject
    if (!wish) throw new MockError(40001, '先写下你的所求，比如「高数」')
    const lot = MOCK_LOTS[Math.floor(Math.random() * MOCK_LOTS.length)]
    const nextId = list.reduce((max, item) => Math.max(max, item.id), 0) + 1
    const draw: FortuneDraw = { id: nextId, subject, wish, ...lot, drawnAt: new Date().toISOString() }
    const updated = [draw, ...list]
    store[key] = updated
    writeMockFortuneStore(store)
    return { draw, totalAll: updated.length }
  }

  const deleteMatch = /^\/api\/fortune\/draws\/(\d+)$/.exec(url.pathname)
  if (method === 'DELETE' && deleteMatch) {
    const targetId = Number(deleteMatch[1])
    const updated = list.filter((item) => item.id !== targetId)
    if (updated.length === list.length) throw new MockError(40401, '抽签记录不存在')
    store[key] = updated
    writeMockFortuneStore(store)
    return { id: targetId }
  }

  throw new MockError(40400, `mock 未实现的接口：${method} ${path}`)
}

const MOCK_FOCUS_KEY = 'bh.mock.focus'

function readMockFocusStore(): Record<string, FocusSession[]> {
  try {
    const raw = localStorage.getItem(MOCK_FOCUS_KEY)
    return raw ? (JSON.parse(raw) as Record<string, FocusSession[]>) : {}
  } catch {
    return {}
  }
}

function writeMockFocusStore(store: Record<string, FocusSession[]>) {
  try {
    localStorage.setItem(MOCK_FOCUS_KEY, JSON.stringify(store))
  } catch {
    /* ignore */
  }
}

function localDateKey(date: Date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function computeMockFocusStats(list: FocusSession[]): FocusStats {
  const now = new Date()
  const todayKey = localDateKey(now)
  const daily = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i))
    return { date: localDateKey(d), seconds: 0, count: 0 }
  })
  const dailyMap = new Map(daily.map((item) => [item.date, item]))
  const activeDays = new Set<string>()
  let todayCount = 0
  let todaySeconds = 0
  let weekSeconds = 0
  let totalSeconds = 0

  for (const item of list) {
    totalSeconds += item.actualSeconds
    const key = localDateKey(new Date(item.finishedAt))
    activeDays.add(key)
    if (key === todayKey) {
      todayCount += 1
      todaySeconds += item.actualSeconds
    }
    const bucket = dailyMap.get(key)
    if (bucket) {
      bucket.seconds += item.actualSeconds
      bucket.count += 1
      weekSeconds += item.actualSeconds
    }
  }

  let streakDays = 0
  let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (!activeDays.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1)
  }
  while (activeDays.has(localDateKey(cursor))) {
    streakDays += 1
    cursor.setDate(cursor.getDate() - 1)
  }

  return {
    todayCount,
    todaySeconds,
    weekSeconds,
    totalCount: list.length,
    totalSeconds,
    streakDays,
    daily,
  }
}

function handleMockFocus(method: string, path: string, body: unknown, userId: number) {
  const store = readMockFocusStore()
  const key = String(userId)
  const list = store[key] ?? []
  const url = new URL(path, 'http://localhost')

  if (method === 'GET' && url.pathname === '/api/focus/sessions') {
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
    const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get('pageSize')) || 10))
    const range = url.searchParams.get('range') || 'all'
    const keyword = (url.searchParams.get('keyword') ?? '').trim().toLocaleLowerCase()
    const now = new Date()
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const cutoff =
      range === 'today' ? todayStart
      : range === '7d' ? todayStart - 6 * 86400_000
      : range === '30d' ? todayStart - 29 * 86400_000
      : 0

    const filtered = list.filter((item) => {
      if (cutoff && new Date(item.finishedAt).getTime() < cutoff) return false
      if (!keyword) return true
      return item.label.toLocaleLowerCase().includes(keyword)
    })
    const offset = (page - 1) * pageSize
    const items = filtered.slice(offset, offset + pageSize)
    return {
      items,
      total: filtered.length,
      page,
      pageSize,
      hasMore: offset + items.length < filtered.length,
      stats: computeMockFocusStats(list),
    }
  }

  if (method === 'POST' && url.pathname === '/api/focus/sessions') {
    const input = (body ?? {}) as {
      label?: string
      plannedMinutes?: number
      actualSeconds?: number
      status?: 'completed' | 'stopped'
      startedAt?: string
    }
    const label = (input.label ?? '').trim()
    const plannedMinutes = Number(input.plannedMinutes) || 25
    const actualSeconds = Number(input.actualSeconds) || 0
    if (actualSeconds < 60) throw new MockError(40001, '专注满 1 分钟才可记入记录')
    const finishedAt = new Date().toISOString()
    const startedAt = input.startedAt || new Date(Date.now() - actualSeconds * 1000).toISOString()
    const nextId = list.reduce((max, item) => Math.max(max, item.id), 0) + 1
    const session: FocusSession = {
      id: nextId,
      label,
      plannedMinutes,
      actualSeconds,
      status: input.status === 'stopped' ? 'stopped' : 'completed',
      startedAt,
      finishedAt,
    }
    store[key] = [session, ...list]
    writeMockFocusStore(store)
    return { session }
  }

  const deleteMatch = /^\/api\/focus\/sessions\/(\d+)$/.exec(url.pathname)
  if (method === 'DELETE' && deleteMatch) {
    const targetId = Number(deleteMatch[1])
    const updated = list.filter((item) => item.id !== targetId)
    if (updated.length === list.length) throw new MockError(40401, '专注记录不存在')
    store[key] = updated
    writeMockFocusStore(store)
    return { id: targetId }
  }

  throw new MockError(40400, `mock 未实现的接口：${method} ${path}`)
}

export type { User }
