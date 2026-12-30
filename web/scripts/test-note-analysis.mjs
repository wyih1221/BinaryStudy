import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const result = await build({
  entryPoints: [fileURLToPath(new URL('../src/pages/assistant/analysis.ts', import.meta.url))],
  bundle: true, write: false, format: 'esm',
  define: { 'import.meta.env': JSON.stringify({ VITE_USE_MOCK: 'false' }) },
})
const analysis = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'))

test('exhaustive reading opens confirmation but search, edits and negations stay in chat', () => {
  for (const goal of ['读完我的全部笔记', '请逐篇分析笔记', '把每一篇笔记的疑问按学科整理', '笔记全部读一遍', '读完我的500篇笔记', '重新阅读全文，不使用历史分析，覆盖所有笔记', '把我的笔记都看一遍', '请把所有笔记过一遍']) {
    assert.equal(analysis.isAnalysisGoal(goal), true, goal)
  }
  for (const goal of ['删除所有笔记', '我有多少篇笔记', '列出全部笔记', '无需读完我的全部笔记，只找 TCP', '整理这篇笔记', '请分析所有草稿', '在我的笔记里找一个例子', '请分析这篇笔记中的全部问题', '帮我读一篇笔记，列出所有细节']) {
    assert.equal(analysis.isAnalysisGoal(goal), false, goal)
  }
})

test('explicit rereads disable cache reuse', () => {
  for (const goal of ['重新阅读全文', '不使用历史分析', '重新逐篇分析', '不用缓存', '从头通读', '跳过缓存']) {
    assert.equal(analysis.forceAnalysis(goal), true, goal)
  }
  assert.equal(analysis.forceAnalysis('逐篇分析，允许使用缓存'), false)
})

test('only completed and cached notes count, and empty lists have no percentage', () => {
  assert.deepEqual(analysis.coverage({ total: 500, processed: 100, cached: 280, failed: 2 }), { complete: 380, left: 120, percent: 76 })
  assert.equal(analysis.coverage({ total: 0, processed: 0, cached: 0 }).percent, null)
  assert.notEqual(analysis.coverage({ total: 5000, processed: 4999, cached: 0 }).percent, 100)
})

test('per-million model rates are applied separately to input and output', () => {
  assert.equal(analysis.estimateCost({ estimatedInput: 1220000, estimatedOutput: 175000 }, 2, 8), 3.84)
})

test('preview reads scope only and never starts a task, then creates and controls the confirmed task', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    calls.push([path, init.method, init.body && JSON.parse(init.body)])
    return Response.json({code: 0, data: {id: 7}})
  })
  const scope = { goal: '逐篇分析笔记', model: 'custom:1', force: true, from: '2026-12-01' }
  const config = { ...scope, conversationId: 19, tokenBudget: 400, costBudget: 20, inputPrice: 2, outputPrice: 8 }
  const path = '/api/assistant/analyses'
  await analysis.previewAnalysis(scope)
  assert.deepEqual(calls, [[path + '/preview', 'POST', scope]])
  await analysis.createAnalysis(config)
  await analysis.getAnalysis(7)
  await analysis.getReport(7)
  for (const action of ['pause','resume','cancel','retry']) await analysis.controlAnalysis(7, action, {tokenBudget: 1000, costBudget: 25})
  assert.deepEqual(calls.slice(1), [
    [path, 'POST', config], [path + '/7', 'GET', undefined], [path + '/7/report', 'GET', undefined],
    ...['pause','resume','cancel','retry'].map(action => [path + '/7/' + action, 'POST', {tokenBudget: 1000, costBudget: 25}]),
  ])
})

test('related snippets use search even across all notes while explicit exhaustive review uses the checklist', () => {
  for (const goal of ['在所有笔记中找出与 TCP 拥塞控制相关的内容', '查找全部笔记里题号 408-13 的原文', '从所有笔记中提取和 O(n log n) 相关的片段', '找出全部笔记中记载 RTT 的例子并总结']) {
    assert.equal(analysis.isAnalysisGoal(goal), false, goal)
  }
  for (const goal of ['逐篇读完笔记，找出和 TCP 相关的内容', '逐篇搜索我的笔记，不遗漏任何一篇', '读完我的所有笔记再找出与 TCP 相关的内容', '无遗漏地核对所有笔记里的公式']) {
    assert.equal(analysis.isAnalysisGoal(goal), true, goal)
  }
})
