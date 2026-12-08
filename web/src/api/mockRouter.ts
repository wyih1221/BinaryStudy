import type { AuthResult, LoginInput, RegisterInput, User } from './types'
import type { FortuneDraw } from './fortune'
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

  throw new MockError(40400, `mock 未实现的接口：${method} ${path}`)
}

const MOCK_FORTUNE_KEY = 'bh.mock.fortune'
const MOCK_LOTS: Array<Omit<FortuneDraw, 'id' | 'subject' | 'wish' | 'drawnAt'>> = [
  {
    lotNo: 1,
    level: '上上签',
    title: '登科破竹',
    poem: ['十年磨剑试新锋，', '笔落纸间自生风。', '莫问前路山几重，', '一鼓作气万难空。'],
    summary: '今日手感极佳，理解力与反应速度都在高位，适合整套限时刷题或攻克压轴模块。',
    goodFor: '整套限时模考、攻克压轴题、复盘高频考点',
    avoidFor: '反复翻看已经滚瓜烂熟的入门概念',
    aspects: { rhythm: '连续专注 50 分钟再休息 10 分钟', focus: '优先拿分值大、思路连贯的综合大题', mindset: '稳中带锐，写完先验算再对答案' },
  },
  {
    lotNo: 5,
    level: '上签',
    title: '渐入佳境',
    poem: ['行至中盘气自沉，', '千回百转见真金。', '莫急一时未尽意，', '慢火熬茶始得醇。'],
    summary: '状态越写越顺，先做热身题找回节奏后准确率会明显走高。',
    goodFor: '先易后难阶梯刷题、补齐薄弱章节',
    avoidFor: '刚坐下就拿最难真题当头一棒',
    aspects: { rhythm: '前 15 分钟做 5 道熟题找手感', focus: '中档题的解题模板与得分步骤', mindset: '允许起步慢半拍，越往后越稳' },
  },
  {
    lotNo: 12,
    level: '中吉',
    title: '稳步前行',
    poem: ['步履不疾亦不迟，', '恰如春雨润新枝。', '今日功课今日毕，', '明朝自会添新知。'],
    summary: '没有大起大落，按既定学习目标推进就是最大的胜利。',
    goodFor: '日常打卡、听课笔记整理、常规作业',
    avoidFor: '临时给自己加过高期望导致挫败',
    aspects: { rhythm: '保持固定作息，饭后散步醒脑', focus: '把当天课堂重点消化完毕', mindset: '平平淡淡的推进，积少成多最可怕' },
  },
  {
    lotNo: 18,
    level: '中签',
    title: '稳住别浪',
    poem: ['波澜微起莫惊慌，', '先读题干莫匆忙。', '一字看漏千般错，', '细审条件保无妨。'],
    summary: '今天容易因为求快而看漏题干里的限制条件，慢半拍反而最快。',
    goodFor: '圈画题干关键词、核对单位与符号',
    avoidFor: '扫一眼题目就凭直觉秒选',
    aspects: { rhythm: '先做 15 道基础题稳住心神', focus: '「不正确」「至少」等限定词', mindset: '慢一点看清题意，省下后面改错时间' },
  },
  {
    lotNo: 28,
    level: '平签',
    title: '心平气和',
    poem: ['签文原是心头镜，', '好坏皆由自己成。', '今日无风亦无浪，', '安稳读书便是晴。'],
    summary: '平静本身就是很好的状态，坐在桌前翻开书就已经超过大多数人。',
    goodFor: '日常刷题、复习错题、保持专注习惯',
    avoidFor: '把希望寄托在运气上、忽略练习',
    aspects: { rhythm: '保持平时的作息与步调', focus: '当前正在学的那一页内容', mindset: '签是提醒，底气来自于做过的题' },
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

export type { User }
