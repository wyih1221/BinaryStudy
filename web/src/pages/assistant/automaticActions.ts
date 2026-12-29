import type { QueryClient } from '@tanstack/react-query'
import { focusApi } from '../../api/focus'
import { fortuneApi } from '../../api/fortune'
import { mindMapApi } from '../../api/mindmap'
import { useAuth } from '../../stores/auth'
import { scheduleApi, scheduleSchema } from '../schedule/schedule'
import type { ClientStatus, Transcript } from './assistantApi'
import { automaticMindMapNodeIds, exportMindMapFile, loadMindMapTarget, removeMindMapNodes } from './MindMapPlanDialog'
import { exportScheduleFile, filterCourses, resolveTable } from './SchedulePlanDialog'
import { executePlan, targets, type NotePlan } from './notePlan'

export function automaticScheduleAction(plan: Transcript['schedulePlan']) {
  return Boolean(plan && plan.action !== 'import')
}

export function automaticMindMapAction(plan: Transcript['mindMapPlan']) {
  return Boolean(plan)
}

export function automaticUtilityAction(plan: Transcript['utilityPlan']) {
  return Boolean(plan && (plan.action === 'end_timer' || plan.action === 'delete_fortune' || plan.action === 'delete_focus'))
}

export function automaticNoteAction(plan: Transcript['notePlan']) {
  return Boolean(plan && plan.action !== 'list' && plan.photo !== 'add' && plan.photo !== 'replace')
}

export function summarizeAutomaticResults(results: PromiseSettledResult<unknown>[]) {
  const failures = results.filter(result => result.status === 'rejected')
  const reasons = [...new Set(failures.map(({ reason }) => reason instanceof Error ? reason.message : '操作失败'))]
  const summary = `自动执行结果：成功 ${results.length - failures.length} 项，失败 ${failures.length} 项。`
  return reasons.length ? `${summary}${reasons.join('；')}` : summary
}

export async function runAutomaticNotePlan(plan: NotePlan, owner: number, client: QueryClient, signal?: AbortSignal, report?: (status: ClientStatus) => void) {
  try {
    const requireOwner = () => {
      if (signal?.aborted || useAuth.getState().user?.id !== owner) throw new Error('会话已中止或登录状态已变化')
    }
    requireOwner()
    const rows = await targets(plan)
    if (!rows.length) return '没有匹配的笔记或草稿。'
    const results: PromiseSettledResult<unknown>[] = []
    for (const row of rows) {
      try {
        requireOwner()
        const href = await executePlan(row, plan, [], (plan.photo_index ?? 1) - 1, owner)
        results.push({ status: 'fulfilled', value: href })
      } catch (reason) {
        results.push({ status: 'rejected', reason })
      }
    }
    report?.(results.every(r => r.status === 'fulfilled') ? 'success' : results.every(r => r.status === 'rejected') ? 'failed' : 'partial')
    return summarizeAutomaticResults(results)
  } catch (reason) {
    return summarizeAutomaticResults([{ status: 'rejected', reason }])
  } finally {
    void client.invalidateQueries({ queryKey: ['diary', owner] })
  }
}

export async function runAutomaticActions(
  turn: Transcript,
  owner: number,
  client: QueryClient,
  signal: AbortSignal,
  actions?: { endTimer?: () => Promise<void> },
  report?: (status: ClientStatus) => void,
) {
  const requireOwner = () => {
    if (signal.aborted || useAuth.getState().user?.id !== owner) throw new Error('会话已中止或登录状态已变化')
  }
  const jobs: Promise<PromiseSettledResult<unknown>[]>[] = []
  const schedulePlan = turn.schedulePlan
  if (schedulePlan && automaticScheduleAction(schedulePlan)) {
    jobs.push(Promise.allSettled([(async () => {
      requireOwner()
      const schedule = await scheduleApi.load()
      requireOwner()
      const table = resolveTable(schedule.document, schedulePlan)
      if (!table) throw new Error('未找到目标课表')
      if (schedulePlan.action === 'export') {
        await exportScheduleFile(schedule, table, schedulePlan.format)
        return
      }
      let nextDoc = schedule.document
      if (schedulePlan.action === 'delete_course') {
        const candidates = filterCourses(table, schedulePlan)
        if (!schedulePlan.course_ids?.length && candidates.length !== 1) {
          throw new Error('请指定唯一要删除的课程')
        }
        const removeSet = new Set(candidates.map(c => c.id))
        const nextTables = schedule.document.tables.map(t => (
          t.id === table.id ? { ...t, courses: t.courses.filter(c => !removeSet.has(c.id)) } : t
        ))
        nextDoc = { ...schedule.document, tables: nextTables }
      } else if (schedulePlan.action === 'delete_table') {
        const nextTables = schedule.document.tables.filter(t => t.id !== table.id)
        const nextActive = schedule.document.active === table.id ? (nextTables[0]?.id ?? '') : schedule.document.active
        const nextPrimary = schedule.document.primary === table.id ? nextTables[0]?.id : schedule.document.primary
        nextDoc = { active: nextActive, primary: nextPrimary, tables: nextTables }
      } else if (schedulePlan.action === 'edit_periods') {
        if (!schedulePlan.periods?.length) throw new Error('缺少节次时间')
        const nextTables = schedule.document.tables.map(t => (
          t.id === table.id ? { ...t, periods: schedulePlan.periods! } : t
        ))
        nextDoc = { ...schedule.document, tables: nextTables }
      }
      const check = scheduleSchema.safeParse(nextDoc)
      if (!check.success) throw new Error('修改后的课表不符合规范（例如现有课程引用了超出范围的节次）')
      requireOwner()
      await scheduleApi.save({ revision: schedule.revision, document: check.data })
      void client.invalidateQueries({ queryKey: ['schedule', owner] })
    })()]))
  }

  const map = turn.mindMapPlan
  if (map && automaticMindMapAction(map)) {
    jobs.push(Promise.allSettled([(async () => {
      requireOwner()
      const detail = await loadMindMapTarget(map)
      requireOwner()
      if (map.action === 'export') {
        exportMindMapFile(detail, map.format)
        return
      }
      if (detail.isOfficial) throw new Error('官方导图不可删除')
      if (!map.id && detail.title.trim().toLowerCase() !== map.title?.trim().toLowerCase()) {
        throw new Error('请指定完整的导图标题或导图 ID')
      }
      if (map.action === 'delete_map') await mindMapApi.remove(detail.id, detail.updatedAt)
      else await removeMindMapNodes(detail, automaticMindMapNodeIds(detail, map))
      void client.invalidateQueries({ queryKey: ['mind-maps', owner] })
      void client.invalidateQueries({ queryKey: ['mind-map', owner, detail.id] })
    })()]))
  }

  const utility = turn.utilityPlan
  if (utility && automaticUtilityAction(utility)) {
    jobs.push(Promise.allSettled([(async () => {
      requireOwner()
      if (utility.action === 'end_timer') {
        await actions?.endTimer?.()
        return
      }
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
  const failed = settled.some(job => job.status === 'rejected' || job.value.some(result => result.status === 'rejected'))
  report?.(failed ? 'failed' : map?.action === 'export' || schedulePlan?.action === 'export' ? 'download' : 'success')
  return settled.length ? summarizeAutomaticResults(settled.flatMap(result =>
    result.status === 'fulfilled' ? result.value : [result],
  )) : undefined
}
