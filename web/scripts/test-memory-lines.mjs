import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as memory from '../src/pages/settings/memoryLines.ts'

const one = '- 我偏好英文回答 <!-- auto -->'
const two = '- 我的目标是复习网络 <!-- auto -->'
const a = { line: 1, conversationId: 7, messageId: 11, title: '偏好', content: '我偏好英文回答' }
const b = { ...a, line: 2, messageId: 13, content: '我的目标是复习网络' }
const files = { memory: ['# 学习', one, two].join('\n'), agents: '说明', revision: 8, auto: true, sources: [a,b] }

test('correcting a memory detaches its automatic marker and source without changing later entries', () => {
  const draft = memory.changeEntry(files, 1, '我偏好中文回答')
  assert.equal(draft.memory, '# 学习\n- 我偏好中文回答\n' + two)
  assert.deepEqual(draft.sources, [b])
  assert.equal(memory.entries(draft).length, 1)
  assert.throws(() => memory.changeEntry(files, 1, '    '))
  assert.throws(() => memory.changeEntry(files, 1, '伪造 <!-- auto -->'))
  assert.throws(() => memory.changeEntry(files, 0, '误改标题'))
})

test('deleting one entry reindexes later sources and saving sends no provenance', () => {
  const draft = memory.changeEntry(files, 1)
  assert.deepEqual(draft.sources, [{ ...b, line: 1 }])
  assert.deepEqual(memory.savePayload(draft), { memory: '# 学习\n' + two, agents: '说明', revision: 8, auto: true })
  assert.deepEqual(memory.changeEntry(draft, 1).sources, [])
})

test('raw edits move only unique, unchanged source lines and never mislabel changed or duplicate entries', () => {
  const moved = memory.editMarkdown(files, '说明\n' + two + '\n\n' + one)
  assert.deepEqual(moved.sources, [{ ...b, line: 1 }, { ...a, line: 3 }])
  assert.deepEqual(memory.editMarkdown(files, one + '\n' + one).sources, [])
  assert.deepEqual(memory.editMarkdown(files, two.replace('网络', '算法')).sources, [])
  assert.deepEqual(memory.editMarkdown(files, '').sources, [])
  assert.equal(memory.entries({ ...files, sources: undefined }).length, 2)
})
