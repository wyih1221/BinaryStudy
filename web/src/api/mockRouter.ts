import type { AccountSettings, AuthResult, LoginInput, RegisterInput, User } from './types'
import type { FortuneDraw } from './fortune'
import type { FocusSession, FocusStats } from './focus'
import type { MindMapDetail, MindMapInput, MindMapSummary } from './mindmap'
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

  if (method === 'PATCH' && path === '/api/me/settings') {
    const user = db.users.find((item) => item.id === parseToken(token ?? null))
    if (!user) throw new MockError(40101, '登录状态已失效，请重新登录')
    user.settings = {
      theme: 'system', assistantName: '', wrongbookAuto: true, statsPublic: true, rankOptIn: true,
      ...user.settings, ...(body as Partial<AccountSettings>),
    }
    saveDb(db)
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

  if (path.startsWith('/api/mind-maps')) {
    const userId = parseToken(token ?? null)
    if (userId === null) throw new MockError(40101, '登录状态已失效，请重新登录')
    return handleMockMindMaps(method, path, body, userId) as T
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

const MOCK_LOW_LOTS: typeof MOCK_LOTS = [
  {
    lotNo: 29,
    level: '下签',
    title: '缓步过桥',
    poem: ['溪急桥窄且徐行，', '石滑先寻落脚平。', '不必争来半步快，', '稳过一程见路明。'],
    summary: '手头的事可能卡在一个不起眼的环节。先找出哪里没想通，再从能确认的一步做起。',
    goodFor: '拆小任务、检查条件、向熟悉的人请教',
    avoidFor: '在同一个卡点上反复硬撑',
    aspects: { rhythm: '把长任务拆成两个短回合', focus: '先确认最影响进度的那个细节', mindset: '慢一点，给自己留出重新判断的空间' },
  },
  {
    lotNo: 30,
    level: '下签',
    title: '回灯照路',
    poem: ['行到岔头雾未开，', '且提旧灯照归来。', '回看两步寻标记，', '辨得方向再登台。'],
    summary: '如果越做越乱，先回看已经完成的部分。理清原本的目标，下一步会更容易选。',
    goodFor: '回顾旧笔记、重排优先级、补上遗漏的步骤',
    avoidFor: '没理清方向就同时开几件新事',
    aspects: { rhythm: '给复盘留十分钟，再决定从哪继续', focus: '找出原计划里最需要调整的一步', mindset: '回头检查也是在往前走' },
  },
]

const MOCK_LOWEST_LOT: (typeof MOCK_LOTS)[number] = {
  lotNo: 31,
  level: '下下签',
  title: '风雨暂歇',
  poem: ['风急不宜催远舟，', '且寻一岸系船头。', '待得雨收看水势，', '再随晴日慢行舟。'],
  summary: '状态不顺时，可以先停一停。把最要紧的一件小事处理好，给自己留一点休息时间。',
  goodFor: '减少待办、早点休息、把难题记下来明天再看',
  avoidFor: '为补进度熬夜，或在疲惫时匆忙做决定',
  aspects: { rhythm: '先歇一会儿，再用一小段时间收尾', focus: '选一件今天能做完的小事', mindset: '签文只是个游戏，今天的状态不会决定最后的结果' },
}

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
    const roll = Math.floor(Math.random() * 100)
    const candidates = roll < 5 ? MOCK_LOW_LOTS : MOCK_LOTS
    const lot = roll === 0 ? MOCK_LOWEST_LOT : candidates[Math.floor(Math.random() * candidates.length)]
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
  let totalCount = 0
  let weekSeconds = 0
  let totalSeconds = 0

  for (const item of list) {
    totalSeconds += item.actualSeconds
    const key = localDateKey(new Date(item.finishedAt))
    const bucket = dailyMap.get(key)
    if (bucket) {
      bucket.seconds += item.actualSeconds
      weekSeconds += item.actualSeconds
    }
    if (item.status !== 'completed') continue
    totalCount += 1
    activeDays.add(key)
    if (bucket) bucket.count += 1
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
    todayCount: daily[6].count,
    todaySeconds: daily[6].seconds,
    weekSeconds,
    recordCount: list.length,
    totalCount,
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
      finishedAt?: string
    }
    const label = (input.label ?? '').trim()
    const plannedMinutes = Number(input.plannedMinutes) || 25
    const actualSeconds = Number(input.actualSeconds) || 0
    if (actualSeconds < 60) throw new MockError(40001, '专注满 1 分钟才可记入记录')
    const finishedAt = input.finishedAt ?? new Date().toISOString()
    const startedAt = input.startedAt || new Date(Date.now() - actualSeconds * 1000).toISOString()
    const nextId = list.reduce((max, item) => Math.max(max, item.id), 0) + 1
    const session: FocusSession = {
      id: nextId,
      label,
      plannedMinutes,
      actualSeconds,
      status: input.status ?? (actualSeconds < plannedMinutes * 60 ? 'stopped' : 'completed'),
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

const MOCK_MINDMAP_KEY = 'bh.mock.mindmaps'
const MOCK_OFFICIAL_MINDMAPS: MindMapDetail[] = [
  {
    id: 1, isOfficial: true, subject: '数据结构', chapter: '第5章 树与二叉树', title: '树与二叉树', tags: ['408', '数据结构', '树与二叉树'],
    createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    data: JSON.stringify({
      direction: 2,
      nodeData: {
        id: 'ds5', topic: '第5章 树与二叉树', children: [
          { id: 'ds5-1', topic: '树与二叉树性质', direction: 1, children: [{ id: 'ds5-1a', topic: 'n0 = n2 + 1；满/完全二叉树下标' }] },
          { id: 'ds5-2', topic: '遍历与线索化', direction: 0, children: [{ id: 'ds5-2a', topic: '先/中/后序与层序遍历' }, { id: 'ds5-2b', topic: '线索二叉树找前驱后继' }] },
          { id: 'ds5-3', topic: '哈夫曼树与并查集', direction: 1, children: [{ id: 'ds5-3a', topic: 'WPL 与变长前缀编码' }, { id: 'ds5-3b', topic: '路径压缩与按秩合并' }] },
        ],
      },
    }),
  },
  {
    id: 2, isOfficial: true, subject: '计算机组成原理', chapter: '第3章 存储系统', title: '存储系统', tags: ['408', '计算机组成原理', '存储系统'],
    createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    data: JSON.stringify({
      direction: 2,
      nodeData: {
        id: 'co3', topic: '第3章 存储系统', children: [
          { id: 'co3-1', topic: 'Cache-主存-辅存层次', direction: 1, children: [{ id: 'co3-1a', topic: '直接/全相联/组相联映射' }] },
          { id: 'co3-2', topic: '替换与写策略', direction: 0, children: [{ id: 'co3-2a', topic: 'LRU / FIFO / 全写与写回' }] },
        ],
      },
    }),
  },
  {
    id: 3, isOfficial: true, subject: '操作系统', chapter: '第2章 进程管理', title: '进程管理', tags: ['408', '操作系统', '进程管理'],
    createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    data: JSON.stringify({
      direction: 2,
      nodeData: {
        id: 'os2', topic: '第2章 进程管理', children: [
          { id: 'os2-1', topic: '进程与线程', direction: 1, children: [{ id: 'os2-1a', topic: '五状态转换与 PCB' }] },
          { id: 'os2-2', topic: '同步与死锁', direction: 0, children: [{ id: 'os2-2a', topic: 'P/V 信号量与银行家算法' }] },
        ],
      },
    }),
  } as MindMapDetail,
  {
    id: 4, isOfficial: true, subject: '计算机网络', chapter: '第5章 传输层', title: '传输层', tags: ['408', '计算机网络', '传输层'],
    createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    data: JSON.stringify({
      direction: 2,
      nodeData: {
        id: 'cn5', topic: '第5章 传输层', children: [
          { id: 'cn5-1', topic: 'UDP 与端口复用', direction: 1, children: [{ id: 'cn5-1a', topic: '无连接、面向报文、8B 首部' }] },
          { id: 'cn5-2', topic: 'TCP 连接与拥塞控制', direction: 0, children: [{ id: 'cn5-2a', topic: '三次握手 / 四次挥手 / 慢开始' }] },
        ],
      },
    }),
  },
]

function countJsonNodes(raw: string): number {
  try {
    const parsed = JSON.parse(raw) as { nodeData?: { children?: unknown[] } }
    const walk = (n: { children?: unknown[] }): number =>
      1 + (Array.isArray(n.children) ? n.children.reduce<number>((s, c) => s + walk(c as { children?: unknown[] }), 0) : 0)
    return parsed.nodeData ? walk(parsed.nodeData) : 1
  } catch {
    return 1
  }
}

function readMockMindMapStore(): Record<string, MindMapDetail[]> {
  try {
    const raw = localStorage.getItem(MOCK_MINDMAP_KEY)
    return raw ? (JSON.parse(raw) as Record<string, MindMapDetail[]>) : {}
  } catch {
    return {}
  }
}

function writeMockMindMapStore(store: Record<string, MindMapDetail[]>) {
  try {
    localStorage.setItem(MOCK_MINDMAP_KEY, JSON.stringify(store))
  } catch {
    /* ignore */
  }
}

function handleMockMindMaps(method: string, path: string, body: unknown, userId: number) {
  const store = readMockMindMapStore()
  const key = String(userId)
  const mine = store[key] ?? []
  const all = [...mine, ...MOCK_OFFICIAL_MINDMAPS]
  const url = new URL(path, 'http://localhost')

  if (method === 'GET' && url.pathname === '/api/mind-maps') {
    const keyword = (url.searchParams.get('keyword') ?? '').trim().replace(/^#+/, '').toLocaleLowerCase()
    const items: MindMapSummary[] = all
      .filter((item) => {
        if (!keyword) return true
        return [item.title, item.chapter, item.subject, ...(item.tags ?? [])].some((t) =>
          t.toLocaleLowerCase().includes(keyword),
        )
      })
      .map(({ id, isOfficial, subject, chapter, title, tags, data, updatedAt }) => ({
        id, isOfficial, subject, chapter, title, tags: tags ?? [], nodeCount: countJsonNodes(data), updatedAt,
      }))
    return { items }
  }

  const idMatch = /^\/api\/mind-maps\/(\d+)$/.exec(url.pathname)
  if (method === 'GET' && idMatch) {
    const targetId = Number(idMatch[1])
    const found = all.find((item) => item.id === targetId)
    if (!found) throw new MockError(40401, '思维导图不存在')
    return { item: found }
  }

  if (method === 'POST' && url.pathname === '/api/mind-maps') {
    const input = (body ?? {}) as MindMapInput
    const title = (input.title ?? '').trim()
    if (!title) throw new MockError(40001, '请填写导图标题')
    const subject = (input.subject ?? '').trim() || '自定义'
    const chapter = (input.chapter ?? '').trim()
    let tags = Array.isArray(input.tags)
      ? [...new Set(input.tags.map((t) => t.trim().replace(/^#+/, '')).filter(Boolean))]
      : undefined
    let data = (input.data ?? '').trim()
    if (!data && input.sourceId) {
      const src = all.find((item) => item.id === input.sourceId)
      if (!src) throw new MockError(40401, '思维导图不存在')
      data = src.data
      if (tags === undefined) tags = src.tags ?? []
    }
    if (!data) {
      data = JSON.stringify({
        direction: 2,
        nodeData: {
          id: 'root',
          topic: title,
        },
      })
    }
    const nextId = all.reduce((max, item) => Math.max(max, item.id), 100) + 1
    const now = new Date().toISOString()
    const created: MindMapDetail = { id: nextId, isOfficial: false, subject, chapter, title, tags: tags ?? [], data, createdAt: now, updatedAt: now }
    store[key] = [created, ...mine]
    writeMockMindMapStore(store)
    return { item: created }
  }

  if (method === 'PUT' && idMatch) {
    const targetId = Number(idMatch[1])
    if (MOCK_OFFICIAL_MINDMAPS.some((item) => item.id === targetId)) {
      throw new MockError(40301, '官方 408 导图不可修改，可复制为我的导图后编辑')
    }
    const idx = mine.findIndex((item) => item.id === targetId)
    if (idx === -1) throw new MockError(40401, '思维导图不存在')
    const input = (body ?? {}) as MindMapInput
    const updated: MindMapDetail = {
      ...mine[idx],
      title: (input.title ?? '').trim() || mine[idx].title,
      subject: (input.subject ?? '').trim() || mine[idx].subject,
      chapter: (input.chapter ?? '').trim(),
      tags: Array.isArray(input.tags)
        ? [...new Set(input.tags.map((t) => t.trim().replace(/^#+/, '')).filter(Boolean))]
        : (mine[idx].tags ?? []),
      data: (input.data ?? '').trim() || mine[idx].data,
      updatedAt: new Date().toISOString(),
    }
    store[key] = mine.map((item) => (item.id === targetId ? updated : item))
    writeMockMindMapStore(store)
    return { item: updated }
  }

  if (method === 'DELETE' && idMatch) {
    const targetId = Number(idMatch[1])
    if (MOCK_OFFICIAL_MINDMAPS.some((item) => item.id === targetId)) {
      throw new MockError(40301, '官方 408 导图不可删除')
    }
    const updated = mine.filter((item) => item.id !== targetId)
    if (updated.length === mine.length) throw new MockError(40401, '思维导图不存在')
    store[key] = updated
    writeMockMindMapStore(store)
    return { id: targetId }
  }

  throw new MockError(40400, `mock 未实现的接口：${method} ${path}`)
}

export type { User }
