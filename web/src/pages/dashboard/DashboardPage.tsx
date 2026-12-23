import { ScrollArea } from '@base-ui/react/scroll-area'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { USE_MOCK } from '../../api/http'
import { useStatsSummary } from '../../api/stats'
import { studyApi } from '../../api/study'
import { assignments } from '../../data/demo'
import { toast } from '../../lib/toast'
import { useLocalList } from '../../lib/useLocalList'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import { usePracticeStore } from '../../stores/practice'
import { classesMinePath, classPaperPath, libraryOfficialPath, schedulePath, withSearch } from '../../lib/studyRoutes'
import { dateKey, slots, useActiveSchedule, weekAt } from '../schedule/schedule'
import { DashboardActivity } from './DashboardActivity'
import { dashboardClassesQuery, DashboardLeaderboard } from './DashboardLeaderboard'
import styles from './DashboardPage.module.css'

interface Task {
  text: string
  done: boolean
  at: number
}

const monthDayLabel = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' })
const weekdayLabel = new Intl.DateTimeFormat('zh-CN', { weekday: 'short' })
const dueLabel = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

function formatHeroDate(date: Date) {
  return `${monthDayLabel.format(date)} · ${weekdayLabel.format(date)}`
}

function greeting(hour: number) {
  if (hour < 6) return '凌晨好'
  if (hour < 11) return '早上好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

function DashboardNotices({ userId, pending }: { userId: number; pending: Task[] }) {
  const classes = useQuery({ ...dashboardClassesQuery(userId), enabled: !USE_MOCK })
  const invitations = useQuery({
    queryKey: ['study', userId, 'invitations'],
    queryFn: () => studyApi.invitations(1),
    enabled: !USE_MOCK,
  })
  const papers = useQuery({
    queryKey: ['dashboard-class-papers', userId, classes.data?.map(({ id }) => id)],
    enabled: !USE_MOCK && classes.data !== undefined,
    queryFn: async () => {
      if (!classes.data) throw new Error('班级列表未加载')
      const papersByClass = await Promise.all(classes.data.map(async ({ id, name }) => {
        const { items } = await studyApi.papers(id, 1, '', 'open')
        return items.map((paper) => ({ ...paper, className: name }))
      }))
      return papersByClass.flat().sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt))
    },
  })
  const classNotices = USE_MOCK ? assignments.slice(0, 3).map((assignment) => ({
    key: assignment.id, title: assignment.title, detail: '截止 ' + assignment.due, to: classesMinePath,
  })) : [
    ...(invitations.data?.items ?? []).map((invite) => ({
      key: 'invite-' + invite.id, title: '加入「' + invite.className + '」的邀请', detail: invite.invitedBy + ' 邀请你加入', to: classesMinePath,
    })),
    ...(papers.data ?? []).map((paper) => ({
      key: 'paper-' + paper.id, title: (paper.kind === 'exam' ? '考试 · ' : '作业 · ') + paper.title,
      detail: paper.className + ' · 截止 ' + dueLabel.format(new Date(paper.dueAt)), to: classPaperPath(paper.classId, paper.id),
    })),
  ].slice(0, 3)
  const failed = !USE_MOCK && (classes.isError || invitations.isError || papers.isError)
  const loading = !USE_MOCK && (classes.isPending || invitations.isPending || papers.isPending)

  return (
    <section className={`v3-card ${styles.panelCard}`}>
      <header className={styles.panelHeader}><h2>通知</h2></header>
      <div className={styles.noticeList}>
        {pending.length > 0 && (
          <div className={styles.noticeRow} role="status">
            <span className={`${styles.noticeType} ${styles.todoNotice}`}>待办</span>
            <div>
              <strong>还有 {pending.length} 项今日待办未完成</strong>
              <p>请在 22:00 前完成 · {pending.map(({ text }) => text).join('、')}</p>
            </div>
          </div>
        )}
        {classNotices.map(({ key, title, detail, to }) => (
          <Link key={key} to={to} className={styles.noticeRow}>
            <span className={styles.noticeType}>班级</span>
            <div><strong>{title}</strong><p>{detail}</p></div>
          </Link>
        ))}
        {failed ? (
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => {
            if (classes.isError) void classes.refetch()
            if (invitations.isError) void invitations.refetch()
            if (papers.isError) void papers.refetch()
          }}>班级通知加载失败，重试</button>
        ) : loading ? <p className={styles.state} role="status">正在加载班级通知…</p>
          : classNotices.length === 0 && <p className={styles.state}>暂无班级通知</p>}
      </div>
    </section>
  )
}

