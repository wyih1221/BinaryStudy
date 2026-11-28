import type { AuthResult, LoginInput, RegisterInput, User } from './types'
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

  throw new MockError(40400, `mock 未实现的接口：${method} ${path}`)
}

export type { User }
