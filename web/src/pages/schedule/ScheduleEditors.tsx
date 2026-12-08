import { useState, type FormEvent } from 'react'
import { Modal } from '../../components/Modal'
import { conflicts, courseColors, weekdays, weeksOf, type Course, type Meeting, type Table } from './schedule'
import styles from './SchedulePage.module.css'

export function CourseEditor({ table, initial, onClose, onSave, onDelete }: {
  table: Table; initial: Course; onClose: () => void; onSave: (value: Course) => Promise<void>; onDelete?: () => Promise<void>
}) {
  const [course, setCourse] = useState(initial)
  const [warning, setWarning] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  function changeMeeting(index: number, changes: Partial<Meeting>) {
    setCourse(current => ({ ...current, meetings: current.meetings.map((m,i) => i === index ? { ...m, ...changes } : m) }))
    setWarning('')
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!course.name.trim() || course.meetings.some(m => m.start > m.end || !m.weeks.length)) {
      setWarning('请填写课程名称，并检查每个时段的起止节次和上课周次。')
      return
    }
    const overlaps = conflicts(table, course)
    const hint = overlaps.length ? '上课时间重叠：' + overlaps.join('、') + '。再次点击保存可保留冲突。' : ''
    if (hint && warning !== hint) { setWarning(hint); return }
    setBusy(true)
    try { await onSave(course) } finally { setBusy(false) }
  }
  return <Modal open wide title={onDelete ? '编辑课程' : '添加课程'} onClose={() => { if (!busy) onClose() }}
    footer={<>
      {onDelete && <button className="bh-btn bh-btn-ghost" disabled={busy} onClick={async () => {
        if (!deleting) { setDeleting(true); return }
        setBusy(true)
        try { await onDelete() } finally { setBusy(false) }
      }}>{deleting ? '确认删除整门课' : '删除课程'}</button>}
      <button className="bh-btn bh-btn-ghost" onClick={onClose} disabled={busy}>取消</button>
      <button className="bh-btn bh-btn-grape" type="submit" form="course-editor" disabled={busy}>保存课程</button>
    </>}>
    <form id="course-editor" className={styles.form} onSubmit={submit}>
      <div className={styles.fields}>
        <label>课程名称<input required maxLength={100} value={course.name} onChange={e => setCourse({ ...course, name: e.target.value })} /></label>
        <label>教师<input maxLength={100} value={course.teacher} onChange={e => setCourse({ ...course, teacher: e.target.value })} /></label>
        <div className={styles.colorField}>
          <span className={styles.colorLabel}>课程颜色</span>
          <div className={styles.swatches}>
            {courseColors.map(color => (
              <button key={color} type="button" className={styles.swatch} style={{ backgroundColor: color }}
                aria-label={`使用颜色 ${color}`} aria-pressed={course.color.toLowerCase() === color}
                onClick={() => setCourse({ ...course, color })} />
            ))}
          </div>
          <label className={styles.customColor}>自定义
            <input type="color" value={course.color} onChange={e => setCourse({ ...course, color: e.target.value })} />
          </label>
        </div>
      </div>
      {course.meetings.map((m,i) => <fieldset key={i} className={styles.meeting}>
        <legend>上课安排 {i + 1}</legend>
        <div className={styles.fields}>
          <label>星期<select value={m.day} onChange={e => changeMeeting(i,{ day: +e.target.value })}>{weekdays.map((d,n) => <option value={n+1} key={d}>{d}</option>)}</select></label>
          <label>开始节次<select value={m.start} onChange={e => changeMeeting(i,{ start: +e.target.value })}>{weeksOf(table.periods.length).map(n => <option key={n}>{n}</option>)}</select></label>
          <label>结束节次<select value={m.end} onChange={e => changeMeeting(i,{ end: +e.target.value })}>{weeksOf(table.periods.length).map(n => <option key={n}>{n}</option>)}</select></label>
          <label>地点<input maxLength={120} value={m.room} onChange={e => changeMeeting(i,{ room: e.target.value })} /></label>
        </div>
        <div className={styles.actions}>
          {['全部周','单周','双周','清空'].map((label,n) => <button type="button" key={label} className="bh-btn bh-btn-ghost" onClick={() => changeMeeting(i,{ weeks: weeksOf(table.weeks).filter(w => n===0 || (n===1 && w%2===1) || (n===2 && w%2===0)) })}>{label}</button>)}
          {course.meetings.length > 1 && <button type="button" className="bh-btn bh-btn-ghost" onClick={() => { setCourse({ ...course, meetings: course.meetings.filter((_,j) => j!==i) }); setWarning('') }}>删除该安排</button>}
        </div>
        <div className={styles.weekPicks}>{weeksOf(table.weeks).map(n => <button key={n} type="button" aria-label={`第 ${n} 周`} aria-pressed={m.weeks.includes(n)} onClick={() => changeMeeting(i,{ weeks: m.weeks.includes(n) ? m.weeks.filter(w => w!==n) : [...m.weeks,n].sort((a,b)=>a-b) })}>{n}</button>)}</div>
      </fieldset>)}
      <button type="button" className="bh-btn bh-btn-ghost" disabled={course.meetings.length >= 30} onClick={() => setCourse({ ...course, meetings: [...course.meetings, { day: 1, start: 1, end: 1, room: '', weeks: weeksOf(table.weeks) }] })}>增加时段</button>
      {warning && <p role="alert">{warning}</p>}
    </form>
  </Modal>
}

