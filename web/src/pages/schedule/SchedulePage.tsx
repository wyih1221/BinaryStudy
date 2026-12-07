import { useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../stores/auth'
import { addDays, format, getISODay, parseISO } from 'date-fns'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Modal } from '../../components/Modal'
import { Skeleton, SkeletonBlock } from '../../components/Skeleton/Skeleton'
import { toast } from '../../lib/toast'
import { CourseEditor, TermEditor } from './ScheduleEditors'
import { dateKey, defaultPeriodCount, exportCalendar, newTable, placeDay, scheduleApi, scheduleQuery, scheduleSchema, slots, weekAt, weekdays, weeksOf, weekStart, type Course, type ScheduleDocument, type Table } from './schedule'
import styles from './SchedulePage.module.css'
import { readScheduleImport } from './scheduleImport'

const failure = (error: unknown) => error instanceof Error ? error.message : '课表操作失败'
const clamp = (n:number,max:number) => Math.max(1,Math.min(max,n))
type Editor = { type:'term'; table:Table } | { type:'course'; course:Course; exists:boolean } | { type:'import'; doc:ScheduleDocument } | { type:'delete' }

function WeekGrid({ count, headings, period, cell, courses, ready }: {
  count: number
  headings: (day: number) => ReactNode
  period: (index: number) => ReactNode
  cell?: (day: number, index: number) => ReactNode
  courses?: (day: number) => ReactNode
  ready?: boolean
}) {
  const rows = weeksOf(count)
  return <div className={styles.scroll}><div className={styles.grid} role={ready ? 'group' : undefined} aria-label={ready ? '周课表' : undefined}>
    <div className={styles.column}><b className={styles.columnHead}>节次</b>
      {rows.map(row => <div className={styles.period} key={row}>{period(row - 1)}</div>)}
    </div>
    {weekdays.map((name, index) => <div className={styles.column} key={name}>
      {headings(index + 1)}
      {rows.map(row => <div className={styles.cell} key={row} style={{gridRow: row + 1, gridColumn: 1}}>
        {cell?.(index + 1, row - 1)}
      </div>)}
      {courses?.(index + 1)}
    </div>)}
  </div></div>
}

