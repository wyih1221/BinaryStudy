import type { QueryClient } from '@tanstack/react-query'
import { focusApi } from '../../api/focus'
import { fortuneApi } from '../../api/fortune'
import { mindMapApi } from '../../api/mindmap'
import { useAuth } from '../../stores/auth'
import type { Transcript } from './assistantApi'
import { automaticMindMapNodeIds, loadMindMapTarget, removeMindMapNodes } from './MindMapPlanDialog'
import { executePlan, targets, type Target } from './notePlan'

export function automaticNoteAction(plan: Transcript['notePlan']) {
  return Boolean(plan && !plan.photo && ['create', 'delete', 'purge'].includes(plan.action))
}

export function summarizeAutomaticResults(results: PromiseSettledResult<unknown>[]) {
  const failures = results.filter(result => result.status === 'rejected')
  const reasons = [...new Set(failures.map(({ reason }) => reason instanceof Error ? reason.message : '操作失败'))]
  const summary = `自动执行结果：成功 ${results.length - failures.length} 项，失败 ${failures.length} 项。`
  return reasons.length ? `${summary}${reasons.join('；')}` : summary
}

export async function runAutomaticActions(turn: Transcript, owner: number, client: QueryClient, signal: AbortSignal) {
  const requireOwner = () => {
    if (signal.aborted || useAuth.getState().user?.id !== owner) throw new Error('会话已中止或登录状态已变化')
  }
  const jobs: Promise<PromiseSettledResult<unknown>[]>[] = []
  const note = turn.notePlan
  if (note && automaticNoteAction(note)) {
    jobs.push((async () => {
      requireOwner()
      let items = await targets(note)
      if (note.action !== 'create' && !note.attached && !note.ids.length) {
        const query = note.query.trim().toLowerCase()
        items = query ? items.filter(item => item.title.trim().toLowerCase() === query) : []
        if (items.length !== 1) throw new Error('请指定唯一的笔记标题或笔记 ID')
      }
      if (!items.length) throw new Error('未找到可操作的笔记')
      if (note.action !== 'create' && note.ids.some(id => !items.some(item => item.id === id))) {
        throw new Error('部分指定笔记不可操作，本批次未执行')
      }
      return runNotes(items, note, requireOwner)
    })().finally(() => { void client.invalidateQueries({ queryKey: ['diary', owner] }) }))
  }

  const map = turn.mindMapPlan
  if (map?.action === 'delete_map' || map?.action === 'delete_nodes') {
    jobs.push(Promise.allSettled([(async () => {
      requireOwner()
      const detail = await loadMindMapTarget(map)
      requireOwner()
      if (detail.isOfficial) throw new Error('官方导图不可删除')
      if (!map.id && detail.title.trim().toLowerCase() !== map.title?.trim().toLowerCase()) {
        throw new Error('请指定完整的导图标题或导图 ID')
      }
      if (map.action === 'delete_map') await mindMapApi.remove(detail.id)
      else await removeMindMapNodes(detail, automaticMindMapNodeIds(detail, map))
      void client.invalidateQueries({ queryKey: ['mind-maps', owner] })
      void client.invalidateQueries({ queryKey: ['mind-map', owner, detail.id] })
    })()]))
  }

  const utility = turn.utilityPlan
  if (utility?.action === 'delete_fortune' || utility?.action === 'delete_focus') {
    jobs.push(Promise.allSettled([(async () => {
      requireOwner()
      const fortune = utility.action === 'delete_fortune'
      let id = utility.id
      if (!id) {
        const keyword = utility.keyword?.trim()
        if (!keyword) throw new Error('请指定要删除的记录')
        const page = fortune
          ? await fortuneApi.list({ level: '', keyword }, 1, 2)
          : await focusApi.list({ range: 'all', keyword }, 1, 2)
        if (page.total !== 1 || page.items.length !== 1) throw new Error('请指定唯一的记录 ID')
        id = page.items[0].id
      }
      requireOwner()
      if (fortune) await fortuneApi.remove(id)
      else await focusApi.remove(id)
      void client.invalidateQueries({ queryKey: [fortune ? 'fortune' : 'focus', owner] })
    })()]))
  }

  const settled = await Promise.allSettled(jobs)
  return settled.length ? summarizeAutomaticResults(settled.flatMap(result =>
    result.status === 'fulfilled' ? result.value : [result],
  )) : undefined
}

async function runNotes(items: Target[], plan: NonNullable<Transcript['notePlan']>, requireOwner: () => void) {
  const results: PromiseSettledResult<unknown>[] = []
  for (const item of items) {
    try {
      requireOwner()
      results.push({ status: 'fulfilled', value: await executePlan(item, plan, [], 0) })
    } catch (reason) {
      results.push({ status: 'rejected', reason })
    }
  }
  return results
}
