import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/http'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'
import {
  download,
  exportCalendar,
  scheduleApi,
  scheduleSchema,
  type Course,
  type Schedule,
  type ScheduleDocument,
  type Table,
} from '../schedule/schedule'
import { exportSchedule } from '../schedule/scheduleExport'
import { readScheduleImport } from '../schedule/scheduleImport'
import styles from './AssistantPage.module.css'

export interface SchedulePlan {
  action: 'delete_course' | 'delete_table' | 'edit_periods' | 'export' | 'import'
  table_id?: string
  table_name?: string
  course_ids?: string[]
  query?: string
  periods?: Array<{ start: string; end: string }>
  format?: 'ics' | 'xlsx' | 'md' | 'json'
}

const ACTION_TITLES: Record<SchedulePlan['action'], string> = {
  delete_course: '课程表 · 删除课程',
  delete_table: '课程表 · 删除课表',
  edit_periods: '课程表 · 修改节次时间',
  export: '课程表 · 导出课表',
  import: '课程表 · 导入课表',
}

const FORMAT_LABELS: Record<NonNullable<SchedulePlan['format']>, string> = {
  ics: 'ICS 日历文件（.ics）',
  xlsx: 'Excel 表格（.xlsx）',
  md: 'Markdown 表格（.md）',
  json: 'JSON 备份（.json）',
}

export function resolveTable(doc: ScheduleDocument, plan: SchedulePlan): Table | undefined {
  if (plan.table_id) return doc.tables.find((t) => t.id === plan.table_id)
  if (plan.table_name?.trim()) {
    const target = plan.table_name.trim().toLowerCase()
    const matches = doc.tables.filter((t) => t.name.trim().toLowerCase() === target)
    return matches.length === 1 ? matches[0] : undefined
  }
  return doc.tables.find((t) => t.id === doc.active) ?? doc.tables[0]
}

export function filterCourses(table: Table, plan: SchedulePlan): Course[] {
  if (plan.course_ids?.length) {
    const idSet = new Set(plan.course_ids)
    return table.courses.filter((c) => idSet.has(c.id))
  }
  const q = plan.query?.trim().toLowerCase()
  if (!q) return table.courses
  return table.courses.filter(
    (c) => c.name.toLowerCase().includes(q) || c.teacher.toLowerCase().includes(q),
  )
}

export async function exportScheduleFile(schedule: Schedule, table: Table, format?: SchedulePlan['format']) {
  const fmt = format ?? 'ics'
  if (fmt === 'ics') exportCalendar(table)
  else if (fmt === 'json') {
    download(`${table.name || '课程表'}.json`, JSON.stringify(schedule.document, null, 2), 'application/json;charset=utf-8')
  } else {
    await exportSchedule(table, fmt)
  }
}