export function TermEditor({ initial, onClose, onSave }: { initial: Table; onClose: () => void; onSave: (value: Table) => Promise<void> }) {
  const [table, setTable] = useState(initial)
  const [dayOff, setDayOff] = useState('')
  const [busy, setBusy] = useState(false)
  const minWeeks = Math.max(1, ...table.courses.flatMap(c => c.meetings.flatMap(m => m.weeks)))
  const minPeriods = Math.max(1, ...table.courses.flatMap(c => c.meetings.map(m => m.end)))
  return <Modal open wide title="学期设置" onClose={() => { if (!busy) onClose() }}
    footer={<><button className="bh-btn bh-btn-ghost" onClick={onClose} disabled={busy}>取消</button><button className="bh-btn bh-btn-grape" type="submit" form="term-editor" disabled={busy}>保存学期</button></>}>
    <form id="term-editor" className={styles.form} onSubmit={async e => {
      e.preventDefault()
      if (busy) return
      setBusy(true)
      try { await onSave(table) } finally { setBusy(false) }
    }}>
      <div className={styles.fields}>
        <label>课表名称<input required maxLength={60} value={table.name} onChange={e => setTable({ ...table, name: e.target.value })} /></label>
        <label>开学日期<input required type="date" value={table.startDate} onChange={e => setTable({ ...table, startDate: e.target.value })} /></label>
        <label>学期周数<input required type="number" min={minWeeks} max={40} value={table.weeks || ''} onChange={e => setTable({ ...table, weeks: +e.target.value })} /></label>
      </div>
      <fieldset className={styles.meeting}><legend>节次时间</legend>
        <div className={styles.periods}>{table.periods.map((p,i) => <div key={i}>
          <b>第 {i+1} 节</b>
          <input aria-label={`第 ${i+1} 节开始`} required type="time" value={p.start} onChange={e => setTable({ ...table, periods: table.periods.map((item,j) => j===i ? { ...item, start:e.target.value } : item) })} />
          <input aria-label={`第 ${i+1} 节结束`} required type="time" value={p.end} onChange={e => setTable({ ...table, periods: table.periods.map((item,j) => j===i ? { ...item, end:e.target.value } : item) })} />
        </div>)}</div>
        <div className={styles.actions}>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={table.periods.length>=20} onClick={() => setTable({ ...table, periods: [...table.periods,{ start:'', end:'' }] })}>增加节次</button>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={table.periods.length<=minPeriods} onClick={() => setTable({ ...table, periods: table.periods.slice(0,-1) })}>移除末节</button>
        </div>
      </fieldset>
      <fieldset className={styles.meeting}><legend>停课日期</legend>
        <div className={styles.actions}><input aria-label="停课日期" type="date" value={dayOff} onChange={e => setDayOff(e.target.value)} />
          <button type="button" className="bh-btn bh-btn-ghost" disabled={!dayOff || table.daysOff.includes(dayOff) || table.daysOff.length>=370} onClick={() => { setTable({ ...table, daysOff: [...table.daysOff,dayOff].sort() }); setDayOff('') }}>添加停课日期</button></div>
        <div className={styles.actions}>{table.daysOff.map(day => <button type="button" className="bh-btn bh-btn-ghost" key={day} onClick={() => setTable({ ...table, daysOff: table.daysOff.filter(d=>d!==day) })}>{day} ×</button>)}</div>
      </fieldset>
    </form>
  </Modal>
}
