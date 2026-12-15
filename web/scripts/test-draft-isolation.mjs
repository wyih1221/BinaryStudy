import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const webRoot = path.resolve(__dirname, '..')
const require = createRequire(path.join(webRoot, 'package.json'))
const esbuild = require('esbuild')

function createMemoryStorage() {
  const store = new Map()
  let failOnKeys = new Set()

  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null
    },
    setItem(key, value) {
      if (failOnKeys.has(key)) {
        const err = new Error('QuotaExceededError')
        err.name = 'QuotaExceededError'
        throw err
      }
      store.set(key, String(value))
    },
    removeItem(key) {
      store.delete(key)
    },
    clear() {
      store.clear()
    },
    _raw() {
      return store
    },
    _setFailKeys(keys) {
      failOnKeys = new Set(keys)
    },
  }
}

const memoryStorage = createMemoryStorage()
globalThis.localStorage = memoryStorage

const entrySource = `
export { useAuth } from './src/stores/auth.ts'
export {
  DRAFT_KEY,
  UNCLAIMED_DRAFT_KEY,
  LEGACY_DRAFT_BACKUP_KEY,
  readDrafts,
  readUnclaimedDrafts,
  readLegacyDraftBackup,
  writeDraft,
  clearDraft,
  remapDrafts,
  claimLegacyDraft,
} from './src/pages/diary/diaryStore.ts'
export { draftContext, targets, executePlan } from './src/pages/assistant/notePlan.ts'
`

