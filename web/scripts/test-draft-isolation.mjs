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
  QUARANTINED_DRAFT_KEY,
  LEGACY_DRAFT_BACKUP_KEY,
  DRAFT_STORAGE_VERSION_KEY,
  readDrafts,
  readUnclaimedDrafts,
  readQuarantinedDrafts,
  readCorruptedDraftStorage,
  readLegacyDraftBackup,
  migrateLegacyDrafts,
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
  readQuarantinedDrafts,
  readCorruptedDraftStorage,
  readLegacyDraftBackup,
  migrateLegacyDrafts,
  writeDraft,
  clearDraft,
  remapDrafts,
  claimLegacyDraft,
  draftContext,
  targets,
  executePlan,
} = mod

const DRAFT_KEY = mod.DRAFT_KEY ?? 'bh.diary.draft'
const UNCLAIMED_DRAFT_KEY = mod.UNCLAIMED_DRAFT_KEY ?? 'bh.diary.draft.unclaimed'
const QUARANTINED_DRAFT_KEY = mod.QUARANTINED_DRAFT_KEY ?? 'bh.diary.draft.quarantined'
const LEGACY_DRAFT_BACKUP_KEY = mod.LEGACY_DRAFT_BACKUP_KEY ?? 'bh.diary.draft.legacyBackup'
const DRAFT_STORAGE_VERSION_KEY = mod.DRAFT_STORAGE_VERSION_KEY ?? 'bh.diary.draft.version'

assert.equal(mod.DRAFT_KEY, 'bh.diary.draft')
assert.equal(mod.UNCLAIMED_DRAFT_KEY, 'bh.diary.draft.unclaimed')
assert.equal(mod.QUARANTINED_DRAFT_KEY, 'bh.diary.draft.quarantined')
assert.equal(mod.LEGACY_DRAFT_BACKUP_KEY, 'bh.diary.draft.legacyBackup')
assert.equal(mod.DRAFT_STORAGE_VERSION_KEY, 'bh.diary.draft.version')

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
  assert.equal(ctxA.items[0].title, '同名草稿')
  assert.equal('body' in ctxA.items[0], false)

  const readCtxA = JSON.parse(draftContext('总结《同名草稿》这篇草稿', undefined))
  assert.equal(readCtxA.items[0].body, '账号A的内容')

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
  assert.equal(ctxB.items[0].title, '同名草稿')
  assert.equal('body' in ctxB.items[0], false)

  const readCtxB = JSON.parse(draftContext('总结《同名草稿》这篇草稿', undefined))
  assert.equal(readCtxB.items[0].body, '账号B的内容')

  const targetsB = await targets({ scope: 'draft', action: 'list', ids: [], query: '' })
  assert.equal(targetsB.length, 1)
  assert.equal(targetsB[0].body, '账号B的内容')

  // Pure read-only getters must NOT mutate storage before explicit migration
  assert.equal(localStorage.getItem(DRAFT_KEY), rawBefore)
  assert.equal(localStorage.getItem(LEGACY_DRAFT_BACKUP_KEY), null)
  assert.equal(localStorage.getItem(UNCLAIMED_DRAFT_KEY), null)
  assert.equal(localStorage.getItem(DRAFT_STORAGE_VERSION_KEY), null)

  const mig = migrateLegacyDrafts()
  assert.deepEqual(mig, { ok: true, migrated: true, corrupted: false })
  assert.equal(localStorage.getItem(LEGACY_DRAFT_BACKUP_KEY), rawBefore)
  assert.equal(readLegacyDraftBackup(), rawBefore)
  assert.equal(JSON.parse(localStorage.getItem(UNCLAIMED_DRAFT_KEY)).length, 1)
  assert.equal(JSON.parse(localStorage.getItem(DRAFT_KEY)).length, 2)
  assert.equal(localStorage.getItem(DRAFT_STORAGE_VERSION_KEY), '2')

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
  assert.equal(ctxAfterClaimB.items[0].title, '同名草稿')
  assert.equal(JSON.parse(draftContext('总结《同名草稿》这篇草稿', undefined)).items[0].body, '账号B的内容')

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
  assert.deepEqual(migrateLegacyDrafts(), { ok: true, migrated: true, corrupted: false })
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

