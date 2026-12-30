import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as files from '../src/pages/assistant/fileAttachment.ts'

const id = '0123456789abcdef0123456789abcdef'
const ready = { kind: 'file', id, title: '测试.txt', status: 'ready', chars: 100000 }

test('a 10,001-code-point paste becomes a complete file and 10,000 stays inline', async () => {
  const text = '🌿'.repeat(10000)
  assert.equal(files.pastedFile(text), undefined)
  assert.equal(await files.pastedFile(text + '末').text(), text + '末')
})

test('restoring text preserves the original instruction and rejects totals above 50,000', () => {
  assert.equal(files.messageOverflow('🌿'.repeat(50000)), 0)
  assert.equal(files.messageOverflow('🌿'.repeat(50001)), 1)
  assert.equal(files.restoreText('问', '🌿'.repeat(49998)), '问\n' + '🌿'.repeat(49998))
  assert.throws(() => files.restoreText('问', '🌿'.repeat(49999)), /超出 1 /)
  assert.equal(files.restoreText('', '原文[内容已截断]'), '原文[内容已截断]')
})

test('only ready files with canonical IDs can be resent, without inline source or metadata', () => {
  const refs = [{ ...ready, content: '资料' }, { kind: 'note', id: '3', title: '笔记', content: '内容' }]
  assert.deepEqual(files.referenceIds(refs), [{ kind: 'file', id }, { kind: 'note', id: '3' }])
  for (const invalid of [id.slice(1), id.toUpperCase(), id + '0']) {
    assert.throws(() => files.referenceIds([{ ...ready, id: invalid }]))
  }
  assert.throws(() => files.referenceIds([{ ...ready, status: undefined }]))
  assert.equal(files.referenceIds(Array(10).fill(ready)).length, 10)
  assert.throws(() => files.referenceIds(Array(11).fill(ready)), /10/)
})

test('limits are inclusive and report the actual size when exceeded', () => {
  files.checkFile({ name: 'a.txt', size: 5242880 })
  assert.throws(() => files.checkFile({ name: 'a.txt', size: 5242881 }), /5242881.*5 MiB/)
  files.checkFile({ name: 'a.txt', size: 400000 }, '🌿'.repeat(100000))
  assert.throws(() => files.checkFile({ name: 'a.txt', size: 400004 }, '🌿'.repeat(100001)), /100001.*100000/)
})

test('authenticated upload and preview preserve 100,000 characters, chat sends only IDs', async t => {
  const { build } = await import('esbuild')
  const { fileURLToPath } = await import('node:url')
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../src/pages/assistant/assistantApi.ts', import.meta.url))],
    bundle: true, write: false, format: 'esm',
    define: { 'import.meta.env': JSON.stringify({ VITE_USE_MOCK: 'false' }) },
  })
  const api = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
  const text = '首' + '🌿'.repeat(49998) + '中' + '文'.repeat(49993) + '[内容已截断]'
  const signal = new AbortController().signal
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'session' } })
  const requests = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    requests.push({ path, ...options })
    if (path.endsWith('/messages/stream')) {
      return new Response('event: done\ndata: {}\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    }
    return Response.json({ code: 0, data: options.method === 'POST' ? ready : { ...ready, content: text } })
  })
  const file = new File([text], ready.title)
  const ref = await api.uploadAttachment(file, signal)
  assert.equal(await api.readAttachment(ref.id, signal), text)
  await api.streamConversationMessage('1', { message: '定位', references: [{ ...ref, content: text }] }, { onDone() {} }, signal)
  assert.equal(requests[0].path, '/api/assistant/attachments?name=' + encodeURIComponent(ready.title))
  assert.equal(requests[0].body, file)
  assert.equal(requests[1].path, '/api/assistant/attachments/' + id)
  assert.deepEqual(JSON.parse(requests[2].body).references, [{ kind: 'file', id }])
  for (const req of requests) assert.equal(req.headers.Authorization, 'Bearer session')
})