export function SchedulePlanDialog({
  plan,
  owner,
  autoExecute,
  report,
  close,
}: {
  plan: SchedulePlan
  owner: number
  autoExecute: boolean
  report?: (status: 'success' | 'failed' | 'download') => void
  close: () => void
}) {
  const client = useQueryClient()
  const [schedule, setSchedule] = useState<Schedule>()
  const [selectedCourses, setSelectedCourses] = useState<string[]>([])
  const [importedDoc, setImportedDoc] = useState<ScheduleDocument | null>(null)
  const [importError, setImportError] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const importOnSelection = autoExecute && plan.action === 'import'

  function loadCurrent() {
    setError('')
    setConflict(false)
    setSchedule(undefined)
    scheduleApi.load().then((data) => {
      setSchedule(data)
      const table = resolveTable(data.document, plan)
      if (table && plan.action === 'delete_course') {
        const candidates = filterCourses(table, plan)
        if (plan.course_ids?.length || candidates.length === 1) {
          setSelectedCourses(candidates.map((c) => c.id))
        } else {
          setSelectedCourses([])
        }
      }
    }, (failure) => {
      setError(failure instanceof Error ? failure.message : '读取课表失败')
    })
  }

  useEffect(() => {
    loadCurrent()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan])

  const table = schedule ? resolveTable(schedule.document, plan) : undefined
  const candidates = table && plan.action === 'delete_course' ? filterCourses(table, plan) : []

  async function saveDocument(nextDoc: ScheduleDocument, successText: string) {
    if (!schedule || useAuth.getState().user?.id !== owner) return
    const check = scheduleSchema.safeParse(nextDoc)
    if (!check.success) {
      setError('修改后的课表不符合规范（例如现有课程引用了超出范围的节次）')
      return
    }
    setBusy(true)
    setError('')
    setConflict(false)
    try {
      await scheduleApi.save({ revision: schedule.revision, document: check.data })
      void client.invalidateQueries({ queryKey: ['schedule', owner] })
      toast(successText, 'ok')
      report?.('success')
      close()
    } catch (failure) {
      report?.('failed')
      if (failure instanceof ApiError && failure.code === 40901) {
        setConflict(true)
        setError(failure.message)
      } else {
        setError(failure instanceof Error ? failure.message : '保存课表失败')
      }
    } finally {
      setBusy(false)
    }
  }

  async function importDocument(document: ScheduleDocument) {
    if (!schedule) return
    const existingIds = new Set(schedule.document.tables.map((t) => t.id))
    const addedTables = document.tables.map((t) => (
      existingIds.has(t.id) ? { ...t, id: crypto.randomUUID() } : t
    ))
    await saveDocument({
      active: addedTables[0]?.id ?? schedule.document.active,
      primary: schedule.document.primary || addedTables[0]?.id,
      tables: [...schedule.document.tables, ...addedTables],
    }, '已导入课表')
  }

  async function confirm() {
    if (!schedule || busy) return
    if (plan.action === 'export') {
      if (!table) {
        setError('当前没有可导出的课表')
        return
      }
      setBusy(true)
      try {
        await exportScheduleFile(schedule, table, plan.format)
        toast('已开始下载课表文件', 'ok')
        report?.('download')
        close()
      } catch (failure) {
        report?.('failed')
        setError(failure instanceof Error ? failure.message : '导出失败')
      } finally {
        setBusy(false)
      }
      return
    }

    if (plan.action === 'import') {
      if (importedDoc) await importDocument(importedDoc)
      return
    }

    if (!table) {
      setError('未找到目标课表')
      return
    }

    if (plan.action === 'delete_course') {
      const removeSet = new Set(selectedCourses)
      const nextTables = schedule.document.tables.map((t) => (
        t.id === table.id ? { ...t, courses: t.courses.filter((c) => !removeSet.has(c.id)) } : t
      ))
      await saveDocument({ ...schedule.document, tables: nextTables }, '已删除选中的课程')
      return
    }

    if (plan.action === 'delete_table') {
      const nextTables = schedule.document.tables.filter((t) => t.id !== table.id)
      const nextActive = schedule.document.active === table.id ? (nextTables[0]?.id ?? '') : schedule.document.active
      const nextPrimary = schedule.document.primary === table.id ? nextTables[0]?.id : schedule.document.primary
      await saveDocument({ active: nextActive, primary: nextPrimary, tables: nextTables }, '已删除课表')
      return
    }

    if (plan.action === 'edit_periods' && plan.periods) {
      const nextTables = schedule.document.tables.map((t) => (
        t.id === table.id ? { ...t, periods: plan.periods! } : t
      ))
      await saveDocument({ ...schedule.document, tables: nextTables }, '已更新节次时间表')
    }
  }

  const canConfirm = Boolean(schedule)
    && !busy
    && (
      (plan.action === 'delete_course' && selectedCourses.length > 0)
      || (plan.action === 'delete_table' && Boolean(table))
      || (plan.action === 'edit_periods' && Boolean(table && plan.periods?.length))
      || (plan.action === 'export' && Boolean(table))
      || (plan.action === 'import' && Boolean(importedDoc))
    )

  const destructive = plan.action === 'delete_course' || plan.action === 'delete_table'

  return (
    <Modal
      open
      wide
      disablePointerDismissal
      title={ACTION_TITLES[plan.action]}
      onClose={() => { if (!busy) close() }}
      footer={(
        <>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={close}>关闭</button>
          {conflict && (
            <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={loadCurrent}>刷新课表</button>
          )}
          {!importOnSelection && <button type="button" className="bh-btn bh-btn-grape" disabled={!canConfirm} onClick={() => void confirm()}>
            {busy ? '处理中…' : plan.action === 'export' ? '开始导出' : plan.action === 'import' ? '确认导入' : '确认执行'}
          </button>}
        </>
      )}
    >
      {destructive && <p role="alert" style={{ color: 'var(--err)' }}>删除后无法恢复，请核对目标内容。</p>}
      {error && <p role="alert" style={{ color: 'var(--err)' }}>{error}</p>}
      {!schedule && !error && <p role="status">正在读取课表…</p>}

      {schedule && plan.action === 'delete_course' && (
        !table ? <p>当前还没有课表。</p> : !candidates.length ? <p>没有匹配的课程。</p> : (
          <>
            <p className="bh-hint">所属课表：{table.name}</p>
            {candidates.map((course) => (
              <label key={course.id} className={`${styles.editCard} flex items-center gap-2 text-[13px]`} style={{ marginTop: 10 }}>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={selectedCourses.includes(course.id)}
                  onChange={(e) => setSelectedCourses(
                    e.target.checked
                      ? [...selectedCourses, course.id]
                      : selectedCourses.filter((id) => id !== course.id),
                  )}
                />
                <span className="min-w-0 flex-1 break-words font-bold">{course.name}</span>
                <span className="shrink-0 bh-hint">{course.teacher || '未填教师'} · {course.meetings.length} 个时段</span>
              </label>
            ))}
          </>
        )
      )}

      {schedule && plan.action === 'delete_table' && (
        !table ? <p>未找到要删除的课表。</p> : (
          <p className="bh-modal-text">
            将删除课表「{table.name}」（共 {table.courses.length} 门课程）。
          </p>
        )
      )}

      {schedule && plan.action === 'edit_periods' && table && plan.periods && (
        <>
          <p className="bh-hint">所属课表：{table.name}（共 {plan.periods.length} 节）</p>
          <div className={styles.editCard} style={{ marginTop: 10 }}>
            {plan.periods.map((p, i) => (
              <p key={i} className="my-2 text-[13px]">
                第 {i + 1} 节：{table.periods[i] ? `${table.periods[i].start}-${table.periods[i].end} → ` : '新增 '}
                <strong>{p.start}-{p.end}</strong>
              </p>
            ))}
          </div>
        </>
      )}

      {schedule && plan.action === 'export' && (
        !table ? <p>当前没有可导出的课表。</p> : (
          <p className="bh-modal-text">
            将导出课表「{table.name}」为 {FORMAT_LABELS[plan.format ?? 'ics']}。
          </p>
        )
      )}

      {schedule && plan.action === 'import' && (
        <>
          <label className="bh-field">
            选择课表文件（.xlsx / .md / .json）
            <input
              className="bh-input"
              type="file"
              accept=".xlsx,.md,.json"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0]
                setImportedDoc(null)
                setImportError('')
                if (!file) return
                if (importOnSelection) setBusy(true)
                void readScheduleImport(file, table).then(async (document) => {
                  if (importOnSelection) await importDocument(document)
                  else setImportedDoc(document)
                }, (failure) => {
                  setImportError(failure instanceof Error ? failure.message : '导入文件解析失败')
                }).finally(() => {
                  if (importOnSelection) setBusy(false)
                })
              }}
            />
          </label>
          {importError && <p role="alert" style={{ color: 'var(--err)' }}>{importError}</p>}
          {importedDoc && (
            <p className="bh-hint">
              已解析 {importedDoc.tables.length} 张课表（共 {importedDoc.tables.reduce((n, t) => n + t.courses.length, 0)} 门课程），确认后将添加到当前账号。
            </p>
          )}
        </>
      )}

      {table && (
        <p className="bh-hint" style={{ marginTop: 12 }}>
          <Link className="underline" to={`/schedule/${encodeURIComponent(table.id)}`} onClick={close}>前往课程表页面</Link>
        </p>
      )}
    </Modal>
  )
}