// 5. Corrupted storage protection
{
  for (const corruptedRaw of ['{not valid json', '"just-a-string"', JSON.stringify([{ title: 'ok' }])]) {
    resetEnv()
    localStorage.setItem(DRAFT_KEY, corruptedRaw)
    loginAs(userA)

    assert.deepEqual(readDrafts(), [])
    assert.deepEqual(readCorruptedDraftStorage(), { key: DRAFT_KEY, raw: corruptedRaw })
    assert.deepEqual(migrateLegacyDrafts(), { ok: false, migrated: false, corrupted: true })
    assert.equal(
      writeDraft({
        id: 'new-safe',
        at: null,
        title: '不应覆盖',
        body: '正文',
        date: '2026-12-15',
        paper: 'cream',
        photos: [],
        mood: '',
        tags: [],
        savedAt: 1700000050000,
      }),
      false,
    )
    assert.equal(clearDraft('new-safe'), false)
    assert.deepEqual(claimLegacyDraft('new-safe'), { ok: false, status: 'corrupted-storage' })
    remapDrafts({ '1': 2 })
    assert.equal(localStorage.getItem(DRAFT_KEY), corruptedRaw, 'corrupted raw storage must remain intact')
  }
}

// 6. Abnormal ownerId quarantine (never treated as unclaimed legacy)
{
  resetEnv()
  localStorage.setItem(
    DRAFT_KEY,
    JSON.stringify([
      { id: 'q-str', ownerId: '2', at: null, title: '字符串归属', body: '私人内容1', date: '2026-12-10', savedAt: 1700000001000 },
      { id: 'q-null', ownerId: null, at: null, title: '空归属', body: '私人内容2', date: '2026-12-10', savedAt: 1700000002000 },
      { id: 'q-obj', ownerId: {}, at: null, title: '对象归属', body: '私人内容3', date: '2026-12-10', savedAt: 1700000003000 },
      { id: 'leg-ok', at: null, title: '真旧稿', body: '旧稿内容', date: '2026-12-01', savedAt: 1700000000500 },
    ]),
  )

  loginAs(userA)
  assert.equal(readDrafts().length, 0)
  assert.equal(readUnclaimedDrafts().length, 1)
  assert.equal(readUnclaimedDrafts()[0].id, 'leg-ok')
  assert.equal(readQuarantinedDrafts().length, 3)

  migrateLegacyDrafts()
  assert.equal(JSON.parse(localStorage.getItem(QUARANTINED_DRAFT_KEY)).length, 3)
  assert.equal(JSON.parse(localStorage.getItem(UNCLAIMED_DRAFT_KEY)).length, 1)
  assert.equal(draftContext('草稿里现在有什么内容？', undefined), JSON.stringify({ source: 'local-drafts', mode: 'list', count: 0, items: [] }))

  assert.deepEqual(claimLegacyDraft('q-str'), { ok: false, status: 'not-found' })
  loginAs(userB)
  assert.equal(readDrafts().length, 0)
  assert.deepEqual(claimLegacyDraft('q-str'), { ok: false, status: 'not-found' })
}

