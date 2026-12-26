import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

// Exercise the actual hook with a controlled scheduler and network, without a browser.
const source = readFileSync(new URL('../src/lib/useAnswerDraft.tsx', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
})
const storage = new Map()
const sessionStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
}
let scheduled, cleanup
const window = {
  setTimeout(fn) { scheduled = fn; return 1 },
  clearTimeout() { scheduled = undefined },
}
class ApiError extends Error { code = 40912; data = ['remote'] }
const hooks = {
  useAuth: () => 7, useState: value => [value, () => {}], useRef: current => ({ current }),
  useLayoutEffect(fn) { cleanup = fn() }, useEffect() {}, useCallback: fn => fn,
  useBeforeUnload() {}, useBlocker: () => ({ state: 'idle' }), ApiError,
}
const exports = {}
new Function('exports', 'require', 'sessionStorage', 'window', outputText)(exports, () => hooks, sessionStorage, window)
const key = 'bs.answer.7.practice.x.q'
for (const mode of ['failed', 'saved', 'expired', 'unmounted', 'conflict', 'latestFailed']) {
  storage.clear()
  let reject, resolve
  const first = new Promise((yes, no) => { resolve = yes; reject = no })
  const calls = []
  const now = Date.now
  const deadline = now() + 10000
  const draft = exports.useAnswerDraft('practice.x.q', [], deadline, async (parts, base) => {
    calls.push([parts, base])
    if (calls.length === 1) return first
    if (mode === 'latestFailed') throw new Error('offline')
    return parts
  })
  draft.change(['A'], true)
  draft.change(['B'])
  draft.change(['C'], true)
  if (mode === 'unmounted') cleanup()
  if (mode === 'expired') Date.now = () => deadline
  if (mode === 'saved') resolve(['A'])
  else reject(mode === 'conflict' ? new ApiError('conflict') : new Error('offline'))
  await new Promise(resolve => setImmediate(resolve))
  Date.now = now
  const sendsLatest = ['failed', 'saved', 'latestFailed'].includes(mode)
  assert.deepEqual(calls, sendsLatest ? [[['A'], []], [['C'], mode === 'saved' ? ['A'] : []]] : [[['A'], []]], mode)
  if (['saved', 'failed'].includes(mode)) assert.equal(storage.has(key), false)
  else assert.deepEqual(JSON.parse(storage.get(key)).parts, ['C'])
  if (mode === 'conflict') {
    assert.equal(JSON.parse(storage.get(key)).base, null)
    await assert.rejects(draft.flush(), /请先选择/)
  }
  cleanup()
}
for (const [value, shouldSend] of [[['old'], false], [{ parts: ['local'], base: [] }, false],
  [{ parts: ['local'], base: ['server'] }, true]]) {
  storage.set(key, JSON.stringify(value))
  const calls = []
  exports.useAnswerDraft('practice.x.q', ['server'], null, async (parts, base) => {
    calls.push([parts, base])
    return parts
  })
  await scheduled?.()
  assert.deepEqual(calls, shouldSend ? [[['local'], ['server']]] : [])
  assert.equal(storage.has(key), !shouldSend)
  cleanup()
}
console.log('Answer draft timing and recovery checks passed')