export function SchedulePage() {
  const queryClient = useQueryClient()
  const owner = useAuth(state => state.user?.id)
  const schedule = useQuery({ ...scheduleQuery(owner), retry: false })
  const data = schedule.data
  const error = schedule.isError && !schedule.isFetching && !data ? failure(schedule.error) : ''
  const [busy,setBusy] = useState(false)
  const [editor,setEditor] = useState<Editor>()
  const [toolsOpen, setToolsOpen] = useState(false)
  const drag = useRef<{ day: number; start: number }>()
  const skipClick = useRef(false)
  const query = new URLSearchParams(useLocation().search)
  const requested = query.get('day')
  const showPrimary = query.get('view') === 'primary'
  const initialDay = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) && Number.isFinite(+parseISO(requested)) ? parseISO(requested) : new Date()
  const [selectedWeek,setWeek] = useState<number>()
  const [viewedId, setViewedId] = useState<string>()
  const primaryId = data?.document.primary ?? data?.document.tables[0]?.id
  const table = data?.document.tables.find(t => t.id === (viewedId ?? (showPrimary ? primaryId : data.document.active)))
  const week = table ? clamp(selectedWeek ?? weekAt(table, initialDay), table.weeks) : 1

  async function save(doc:ScheduleDocument) {
    if(!data||busy)return false
    const validated=scheduleSchema.safeParse(doc)
    if(!validated.success){toast('请检查课表名称、学期日期、节次时间和上课周次。','error');return false}
    setBusy(true)
    try {
      const saved = await scheduleApi.save({ revision:data.revision,document:validated.data })
      setViewedId(saved.document.active)
      queryClient.setQueryData(['schedule', owner], saved)
      setEditor(undefined)
      return true
    }
    catch(reason){toast(failure(reason),'error');return false}
    finally{setBusy(false)}
  }
  async function saveTable(value:Table) {
    if(!data)return
    const exists=data.document.tables.some(t=>t.id===value.id)
    const saved=await save({active:value.id,primary:primaryId ?? value.id,tables:exists?data.document.tables.map(t=>t.id===value.id?value:t):[...data.document.tables,value]})
    if(saved)setWeek(exists?clamp(week,value.weeks):clamp(weekAt(value,new Date()),value.weeks))
  }
  function addCourse(selectedDay=getISODay(initialDay), start=1, end=start) {
    if(!table)return
    setEditor({type:'course',exists:false,course:{id:crypto.randomUUID(),name:'',teacher:'',color:'#6657de',
      meetings:[{day:selectedDay,start,end,weeks:weeksOf(table.weeks),room:''}]}})
  }
  async function importFile(file: File) {
    if(file.size>2*1024*1024){toast('课表文件不能超过 2 MB','error');return}
    try{
      setEditor({type:'import',doc:await readScheduleImport(file, table)})
    }catch(reason){toast(failure(reason),'error')}
  }

  const meetings=table?slots(table,week):[]
  const first=table?weekStart(table,week):null
  const dateFor=(d:number)=>first&&addDays(first,d-1)
  const isOff=(d:number)=>{const date=dateFor(d);return date&&table?.daysOff.includes(dateKey(date))}
  const classCard=(item:typeof meetings[number])=><button type="button" data-reveal key={item.course.id+'-'+item.index}
    className={styles.course} style={{borderInlineStartColor:item.course.color, background:`color-mix(in srgb, ${item.course.color} 14%, var(--paper))`}}
    onClick={()=>setEditor({type:'course',course:item.course,exists:true})} disabled={busy}>
    <strong>{item.course.name}</strong>
    <span>{item.start}–{item.end}</span>
    {item.meeting.room&&<span>{item.meeting.room}</span>}
    {item.course.teacher&&<span>{item.course.teacher}</span>}
  </button>

  return <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{background:'var(--color-bg)'}}>
    <div className={'app-page-content '+styles.page}>
      <header className="v3-page-head">
        <h1 className="v41-page-title flex items-center gap-2"><PageTitleIcon route="/schedule"/>课程表</h1>
        <div className={styles.actions}>
          {!data && !error && <><SkeletonBlock width={84} height={36} /><SkeletonBlock width={84} height={36} /></>}
          {data&&<>
          <button className="bh-btn bh-btn-ghost" onClick={()=>setToolsOpen(true)}>课表管理</button>
          {table&&<button className="bh-btn bh-btn-grape" disabled={busy||table.courses.length>=200} onClick={()=>addCourse()}>添加课程</button>}
          </>}
        </div>
      </header>
      <Skeleton pending={!data && !error} label="正在读取课程表" placeholder={
        <section className={`v3-card ${styles.board}`}>
          <div className={styles.toolbar}>
            <SkeletonBlock width={160} height={34} />
            <div className={styles.weekNav}>
              <button type="button" disabled tabIndex={-1}>‹</button>
              <div className={styles.weekLabel}><SkeletonBlock width={86} height={34} /><span className={styles.range}><SkeletonBlock width={68} height="1em" /></span></div>
              <button type="button" disabled tabIndex={-1}>›</button>
            </div>
            <div className={styles.currentWeek}><SkeletonBlock width={52} /></div>
          </div>
          <WeekGrid count={defaultPeriodCount}
            headings={day => <b className={styles.columnHead}>{weekdays[day - 1]}<small><SkeletonBlock width={13} height={10} /></small></b>}
            period={index => <><b>{index + 1}</b><span><SkeletonBlock width={28} height={12} /></span><span><SkeletonBlock width={28} height={12} /></span></>} />
        </section>
      }>
      {error?<section className="v3-card"><p role="alert">{error}</p><button className="bh-btn bh-btn-ghost" onClick={()=>void schedule.refetch()}>重试</button></section>:
      !data ? null : !table?<section className={'v3-card '+styles.empty}>
        <h2>开始安排你的学期</h2><p>设置开学日期和节次时间，即可添加第一门课。</p>
        <button className="bh-btn bh-btn-grape" onClick={()=>setEditor({type:'term',table:newTable()})}>创建第一张课表</button>
      </section>:<section className={'v3-card '+styles.board} aria-label="课表">
        <div className={styles.toolbar} data-reveal>
          <select aria-label="当前课表" value={table.id} disabled={busy} onChange={async e=>{
              const id=e.target.value
              const next=data.document.tables.find(t=>t.id===id)
              if(next&&await save({...data.document,active:id}))setWeek(clamp(weekAt(next,new Date()),next.weeks))
            }}>{data.document.tables.map(t=><option key={t.id} value={t.id}>{t.name}{t.id===primaryId?' · 主课表':''}</option>)}</select>
          <div className={styles.weekNav}>
            <button type="button" aria-label="上一周" disabled={week===1} onClick={()=>setWeek(week-1)}>‹</button>
            <div className={styles.weekLabel}>
              <select aria-label="跳到第几周" value={week} onChange={e=>setWeek(+e.target.value)}>{weeksOf(table.weeks).map(w=><option key={w} value={w}>第 {w} 周</option>)}</select>
              {first&&<span className={styles.range}>{format(first,'M/d')} – {format(addDays(first,6),'M/d')}</span>}
            </div>
            <button type="button" aria-label="下一周" disabled={week===table.weeks} onClick={()=>setWeek(week+1)}>›</button>
          </div>
          <button type="button" className={styles.currentWeek} onClick={()=>setWeek(clamp(weekAt(table,new Date()),table.weeks))}>回到本周</button>
        </div>
        <WeekGrid count={table.periods.length} ready
          period={i => <><b>{i+1}</b><span>{table.periods[i].start}</span><span>{table.periods[i].end}</span></>}
          headings={day => <b className={styles.columnHead} data-current={dateFor(day) && dateKey(dateFor(day)!) === (requested || dateKey(new Date())) || undefined}>{weekdays[day - 1]}<small>{dateFor(day)?.getDate()}{isOff(day)&&' · 停课'}</small></b>}
          cell={(day,j)=>{
              const i = day - 1
              const covered=meetings.some(m=>m.meeting.day===i+1&&m.meeting.start<=j+1&&m.meeting.end>=j+1)
              return !covered&&<button type="button" className={styles.addSlot} data-day={i+1} data-period={j+1} aria-label={weekdays[i]+'第 '+(j+1)+' 节添加课程'}
                  disabled={busy||table.courses.length>=200}
                  onPointerDown={e=>{skipClick.current=false; if(e.pointerType==='mouse'&&e.button===0){drag.current={day:i+1,start:j+1};e.currentTarget.setPointerCapture(e.pointerId)}}}
                  onPointerCancel={()=>{drag.current=undefined}}
                  onPointerUp={e=>{
                    const from=drag.current;drag.current=undefined
                    const target=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-period]')
                    if(!from||!target||Number(target.dataset.day)!==from.day)return
                    const end=Number(target.dataset.period)
                    if(end!==from.start){skipClick.current=true;addCourse(from.day,Math.min(from.start,end),Math.max(from.start,end))}
                  }} onClick={()=>{if(!skipClick.current)addCourse(i+1,j+1);skipClick.current=false}}>+</button>
            }}
          courses={day => placeDay(meetings.filter(m=>m.meeting.day===day)).map(({item,lane,lanes})=><div key={item.course.id+'-'+item.index} className={styles.placement}
                style={{gridColumn:1,gridRow:(item.meeting.start+1)+' / '+(item.meeting.end+2),width:100/lanes+'%',marginInlineStart:lane*100/lanes+'%'}}>{classCard(item)}</div>)}
        />
      </section>}
      </Skeleton>
      {toolsOpen&&data&&<Modal open title="课表管理" onClose={()=>setToolsOpen(false)}>
        <div className={styles.tools}>
          <button className="bh-btn bh-btn-grape" disabled={busy||data.document.tables.length>=20} onClick={()=>{setToolsOpen(false);setEditor({type:'term',table:newTable()})}}>新建课表</button>
          {table&&<>
            <button className="bh-btn bh-btn-ghost" disabled={busy||table.id===primaryId} onClick={()=>void save({...data.document,active:table.id,primary:table.id})}>{table.id===primaryId?'当前为主课表':'设为主课表'}</button>
            <button className="bh-btn bh-btn-ghost" disabled={busy} onClick={()=>{setToolsOpen(false);setEditor({type:'term',table})}}>学期设置</button>
            <button className="bh-btn bh-btn-ghost" disabled={busy||data.document.tables.length>=20} onClick={()=>{setToolsOpen(false);void saveTable({...table,id:crypto.randomUUID(),name:table.name.slice(0,56)+' 副本'})}}>复制课表</button>
            <button className="bh-btn bh-btn-ghost" onClick={()=>exportCalendar(table)}>导出 ICS</button>
            <button className="bh-btn bh-btn-ghost" disabled={busy} onClick={()=>{setToolsOpen(false);setEditor({type:'delete'})}}>删除课表</button>
          </>}
        </div>
        <div className={styles.importTools}>
          <label className={styles.file}>导入课表<input type="file" accept=".xlsx,.md,.json" disabled={busy} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file){setToolsOpen(false);void importFile(file)}}}/></label>
          <a href="/samples/course-schedule.xlsx" download className="bh-btn bh-btn-ghost">Excel 样例</a>
          <a href="/samples/course-schedule.md" download className="bh-btn bh-btn-ghost">Markdown 样例</a>
        </div>
      </Modal>}
      {editor?.type==='term'&&<TermEditor initial={editor.table} onClose={()=>setEditor(undefined)} onSave={saveTable}/>}
      {editor?.type==='course'&&table&&<CourseEditor table={table} initial={editor.course} onClose={()=>setEditor(undefined)}
        onSave={course=>saveTable({...table,courses:editor.exists?table.courses.map(c=>c.id===course.id?course:c):[...table.courses,course]})}
        onDelete={editor.exists?()=>saveTable({...table,courses:table.courses.filter(c=>c.id!==editor.course.id)}):undefined}/>}
      {editor?.type==='import'&&<Modal open title="预览导入" onClose={()=>{if(!busy)setEditor(undefined)}} footer={<>
        <button className="bh-btn bh-btn-ghost" disabled={busy} onClick={()=>setEditor(undefined)}>取消</button>
        <button className="bh-btn bh-btn-grape" disabled={busy||!editor.doc.tables.length||!data||data.document.tables.length+editor.doc.tables.length>20} onClick={async()=>{
          if(!data)return
          const imported=editor.doc.tables.map(t=>({...t,id:crypto.randomUUID()}))
          if(await save({active:imported[0].id,primary:primaryId ?? imported[0].id,tables:[...data.document.tables,...imported]}))setWeek(1)
        }}>确认导入</button></>}>
        <p>导入内容会另存为新课表，当前课表不受影响。账号最多保存 20 张课表。</p>
        <ul>{editor.doc.tables.map(t=><li key={t.id}>{t.name} · {t.courses.length} 门课 · {t.weeks} 周{data?.document.tables.some(old=>old.name===t.name)&&' · 与已有课表同名'}</li>)}</ul>
      </Modal>}
      {editor?.type==='delete'&&table&&data&&<Modal open title="删除课表？" onClose={()=>{if(!busy)setEditor(undefined)}} footer={<>
        <button className="bh-btn bh-btn-ghost" disabled={busy} onClick={()=>setEditor(undefined)}>取消</button>
        <button className="bh-btn bh-btn-grape" disabled={busy} onClick={async()=>{
          const tables=data.document.tables.filter(t=>t.id!==table.id)
          if(await save({active:tables[0]?.id??'',primary:primaryId===table.id?tables[0]?.id:primaryId,tables}))setWeek(1)
        }}>确认删除</button></>}><p>将删除「{table.name}」及其课程安排。</p></Modal>}
    </div>
  </main>
}