// 7. Full-content fingerprint (different tags/mood/paper/time/photos do NOT collide)
{
  resetEnv()
  localStorage.setItem(
    DRAFT_KEY,
    JSON.stringify([
      {
        id: 'same',
        at: null,
        title: '同标题',
        body: '同正文',
        date: '2026-12-10',
        time: '09:00',
        paper: 'cream',
        mood: '平静',
        tags: ['数据结构'],
        photos: [],
        savedAt: 1700000001000,
      },
      {
        id: 'same',
        at: null,
        title: '同标题',
        body: '同正文',
        date: '2026-12-10',
        time: '09:00',
        paper: 'cream',
        mood: '平静',
        tags: ['操作系统'],
        photos: [],
        savedAt: 1700000001000,
      },
      {
        id: 'same',
        at: null,
        title: '同标题',
        body: '同正文',
        date: '2026-12-10',
        time: '10:00',
        paper: 'rose',
        mood: '开心',
        tags: ['数据结构'],
        photos: [{ id: 'p1', name: 'a.png' }],
        savedAt: 1700000001000,
      },
    ]),
  )

  loginAs(userA)
  const unclaimed = readUnclaimedDrafts()
  assert.equal(unclaimed.length, 3, 'all 3 legacy drafts with different metadata must stay distinct')
  assert.equal(new Set(unclaimed.map((d) => d.legacyKey)).size, 3)

  migrateLegacyDrafts()
  assert.equal(JSON.parse(localStorage.getItem(UNCLAIMED_DRAFT_KEY)).length, 3)
}

// 8. Note association validation on claim (knownNoteIds)
{
  resetEnv()
  localStorage.setItem(
    DRAFT_KEY,
    JSON.stringify([
      { id: '42', at: 42, title: '关联42-未验证', body: 'A', date: '2026-12-01', savedAt: 1700000001000 },
      { id: '99', at: 99, title: '关联99-已验证', body: 'B', date: '2026-12-01', savedAt: 1700000002000 },
    ]),
  )

  loginAs(userA)
  const unclaimed = readUnclaimedDrafts()
  const d42 = unclaimed.find((d) => d.at === 42)
  const d99 = unclaimed.find((d) => d.at === 99)

  const res42 = claimLegacyDraft(d42.legacyKey, { knownNoteIds: [99] })
  assert.equal(res42.ok, true)
  assert.equal(res42.draft.at, null, 'unverified note association must detach to standalone draft')
  assert.notEqual(res42.draft.id, '42')

  const res99 = claimLegacyDraft(d99.legacyKey, { knownNoteIds: [99] })
  assert.equal(res99.ok, true)
  assert.equal(res99.draft.at, 99, 'verified note association should be preserved')
}

// 9. Multi-tab expectedSavedAt conflict guard
{
  resetEnv()
  loginAs(userA)
  assert.equal(
    writeDraft({
      id: 'tab-draft',
      at: null,
      title: 'v1',
      body: '内容v1',
      date: '2026-12-15',
      paper: 'cream',
      photos: [],
      mood: '',
      tags: [],
      savedAt: 1000,
    }),
    true,
  )
  // Tab B saves newer version (savedAt: 2000)
  assert.equal(
    writeDraft(
      {
        id: 'tab-draft',
        at: null,
        title: 'v2',
        body: '内容v2',
        date: '2026-12-15',
        paper: 'cream',
        photos: [],
        mood: '',
        tags: [],
        savedAt: 2000,
      },
      { expectedSavedAt: 1000 },
    ),
    true,
  )
  // Stale Tab A tries to overwrite with expectedSavedAt: 1000 -> rejected
  assert.equal(
    writeDraft(
      {
        id: 'tab-draft',
        at: null,
        title: 'stale-v1',
        body: '旧覆盖',
        date: '2026-12-15',
        paper: 'cream',
        photos: [],
        mood: '',
        tags: [],
        savedAt: 2500,
      },
      { expectedSavedAt: 1000 },
    ),
    false,
  )
  const drafts = readDrafts()
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].title, 'v2')
  // Publishing an older snapshot must not remove the draft saved in another tab.
  assert.equal(clearDraft('tab-draft', null, 1000), false)
  assert.equal(readDrafts()[0].title, 'v2')
  assert.equal(clearDraft('tab-draft', null, 2000), true)
  assert.equal(readDrafts().length, 0)
  assert.equal(clearDraft('tab-draft', null, 2000), true)

  assert.equal(writeDraft({ ...drafts[0], at: 42 }), true)
  assert.equal(clearDraft('42', 42, 2000), false)
  assert.equal(readDrafts()[0].title, 'v2')
  assert.equal(clearDraft('tab-draft'), true)
  assert.equal(readDrafts().length, 0)
}

console.log('✓ test-draft-isolation passed')