const bundled = await esbuild.build({
  stdin: {
    contents: entrySource,
    resolveDir: webRoot,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  define: {
    'import.meta.env.VITE_USE_MOCK': '"false"',
    'import.meta.env.VITE_API_BASE': '""',
  },
})

const modUrl = `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text, 'utf8').toString('base64')}`
const mod = await import(modUrl)

const {
  useAuth,
  readDrafts,
  readUnclaimedDrafts,
  readLegacyDraftBackup,
  writeDraft,
  clearDraft,
  claimLegacyDraft,
  draftContext,
  targets,
  executePlan,
} = mod

const DRAFT_KEY = mod.DRAFT_KEY ?? 'bh.diary.draft'
const UNCLAIMED_DRAFT_KEY = mod.UNCLAIMED_DRAFT_KEY ?? 'bh.diary.draft.unclaimed'
const LEGACY_DRAFT_BACKUP_KEY = mod.LEGACY_DRAFT_BACKUP_KEY ?? 'bh.diary.draft.legacyBackup'

assert.equal(mod.DRAFT_KEY, 'bh.diary.draft')
assert.equal(mod.UNCLAIMED_DRAFT_KEY, 'bh.diary.draft.unclaimed')
assert.equal(mod.LEGACY_DRAFT_BACKUP_KEY, 'bh.diary.draft.legacyBackup')

const userA = {
  id: 1,
  username: 'user_a',
  email: 'a@example.com',
  createdAt: '2026-12-01T00:00:00Z',
}

const userB = {
  id: 2,
  username: 'user_b',
  email: 'b@example.com',
  createdAt: '2026-12-01T00:00:00Z',
}

function loginAs(user) {
  useAuth.getState().setSession({ token: `token-${user.id}`, user })
}

function resetEnv() {
  memoryStorage._setFailKeys([])
  memoryStorage.clear()
  useAuth.getState().logout()
}

// 1. Isolation & pre-migration backup
{
  resetEnv()
  const seed = [
    {
      id: 'draft-a',
      ownerId: 1,
      at: null,
      title: '同名草稿',
      body: '账号A的内容',
      date: '2026-12-10',
      paper: 'cream',
      photos: [],
      mood: '',
      tags: ['A'],
      savedAt: 1700000002000,
    },
    {
      id: 'draft-b',
      ownerId: 2,
      at: null,
      title: '同名草稿',
      body: '账号B的内容',
      date: '2026-12-10',
      paper: 'cream',
      photos: [],
      mood: '',
      tags: ['B'],
      savedAt: 1700000003000,
    },
    {
      id: 'legacy-1',
      at: null,
      title: '旧版本草稿',
      body: '未归属旧草稿正文',
      date: '2026-12-01',
      paper: 'cream',
      photos: [],
      mood: '',
      tags: ['旧稿'],
      savedAt: 1700000001000,
    },
  ]
  const rawBefore = JSON.stringify(seed)
  localStorage.setItem(DRAFT_KEY, rawBefore)

  loginAs(userA)
  const draftsA = readDrafts()
  assert.equal(draftsA.length, 1, 'A should only see A draft before claim')
  assert.equal(draftsA[0].title, '同名草稿')
  assert.equal(draftsA[0].body, '账号A的内容')

  const unclaimedA = readUnclaimedDrafts()
  assert.equal(unclaimedA.length, 1)
  assert.equal(unclaimedA[0].title, '旧版本草稿')
  assert.ok(unclaimedA[0].legacyKey, 'legacy draft should have legacyKey')
  const legacyDraft = unclaimedA[0]

  const ctxA = JSON.parse(draftContext('草稿里现在有什么内容？', undefined))
  assert.equal(ctxA.count, 1)
  assert.equal(ctxA.items.length, 1)
  assert.equal(ctxA.items[0].body, '账号A的内容')

  const targetsA = await targets({ scope: 'draft', action: 'list', ids: [], query: '' })
  assert.equal(targetsA.length, 1)
  assert.equal(targetsA[0].body, '账号A的内容')

  await assert.rejects(
    () => executePlan(legacyDraft, { scope: 'draft', action: 'delete', ids: [], query: '' }, [], 0),
    /登录状态已变化/,
  )

  loginAs(userB)
  const draftsB = readDrafts()
  assert.equal(draftsB.length, 1, 'B should only see B draft before claim')
  assert.equal(draftsB[0].title, '同名草稿')
  assert.equal(draftsB[0].body, '账号B的内容')

  const unclaimedB = readUnclaimedDrafts()
  assert.equal(unclaimedB.length, 1)
  assert.equal(unclaimedB[0].title, '旧版本草稿')

  const ctxB = JSON.parse(draftContext('草稿里现在有什么内容？', undefined))
  assert.equal(ctxB.count, 1)
  assert.equal(ctxB.items.length, 1)
  assert.equal(ctxB.items[0].body, '账号B的内容')

  const targetsB = await targets({ scope: 'draft', action: 'list', ids: [], query: '' })
  assert.equal(targetsB.length, 1)
  assert.equal(targetsB[0].body, '账号B的内容')

  assert.equal(localStorage.getItem(LEGACY_DRAFT_BACKUP_KEY), rawBefore)
  assert.equal(readLegacyDraftBackup(), rawBefore)
  assert.equal(JSON.parse(localStorage.getItem(UNCLAIMED_DRAFT_KEY)).length, 1)
  assert.equal(JSON.parse(localStorage.getItem(DRAFT_KEY)).length, 2)

  // 2. Claiming by A & invisibility to B
  loginAs(userA)
  const claimRes = claimLegacyDraft(legacyDraft.legacyKey)
  assert.equal(claimRes.ok, true)
  assert.equal(claimRes.status, 'claimed')
  assert.equal(claimRes.draft.ownerId, 1)

  const afterClaimA = readDrafts()
  assert.equal(afterClaimA.length, 2)
  assert.ok(afterClaimA.some((d) => d.body === '账号A的内容'))
  assert.ok(afterClaimA.some((d) => d.body === '未归属旧草稿正文'))
  assert.equal(readUnclaimedDrafts().length, 0)

  const ctxAfterClaimA = JSON.parse(draftContext('草稿里现在有什么内容？', undefined))
  assert.equal(ctxAfterClaimA.count, 2)
  assert.equal(localStorage.getItem(LEGACY_DRAFT_BACKUP_KEY), rawBefore)

  loginAs(userB)
  const afterClaimB = readDrafts()
  assert.equal(afterClaimB.length, 1)
  assert.equal(afterClaimB[0].body, '账号B的内容')
  assert.equal(readUnclaimedDrafts().length, 0)

  const ctxAfterClaimB = JSON.parse(draftContext('草稿里现在有什么内容？', undefined))
  assert.equal(ctxAfterClaimB.count, 1)
  assert.equal(ctxAfterClaimB.items[0].body, '账号B的内容')

  const claimByB = claimLegacyDraft(legacyDraft.legacyKey)
  assert.deepEqual(claimByB, { ok: false, status: 'not-found' })

  await assert.rejects(
    () => executePlan(claimRes.draft, { scope: 'draft', action: 'delete', ids: [], query: '' }, [], 0),
    /登录状态已变化/,
  )

  // 3. Repeated claim idempotency
  loginAs(userA)
  const repeatClaim = claimLegacyDraft(legacyDraft.legacyKey)
  assert.equal(repeatClaim.ok, true)
  assert.equal(repeatClaim.status, 'already-claimed')
  assert.equal(readDrafts().length, 2)

  // Re-inject same legacy draft into unclaimed & main storage
  const rawLegacyOnly = {
    id: 'legacy-1',
    at: null,
    title: '旧版本草稿',
    body: '未归属旧草稿正文',
    date: '2026-12-01',
    paper: 'cream',
    photos: [],
    mood: '',
    tags: ['旧稿'],
    savedAt: 1700000001000,
  }
  localStorage.setItem(UNCLAIMED_DRAFT_KEY, JSON.stringify([rawLegacyOnly]))
  const currentMain = JSON.parse(localStorage.getItem(DRAFT_KEY))
  localStorage.setItem(DRAFT_KEY, JSON.stringify([...currentMain, rawLegacyOnly]))

  const repeatAfterReinject = claimLegacyDraft(legacyDraft.legacyKey)
  assert.equal(repeatAfterReinject.ok, true)
  assert.equal(repeatAfterReinject.status, 'already-claimed')
  assert.equal(readDrafts().length, 2, 're-injected legacy draft must not duplicate')
  assert.equal(readUnclaimedDrafts().length, 0)
  assert.equal(localStorage.getItem(LEGACY_DRAFT_BACKUP_KEY), rawBefore)
}

// 4a. Legacy single-object format
{
  resetEnv()
  const single = {
    id: 'single',
    at: null,
    title: '单对象旧草稿',
    body: '旧格式',
    date: '2026-10-01',
    paper: 'cream',
    photos: [],
    mood: '',
    tags: [],
    savedAt: 1700000000000,
  }
  const rawSingle = JSON.stringify(single)
  localStorage.setItem(DRAFT_KEY, rawSingle)

  loginAs(userA)
  assert.equal(readDrafts().length, 0)
  const unclaimed = readUnclaimedDrafts()
  assert.equal(unclaimed.length, 1)
  assert.equal(unclaimed[0].title, '单对象旧草稿')
  assert.equal(readLegacyDraftBackup(), rawSingle)
}

// 4b. ID and at collision on claim
{
  resetEnv()
  loginAs(userA)
  assert.equal(
    writeDraft({
      id: 'new',
      at: null,
      title: 'A的new',
      body: 'A本体',
      date: '2026-12-11',
      paper: 'cream',
      photos: [],
      mood: '',
      tags: [],
      savedAt: 1700000010000,
    }),
    true,
  )
  assert.equal(
    writeDraft({
      id: '42',
      at: 42,
      title: 'A的42',
      body: 'A笔记草稿',
      date: '2026-12-11',
      paper: 'cream',
      photos: [],
      mood: '',
      tags: [],
      savedAt: 1700000011000,
    }),
    true,
  )

  const existing = JSON.parse(localStorage.getItem(DRAFT_KEY))
  localStorage.setItem(
    DRAFT_KEY,
    JSON.stringify([
      ...existing,
      {
        id: 'new',
        at: null,
        title: '旧的new',
        body: '旧本体',
        date: '2026-12-01',
        paper: 'cream',
        photos: [],
        mood: '',
        tags: [],
        savedAt: 1700000005000,
      },
      {
        id: '42',
        at: 42,
        title: '旧的42',
        body: '旧笔记草稿',
        date: '2026-12-02',
        paper: 'cream',
        photos: [],
        mood: '',
        tags: [],
        savedAt: 1700000006000,
      },
    ]),
  )

  const unclaimed = readUnclaimedDrafts()
  assert.equal(unclaimed.length, 2)
  const legacyNew = unclaimed.find((d) => d.body === '旧本体')
  const legacy42 = unclaimed.find((d) => d.body === '旧笔记草稿')

  const resNew = claimLegacyDraft(legacyNew.legacyKey)
  assert.equal(resNew.ok, true)
  assert.notEqual(resNew.draft.id, 'new')

  const res42 = claimLegacyDraft(legacy42.legacyKey)
  assert.equal(res42.ok, true)
  assert.notEqual(res42.draft.id, '42')
  assert.equal(res42.draft.at, null)

  const allA = readDrafts()
  assert.equal(allA.length, 4)
  assert.ok(allA.some((d) => d.id === 'new' && d.body === 'A本体'))
  assert.ok(allA.some((d) => d.id === '42' && d.at === 42 && d.body === 'A笔记草稿'))
  assert.ok(allA.some((d) => d.body === '旧本体'))
  assert.ok(allA.some((d) => d.body === '旧笔记草稿'))
}

// 4c. Logged out behavior
{
  resetEnv()
  loginAs(userA)
  writeDraft({
    id: 'owned-1',
    at: null,
    title: '已登录草稿',
    body: '内容',
    date: '2026-12-12',
    paper: 'cream',
    photos: [],
    mood: '',
    tags: [],
    savedAt: 1700000020000,
  })
  const cur = JSON.parse(localStorage.getItem(DRAFT_KEY))
  localStorage.setItem(
    DRAFT_KEY,
    JSON.stringify([
      ...cur,
      {
        id: 'legacy-logout',
        at: null,
        title: '未登录旧稿',
        body: '旧内容',
        date: '2026-12-01',
        paper: 'cream',
        photos: [],
        mood: '',
        tags: [],
        savedAt: 1700000001000,
      },
    ]),
  )
  useAuth.getState().logout()

  assert.deepEqual(readDrafts(), [])
  assert.equal(
    writeDraft({
      id: 'anon',
      at: null,
      title: '匿名',
      body: '匿名',
      date: '2026-12-12',
      paper: 'cream',
      photos: [],
      mood: '',
      tags: [],
      savedAt: 1700000021000,
    }),
    false,
  )
  assert.equal(clearDraft('owned-1'), false)
  assert.deepEqual(claimLegacyDraft('legacy-logout'), { ok: false, status: 'unauthenticated' })
}

// 4d. plan.action === 'create' via targets + executePlan
{
  resetEnv()
  loginAs(userA)
  const createdTargets = await targets({ scope: 'draft', action: 'create', ids: [], query: '' })
  assert.equal(createdTargets.length, 1)
  assert.equal(createdTargets[0].ownerId, 1)

  const href = await executePlan(
    createdTargets[0],
    { scope: 'draft', action: 'create', ids: [], query: '', title: '助手新建草稿', body: '新建正文' },
    [],
    0,
  )
  assert.ok(href.startsWith('/notes/drafts/'))
  const drafts = readDrafts()
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].title, '助手新建草稿')
  assert.equal(drafts[0].ownerId, 1)
}

// 4e. Storage quota failure on legacyBackup
{
  resetEnv()
  const rawQuota = JSON.stringify([
    {
      id: 'quota-legacy',
      at: null,
      title: '配额测试旧稿',
      body: '保留原文',
      date: '2026-12-01',
      paper: 'cream',
      photos: [],
      mood: '',
      tags: [],
      savedAt: 1700000001000,
    },
  ])
  localStorage.setItem(DRAFT_KEY, rawQuota)
  memoryStorage._setFailKeys([LEGACY_DRAFT_BACKUP_KEY])

  loginAs(userA)
  assert.deepEqual(readDrafts(), [])
  const unclaimed = readUnclaimedDrafts()
  assert.equal(unclaimed.length, 1)
  assert.equal(unclaimed[0].title, '配额测试旧稿')
  assert.equal(localStorage.getItem(DRAFT_KEY), rawQuota)
}

console.log('✓ test-draft-isolation passed')
