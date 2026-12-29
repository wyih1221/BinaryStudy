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
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null
    },
    setItem(key, value) {
      store.set(key, String(value))
    },
    removeItem(key) {
      store.delete(key)
    },
    clear() {
      store.clear()
    },
  }
}

globalThis.localStorage = createMemoryStorage()

const entrySource = `
export { useAuth } from './src/stores/auth.ts'
export { writeDraft, clearDraft, readDrafts, validDiaryDay } from './src/pages/diary/diaryStore.ts'
export * from './src/pages/assistant/notePlan.ts'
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
  writeDraft,
  draftContext,
  planDraftContext,
  serializeDraftSelection,
} = mod

for (const day of ['2024-02-29', '1970-01-01', '9999-12-31']) assert.equal(mod.validDiaryDay(day), true)
for (const day of [null, '', '0001-01-01', '2025-02-29', '2026-2-1', '2026-04-31', '2026-05-01T12:00:00Z']) {
  assert.equal(mod.validDiaryDay(day), false)
}

const userA = {
  id: 1,
  username: 'user_a',
  email: 'a@example.com',
  createdAt: '2026-12-01T00:00:00Z',
}

function seedDrafts(list) {
  globalThis.localStorage.clear()
  useAuth.getState().setSession({ token: 'tok-1', user: userA })
  for (const item of list) {
    assert.equal(writeDraft(item), true)
  }
}

const draftA = {
  id: 'd-a',
  at: null,
  title: 'A',
  body: 'A的机密内容',
  date: '2026-12-10',
  paper: 'cream',
  photos: [],
  mood: '专注',
  tags: ['A'],
  savedAt: 1700000001000,
}

const draftB = {
  id: 'd-b',
  at: null,
  title: 'B',
  body: 'B的机密内容',
  date: '2026-12-11',
  paper: 'blue',
  photos: [],
  mood: '平静',
  tags: ['B'],
  savedAt: 1700000002000,
}

// 1. Count query must NOT include any draft body
{
  seedDrafts([draftA, draftB])
  assert.equal(typeof planDraftContext, 'function', 'planDraftContext must be exported')

  for (const query of ['我有几篇草稿？', '草稿箱有多少篇']) {
    const plan = planDraftContext(query, undefined)
    assert.deepEqual(plan, { kind: 'local-count', count: 2 })
    const raw = draftContext(query, undefined)
    const parsed = JSON.parse(raw)
    assert.equal(parsed.mode, 'count')
    assert.equal(parsed.count, 2)
    assert.deepEqual(parsed.items, [])
    assert.equal(raw.includes('A的机密内容'), false)
    assert.equal(raw.includes('B的机密内容'), false)
  }
}

// 2. List query must NOT include any draft body
{
  seedDrafts([draftA, draftB])
  for (const query of ['看看我的草稿', '列出所有草稿']) {
    const plan = planDraftContext(query, undefined)
    assert.equal(plan.kind, 'local-list')
    assert.equal(plan.count, 2)
    assert.equal(plan.drafts.length, 2)

    const raw = draftContext(query, undefined)
    const parsed = JSON.parse(raw)
    assert.equal(parsed.mode, 'list')
    assert.equal(parsed.count, 2)
    assert.equal(parsed.items.length, 2)
    for (const item of parsed.items) {
      assert.equal('body' in item, false, 'list metadata must omit body')
    }
    assert.equal(raw.includes('A的机密内容'), false)
    assert.equal(raw.includes('B的机密内容'), false)
  }
}

// 3. Clear query must NOT include any draft body
{
  seedDrafts([draftA, draftB])
  for (const [query, prev, resolved] of [
    ['帮我清空草稿箱', undefined, true],
    ['把草稿全删了', undefined, true],
    ['删除所有草稿', undefined, true],
    ['清除', '当前有 2 篇草稿', false],
    ['不要清空草稿箱', undefined, false],
    ['清空草稿箱？', undefined, false],
  ]) {
    const plan = planDraftContext(query, prev)
    assert.deepEqual(plan, { kind: 'local-clear', count: 2, resolved })
    const raw = draftContext(query, prev)
    const parsed = JSON.parse(raw)
    assert.equal(parsed.mode, 'clear')
    assert.equal(parsed.count, 2)
    assert.deepEqual(parsed.items, [])
    assert.equal(raw.includes('A的机密内容'), false)
    assert.equal(raw.includes('B的机密内容'), false)
  }
}

// 4. Title query (unique match — asking A without B; longest match; ASCII word boundary)
{
  const ds = {
    ...draftA,
    id: 'd-ds',
    title: '数据结构',
    body: '数据结构正文',
    savedAt: 1700000003000,
  }
  const dsReview = {
    ...draftA,
    id: 'd-ds-rev',
    title: '数据结构复习',
    body: '数据结构复习正文',
    savedAt: 1700000004000,
  }
  seedDrafts([draftA, draftB, ds, dsReview])

  for (const query of ['总结一下《A》这篇草稿', 'A 这篇草稿写了什么']) {
    const plan = planDraftContext(query, undefined)
    assert.equal(plan.kind, 'send')
    assert.equal(plan.mode, 'single')
    assert.equal(plan.drafts.length, 1)
    assert.equal(plan.drafts[0].id, 'd-a')

    const raw = draftContext(query, undefined)
    const parsed = JSON.parse(raw)
    assert.equal(parsed.mode, 'single')
    assert.equal(parsed.items.length, 1)
    assert.equal(raw.includes('A的机密内容'), true)
    assert.equal(raw.includes('B的机密内容'), false)
  }

  const longestPlan = planDraftContext('帮我看看数据结构复习草稿', undefined)
  assert.equal(longestPlan.kind, 'send')
  assert.equal(longestPlan.drafts.length, 1)
  assert.equal(longestPlan.drafts[0].id, 'd-ds-rev')

  // ASCII word boundary: "API" must NOT match title "A"
  const boundaryPlan = planDraftContext('草稿里的 API 设计', undefined)
  assert.notEqual(boundaryPlan.kind, 'send')
}

// 5. Duplicate titles must ask user to disambiguate
{
  const dup1 = { ...draftA, id: 'dup-1', title: '复习', body: '复习1', savedAt: 1700000005000 }
  const dup2 = { ...draftB, id: 'dup-2', title: '复习', body: '复习2', savedAt: 1700000006000 }
  seedDrafts([dup1, dup2, draftA])

  const plan = planDraftContext('总结《复习》这篇草稿', undefined)
  assert.equal(plan.kind, 'disambiguate')
  assert.equal(plan.matches.length, 2)
  assert.equal(draftContext('总结《复习》这篇草稿', undefined), undefined)
}

// 6. Explicit multi-draft scopes can be used by automatic mode
{
  seedDrafts([draftA, draftB])
  for (const query of ['分析一下我全部草稿', '对比《A》和《B》两篇草稿']) {
    const plan = planDraftContext(query, undefined)
    assert.equal(plan.kind, 'confirm-scope')
    assert.equal(plan.candidates.length, 2)
    assert.equal(plan.resolved, true)
    assert.equal(draftContext(query, undefined), undefined)
  }

  const singlePayload = JSON.parse(serializeDraftSelection([draftA], 2))
  assert.equal(singlePayload.mode, 'single')
  assert.equal(singlePayload.count, 2)
  assert.equal(singlePayload.items.length, 1)
  assert.equal(singlePayload.items[0].body, 'A的机密内容')

  const multiPayload = JSON.parse(serializeDraftSelection([draftA, draftB], 2))
  assert.equal(multiPayload.mode, 'selected')
  assert.equal(multiPayload.count, 2)
  assert.equal(multiPayload.items.length, 2)
}

// 7. Non-read / create / single-draft / empty-draft edge cases
{
  seedDrafts([draftA, draftB])
  for (const query of ['帮我新建一篇草稿', '不要读取草稿']) {
    assert.deepEqual(planDraftContext(query, undefined), { kind: 'none' })
    assert.equal(draftContext(query, undefined), undefined)
  }

  seedDrafts([draftA])
  for (const query of ['总结草稿《不存在》', '我不同意把草稿发给模型，请解释如何编辑草稿', '对比草稿《A》和《不存在》']) {
    assert.notEqual(planDraftContext(query, undefined).kind, 'send')
  }
  const onlyOnePlan = planDraftContext('帮我总结这篇草稿', undefined)
  assert.equal(onlyOnePlan.kind, 'send')
  assert.equal(onlyOnePlan.drafts.length, 1)
  assert.equal(onlyOnePlan.drafts[0].id, 'd-a')

  seedDrafts([])
  assert.deepEqual(planDraftContext('分析我的草稿', undefined), { kind: 'local-count', count: 0 })
}

for (const text of ['讲讲草稿箱功能', '不要发给模型，我的草稿怎么同步']) {
  assert.equal(planDraftContext(text, undefined, [draftA]).kind, 'none')
}
const dup = { ...draftA, id: 'other' }
assert.equal(planDraftContext('对比《A》和《B》两篇草稿', undefined, [draftA, dup, draftB]).kind, 'disambiguate')
const action = { scope: 'draft', action: 'delete', query: '', ids: [] }
await assert.rejects(mod.targets(action), /范围/)
assert.equal((await mod.targets({ ...action, selectedDrafts: [draftA, draftB] })).length, 2)
const draftC = { ...draftA, id: 'd-c', title: 'C', body: '第三篇' }
seedDrafts([draftA, draftB, draftC])
const selectedDrafts = mod.readDrafts().filter(d => d.id !== draftC.id)
const frozen = { ...action, selectedDrafts }
assert.equal(writeDraft({ ...draftC, id: 'd-d' }), true)
assert.equal((await mod.targets(frozen)).length, 2)
assert.equal(writeDraft({ ...selectedDrafts[0], savedAt: Date.now(), body: '新内容' }), true)
await assert.rejects(mod.executePlan(selectedDrafts[0], frozen, [], 0), /变更/)
await mod.executePlan(selectedDrafts[1], frozen, [], 0)
assert.deepEqual(mod.readDrafts().map(x => x.id).sort(), [selectedDrafts[0].id, 'd-c', 'd-d'].sort())
const oversized = [draftA, draftB, draftC].map(x => ({ ...x, body: '字'.repeat(25000) }))
assert.ok(JSON.parse(serializeDraftSelection(oversized, 3)).items.length < 3)
await assert.rejects(mod.targets({ ...frozen, selectedDrafts: oversized, body: '替换' }), /节选/)
const edit = { action: 'edit', scope: 'draft', query: '乙', attached: draftA, ids: [] }
assert.deepEqual(await mod.targets(edit), [])
assert.deepEqual(await mod.targets({ ...edit, query: draftA.title }), [draftA])
assert.deepEqual(await mod.targets({ ...edit, query: '', match_date: '1999-01-01' }), [])
console.log('✓ test-draft-scope passed')
