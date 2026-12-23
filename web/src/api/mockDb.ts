import type { User } from './types'

/** 内置 mock：无后端时让前端能完整跑通，接后端后关掉 VITE_USE_MOCK 即可 */

interface MockUser extends User {
  password: string
}

interface MockDb {
  users: MockUser[]
}

const DB_KEY = 'bh.mock.db'

function loadDb(): MockDb {
  try {
    const raw = localStorage.getItem(DB_KEY)
    if (raw) return JSON.parse(raw) as MockDb
  } catch {
    /* 解析失败则重建 */
  }
  const seeded: MockDb = {
    users: [
      {
        id: 1,
        username: 'miyan',
        email: 'miyan@example.com',
        password: '123456',
        createdAt: new Date('2026-09-01T08:00:00Z').toISOString(),
      },
    ],
  }
  saveDb(seeded)
  return seeded
}

function saveDb(db: MockDb) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db))
  } catch {
    /* ignore */
  }
}

function toPublic(u: MockUser): User {
  return { id: u.id, username: u.username, email: u.email, createdAt: u.createdAt, settings: u.settings }
}

function delay(ms = 260) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function makeToken(userId: number): string {
  return `mock.${userId}.${Date.now()}`
}

export function parseToken(token: string | null): number | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts[0] !== 'mock') return null
  const id = Number(parts[1])
  return Number.isFinite(id) ? id : null
}

export { toPublic, loadDb, saveDb, delay }
