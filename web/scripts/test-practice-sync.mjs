import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const bundle = await build({
  stdin: {
    contents: `
      export { useAuth } from './src/stores/auth'
      export { getRequestToken, getToken, renewSession, setToken } from './src/lib/token'
      export { loadPractice, loadPracticeSnapshot, summarize, usePracticeStore } from './src/stores/practice'
    `,
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  define: {
    'import.meta.env.DEV': 'true',
    'import.meta.env.VITE_USE_MOCK': '"false"',
    'import.meta.env.VITE_API_BASE': '""',
  },
})
const { useAuth, usePracticeStore, loadPractice, loadPracticeSnapshot, summarize, getRequestToken, getToken, renewSession, setToken } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'))

const questions = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const answers = { a: { ok: true }, b: { ok: false }, c: { ok: null } }
assert.deepEqual(summarize(questions, answers), { total: 3, done: 3, ok: 1, rate: 50 })
assert.equal(summarize(questions, { c: answers.c }).rate, null)

// Defer only the catalog: the initial snapshot may be older than the next mutation.
const reply = (data) => Response.json({ code: 0, data })
const snapshot = { answers, favorites: [], wrong: [], round: null }
let releaseCatalog
const catalog = new Promise((resolve) => { releaseCatalog = resolve })
const calls = []
globalThis.fetch = async (path, { method }) => {
  if (path.startsWith('/api/questions?')) return catalog
  calls.push([method, path])
  if (path === '/api/me/practice') return reply(snapshot)
  if (path === '/api/favorites/a') return reply({ practice: { ...snapshot, favorites: ['a'] } })
  throw new Error('Unexpected request: ' + path)
}
useAuth.setState({ token: 'first' })
const loading = loadPractice('first')
assert.equal(loadPractice('first'), loading)
assert.equal(await usePracticeStore.getState().toggleFavorite('a'), true)
releaseCatalog(reply({ items: questions, hasMore: false }))
await loading
assert.deepEqual(calls, [['GET', '/api/me/practice'], ['POST', '/api/favorites/a']])
assert.deepEqual(usePracticeStore.getState().favorites, ['a'])
assert.deepEqual(usePracticeStore.getState().questions, questions)

// A response that finishes after changing accounts must never restore the old account.
let started, finish
const requested = new Promise((resolve) => { started = resolve })
globalThis.fetch = () => new Promise((resolve) => { finish = resolve; started() })
const stale = loadPracticeSnapshot()
await requested
useAuth.setState({ token: 'second' })
finish(reply(snapshot))
await assert.rejects(stale, /登录状态已变化/)
assert.deepEqual(usePracticeStore.getState().answers, {})
globalThis.fetch = async () => reply({ ...snapshot, answers: { a: answers.a } })
await loadPracticeSnapshot()
assert.deepEqual(usePracticeStore.getState().answers, { a: answers.a })
const storage = new Map()
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
}
const renewal = value => new Response(null, { headers: { 'X-BinaryStudy-Session': value } })
setToken('second')
renewSession('second', renewal('renewed'))
renewSession('second', renewal('stale'))
assert.equal(getRequestToken(), 'renewed')
renewSession('renewed', renewal('later'))
assert.equal(getToken(), useAuth.getState().token)
assert.equal(getRequestToken(), 'later')
assert.deepEqual(usePracticeStore.getState().answers, { a: answers.a })
useAuth.getState().logout()
renewSession('later', renewal('late-response'))
assert.equal(getRequestToken(), null)
setToken('another-user')
renewSession('later', renewal('late-response'))
assert.equal(getToken(), 'another-user')
console.log('Practice state ordering, account isolation and ungraded statistics passed')