export function DashboardPage() {
  const user = useAuth((state) => state.user)
  const answers = usePracticeStore((state) => state.answers)
  const wrong = usePracticeStore((state) => state.wrong)
  const contentRef = useReveal<HTMLDivElement>()
  const schedule = useActiveSchedule()
  const timetable = schedule.data
  const today = new Date()
  const todayKey = dateKey(today)
  const todaySchedulePath = withSearch(timetable ? schedulePath(timetable.id) : '/schedule', new URLSearchParams({ day: todayKey }))
  const todayCourses = timetable ? slots(timetable, weekAt(timetable, today)).filter((item) => item.day === todayKey) : []
  const summary = useStatsSummary()
  const demoStats = useMemo(() => {
    const all = Object.values(answers)
    return { accuracy: all.length ? Math.round(all.filter(({ ok }) => ok).length / all.length * 100) : null, streakDays: 41 }
  }, [answers])
  const stats = USE_MOCK ? demoStats : summary.data
  const [tasks, setTasks] = useLocalList<Task>('bh.tasks', [])
  const [draft, setDraft] = useState('')

  function addTask() {
    const text = draft.trim()
    if (!text) {
      toast('先写点什么', 'error')
      return
    }
    setTasks((prev) => [...prev, { text, done: false, at: Date.now() }])
    setDraft('')
    toast('已添加到今日待办', 'ok')
  }

  function generateTasks() {
    const suggestions = ['复习错题本 10 道', '做完数据结构第 5 章']
    setTasks((prev) => [...prev, ...suggestions.map((text) => ({ text, done: false, at: Date.now() }))])
    toast('已生成 2 条待办', 'ok')
  }

  if (!user) return null

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ backgroundColor: 'var(--color-bg)' }}>
      <div ref={contentRef} className="app-page-content">
        <div className={styles.dashboard}>
          <section className={styles.hero} data-reveal="item" aria-labelledby="dashboard-greeting">
            <div className={styles.heroTop}>
              <div className={styles.heroIntro}>
                <time dateTime={todayKey}>{formatHeroDate(today)}</time>
                <h1 id="dashboard-greeting">{greeting(today.getHours())}，{user.username} <span className="inline-block">👋</span></h1>
              </div>
              <dl className={styles.stats}>
                <div><dt>连续打卡</dt><dd>{stats ? <>{stats.streakDays}<small>天</small></> : '—'}</dd></div>
                <div><dt>总正确率</dt><dd>{stats?.accuracy == null ? '—' : <>{Math.round(stats.accuracy)}<small>%</small></>}</dd></div>
                <div><dt>待复习</dt><dd>{wrong.length}<small>道</small></dd></div>
              </dl>
              {!USE_MOCK && summary.isError ? (
                <button type="button" className={`bh-btn ${styles.glassButton}`} onClick={() => void summary.refetch()}>学习统计加载失败，重试</button>
              ) : !stats && <p role="status">正在加载学习统计…</p>}
              <section className={styles.courseSection}>
                <header className={styles.courseHeader}>
                  <h2>今日课程</h2>
                  <Link to={todaySchedulePath}>查看课表 ›</Link>
                </header>
                {schedule.isError ? (
                  <button type="button" className={`bh-btn ${styles.glassButton}`} onClick={() => void schedule.refetch()}>课表加载失败，重试</button>
                ) : schedule.isPending ? <p role="status">正在加载课表…</p> : todayCourses.length > 0 ? (
                  <ul className={styles.courseList}>
                    {todayCourses.map(({ course, index, start, meeting }) => (
                      <li key={course.id + '-' + index} className={styles.courseRow}>
                        <div><strong>{course.name}</strong>{meeting.room && <small>{meeting.room}</small>}</div>
                        <span className={styles.courseTime}>{start}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className={styles.courseRow}>{timetable ? '今天没有安排课程' : '设置课表后可在这里查看今日课程安排'}</p>}
              </section>
            </div>
            <nav className={styles.shortcuts} aria-label="学习快捷入口">
              <Link to={libraryOfficialPath} className={`bh-btn ${styles.whiteButton}`}>做官方真题 <span aria-hidden="true">→</span></Link>
              <Link to="/mistakes" className={`bh-btn ${styles.glassButton}`}>错题本</Link>
              <Link to={classesMinePath} className={`bh-btn ${styles.glassButton}`}>班级</Link>
            </nav>
          </section>

          <div className={styles.mainColumn}>
            <DashboardActivity key={user.id} registeredAt={user.createdAt} />
            <div className={styles.panelPair} data-reveal="split">
              <section className={`v3-card ${styles.panelCard}`}>
                <header className={styles.panelHeader}><h2>今日待办</h2></header>
                <form className={styles.taskForm} onSubmit={(event) => { event.preventDefault(); addTask() }}>
                  <input className="bs-text-input" aria-label="待办内容" placeholder="添加今日待办" value={draft}
                    onChange={(event) => setDraft(event.target.value)} />
                  <button type="submit" className="bh-btn bh-btn-grape">添加</button>
                  <button type="button" className="bh-btn bh-btn-ghost" onClick={generateTasks}>AI生成</button>
                </form>
                {tasks.length > 0 ? (
                  <ScrollArea.Root className={styles.taskScroll}>
                    <ScrollArea.Viewport className={styles.taskViewport}>
                      <ScrollArea.Content render={<ul className={styles.taskList} />}>
                        {tasks.map((task, index) => (
                          <li key={task.at + '-' + index} className={`bh-task ${styles.taskRow}${task.done ? ' is-done' : ''}`}>
                            <input type="checkbox" aria-label={'完成 ' + task.text} checked={task.done}
                              onChange={(event) => {
                                const done = event.currentTarget.checked
                                setTasks((prev) => prev.map((item, i) => i === index ? { ...item, done } : item))
                              }} />
                            <span className={`bh-task-txt ${styles.taskText}`} title={task.text}>{task.text}</span>
                            <button type="button" className="bh-task-del" aria-label={'删除 ' + task.text}
                              onClick={() => setTasks((prev) => prev.filter((_, i) => i !== index))}>×</button>
                          </li>
                        ))}
                      </ScrollArea.Content>
                    </ScrollArea.Viewport>
                    <ScrollArea.Scrollbar className={styles.taskScrollbar}>
                      <ScrollArea.Thumb className={styles.taskThumb} />
                    </ScrollArea.Scrollbar>
                  </ScrollArea.Root>
                ) : <p className={styles.state}>还没有待办，先加一条今日计划</p>}
              </section>

              <DashboardNotices userId={user.id} pending={tasks.filter(({ done }) => !done)} />
            </div>
            <div className={styles.panelPair} data-reveal="split">
              <DashboardLeaderboard key={user.id + '-checkin'} userId={user.id} metric="checkin" />
              <DashboardLeaderboard key={user.id + '-count'} userId={user.id} metric="count" />
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
