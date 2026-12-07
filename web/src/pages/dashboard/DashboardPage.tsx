import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { lazy, Suspense, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { assignments, boards } from '../../data/demo'
import { toast } from '../../lib/toast'
import { fromNow } from '../../lib/time'
import { useLocalList } from '../../lib/useLocalList'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import { usePracticeStore, useQuestionsWithHistory } from '../../stores/practice'
import styles from './DashboardPage.module.css'
import { dateKey, slots, useActiveSchedule, weekAt } from '../schedule/schedule'

const MasteryChart = lazy(() => import('./DashboardCharts').then((module) => ({ default: module.MasteryChart })))
const StreakChart = lazy(() => import('./DashboardCharts').then((module) => ({ default: module.StreakChart })))

const masteryPreview = [
  { subject: '数据结构', rate: 86, done: 43, total: 50 },
  { subject: '计算机组成原理', rate: 64, done: 25, total: 50 },
  { subject: '操作系统', rate: 78, done: 32, total: 50 },
  { subject: '计算机网络', rate: 92, done: 36, total: 50 },
]

type Priority = '高' | '中' | '低'

interface Task {
  text: string
  prio: Priority
  done: boolean
  at: number
}

const PRIO_STYLE: Record<Priority, { background: string; color: string }> = {
  高: { background: 'var(--err-soft)', color: 'var(--err)' },
  中: { background: 'var(--mango-soft)', color: 'var(--mango-deep)' },
  低: { background: 'var(--cream-deep)', color: 'var(--ink-faint)' },
}

const QUICK_LINKS = [
  { to: '/library', label: '做官方真题', desc: '官方真题练手', icon: 'target' },
  { to: '/mistakes', label: '错题本', desc: '复习薄弱点', icon: 'alert' },
]

function TargetIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  )
}

function greeting(): string {
  const h = new Date().getHours()
  if (h < 6) return '凌晨好'
  if (h < 11) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

export function DashboardPage() {
  const questions = useQuestionsWithHistory()
  const user = useAuth((s) => s.user)
  const answers = usePracticeStore((s) => s.answers)
  const wrong = usePracticeStore((s) => s.wrong)
  const contentRef = useReveal<HTMLDivElement>()
  const { data: timetable } = useActiveSchedule()
  const today = new Date()
  const todayKey = dateKey(today)
  const todayCourses = timetable ? slots(timetable, weekAt(timetable, today)).filter(item => item.day === todayKey) : []

  const [tasks, setTasks] = useLocalList<Task>('bh.tasks', [])
  const [draft, setDraft] = useState('')
  const [prio, setPrio] = useState<Priority>('中')
  const [boardScope, setBoardScope] = useState<keyof typeof boards>('class')
  const streakBoard = boards[boardScope].streak

  const stats = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const all = Object.values(answers)
    const done = all.length
    const ok = all.filter((a) => a.ok).length
    return {
      done,
      rate: done ? Math.round((ok / done) * 100) : 0,
      todayCount: all.filter((a) => a.at >= today.getTime()).length,
    }
  }, [questions, answers])

  function addTask(text: string, priority: Priority = prio) {
    const value = text.trim()
    if (!value) {
      toast('先写点什么', 'error')
      return
    }
    setTasks((prev) => [...prev, { text: value, prio: priority, done: false, at: Date.now() }])
    setDraft('')
    toast('已添加到今日待办', 'ok')
  }

  function toggleTask(index: number) {
    setTasks((prev) => prev.map((t, i) => (i === index ? { ...t, done: !t.done } : t)))
  }

  function removeTask(index: number) {
    setTasks((prev) => prev.filter((_, i) => i !== index))
  }

  function generateTasks() {
    const preset: Array<{ text: string; prio: Priority }> = [
      { text: '复习错题本 10 道', prio: '高' },
      { text: '做完数据结构第 5 章', prio: '中' },
    ]
    setTasks((prev) => [
      ...prev,
      ...preset.map((p) => ({ text: p.text, prio: p.prio, done: false, at: Date.now() })),
    ])
    toast('已生成 2 条待办', 'ok')
  }

  const doneCount = tasks.filter((t) => t.done).length
  const recent = questions
    .filter((question) => answers[question.id])
    .sort((a, b) => answers[b.id].at - answers[a.id].at)
    .slice(0, 3)

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1
              className="text-[26px] font-extrabold md:text-[30px] v41-page-title"
              style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)', letterSpacing: '-0.5px' }}
            >
              <span>{greeting()}，{user?.username ?? '弥彦'} <span className="inline-block">👋</span></span>
            </h1>
          </div>
        </div>

        <section className={styles.hero} aria-labelledby="dashboard-practice-title">
          <svg className={styles.heroIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 21h8m-4-4v4M7 4h10v8a5 5 0 0 1-10 0zM7 6H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4" />
          </svg>
          <div className={styles.heroCopy}>
            <h2 id="dashboard-practice-title">攻克错题，今天再上一星</h2>
            <p>今天已完成 {stats.todayCount} 道题</p>
          </div>
          <Link to="/library" className={styles.heroAction}>做官方真题 →</Link>
        </section>

        <div className={`v3-stats ${styles.stats}`}>
          <div className="v3-stat">
            <div className="v3-stat-ic" style={{ background: 'var(--grape-soft)' }}>
              📝
            </div>
            <div>
              <div className="v3-stat-label">今日题量</div>
              <div className="v3-stat-val tabular-nums">
                {stats.todayCount}
                <em>题</em>
              </div>
            </div>
          </div>
          <div className="v3-stat">
            <div className="v3-stat-ic" style={{ background: 'var(--mint-soft)' }}>
              🔥
            </div>
            <div>
              <div className="v3-stat-label">连续打卡</div>
              <div className="v3-stat-val tabular-nums">
                41<em>天</em>
              </div>
            </div>
          </div>
          <div className="v3-stat">
            <div className="v3-stat-ic" style={{ background: 'var(--peach-soft)' }}>
              🎯
            </div>
            <div>
              <div className="v3-stat-label">总正确率</div>
              <div className="v3-stat-val tabular-nums">
                {stats.rate}
                <em>%</em>
              </div>
            </div>
          </div>
          <div className="v3-stat">
            <div className="v3-stat-ic" style={{ background: 'var(--mango-soft)' }}>
              ❗
            </div>
            <div>
              <div className="v3-stat-label">待复习错题</div>
              <div className="v3-stat-val tabular-nums">
                {wrong.length}
                <em>道</em>
              </div>
            </div>
          </div>
        </div>

        <div className={styles.panels}>
          <section className={styles.tasks}>
            <div className={styles.panelHeader}>
              <h2 className="text-[16px] font-extrabold">今日课程</h2>
              <Link to={'/schedule?day=' + todayKey} className="text-[12px] font-bold" style={{color:'var(--grape)'}}>查看课表</Link>
            </div>
            <div className={styles.panelCard}>
              {todayCourses.length ? <ul>{todayCourses.map(({ course, index, start, end, meeting }) => (
                <li key={course.id + '-' + index}>{start}–{end} · <strong>{course.name}</strong>{meeting.room && ' · ' + meeting.room}</li>
              ))}</ul> : <p>{timetable ? '今天没有课程' : '设置课表后可查看今日课程'}</p>}
            </div>
          </section>
          <section className={styles.tasks}>
            <div className={styles.panelHeader}>
              <h2
                className="text-[16px] font-extrabold"
                style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
              >
                ✅ 今日待办
                <span className="ml-2 text-xs font-normal" style={{ color: 'var(--ink-faint)' }}>
                  {doneCount} / {tasks.length}
                </span>
              </h2>
              <Link to="/schedule" className="text-[12px] font-bold" style={{ color: 'var(--grape)' }}>
                去课表添加
              </Link>
            </div>

            <div className={`${styles.panelCard} ${styles.taskCard}`}>
              <div>
                <div className="mb-2.5 flex gap-1.5">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold text-white v41-btn-grape"
                  >
                    + 手动添加
                  </button>
                  <button
                    type="button"
                    onClick={generateTasks}
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold"
                    style={{ color: 'var(--grape-deep)' }}
                  >
                    ✨ AI 生成
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    placeholder="待办内容，如：完成高数作业"
                    className="h-9 min-w-0 flex-1 rounded-full bg-transparent px-3 text-[13px] outline-none"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') addTask(draft)
                    }}
                    style={{ border: '1px solid var(--line)', color: 'var(--ink)' }}
                  />
                  <div className="flex shrink-0 gap-1">
                    {(['高', '中', '低'] as Priority[]).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPrio(p)}
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold transition-all"
                        style={
                          p === prio
                            ? PRIO_STYLE[p]
                            : { color: 'var(--ink-faint)', background: 'transparent' }
                        }
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => addTask(draft)}
                    className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[12px] font-bold text-white v41-btn-grape"
                  >
                    + 添加
                  </button>
                </div>
              </div>

              <div className={styles.taskViewport}>
                {tasks.length ? (
                  <div className={`bh-task-list ${styles.taskList}`}>
                    {tasks.map((t, i) => (
                      <div key={`${t.at}-${i}`} className={`bh-task${t.done ? ' is-done' : ''}`}>
                        <button
                          className="bh-task-chk"
                          type="button"
                          aria-label="完成"
                          onClick={() => toggleTask(i)}
                        >
                          {t.done ? '✓' : ''}
                        </button>
                        <span className={`bh-task-txt ${styles.taskText}`} title={t.text}>{t.text}</span>
                        <span className={`bh-task-p is-${t.prio}`}>{t.prio}</span>
                        <button
                          className="bh-task-del"
                          type="button"
                          aria-label="删除"
                          onClick={() => removeTask(i)}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    className={styles.taskEmpty}
                    style={{ backgroundColor: 'var(--card)', border: '1px solid var(--line)' }}
                  >
                    <p className="text-[13px] font-bold" style={{ color: 'var(--ink)' }}>
                      还没有待办，先加一条今日计划
                    </p>
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-faint)' }}>
                      也可以点「AI 生成」快速铺两条
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>

            <section className={styles.mastery}>
              <div className={styles.panelHeader}>
                <h2>📊 四科掌握度 <small className={styles.chartDemo}>示例数据</small></h2>
              </div>
              <div className={`${styles.panelCard} ${styles.chartCard}`}>
                <Suspense fallback={<div className={styles.chartCanvas} />}>
                  <MasteryChart data={masteryPreview} />
                </Suspense>
              </div>
            </section>

            <section className={styles.assignments}>
              <div className={styles.panelHeader}>
                <h2>📌 作业提醒</h2>
              </div>
              <div className={`${styles.panelCard} ${styles.assignmentList}`}>
                {assignments.slice(0, 3).map((a) => (
                  <div
                    key={a.id}
                    className={styles.assignmentRow}
                  >
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={{
                        background: a.type === '考试' ? 'var(--peach-soft)' : 'var(--grape-soft)',
                        color: a.type === '考试' ? 'var(--peach-deep)' : 'var(--grape-deep)',
                      }}
                    >
                      {a.type}
                    </span>
                    <span className="min-w-0 flex-1">
                      <b
                        className="block truncate text-[12px] font-bold"
                        style={{ color: 'var(--ink)' }}
                      >
                        {a.title}
                      </b>
                      <em className="text-[11px] not-italic" style={{ color: 'var(--ink-faint)' }}>
                        截止 {a.due} · {a.count} 题 / {a.score} 分
                      </em>
                    </span>
                    <span
                      className="shrink-0 text-[11px] font-bold"
                      style={{
                        color:
                          a.status === 'graded'
                            ? 'var(--mint-deep)'
                            : a.status === 'done'
                              ? 'var(--ink-soft)'
                              : 'var(--err)',
                      }}
                    >
                      {a.status === 'graded'
                        ? `${a.scoreGot} 分`
                        : a.status === 'done'
                          ? '已提交'
                          : '待完成'}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className={styles.leaderboard}>
              <div className={styles.panelHeader}>
                <h2>🏆 打卡榜 <small className={styles.chartDemo}>示例数据</small></h2>
                <div className={styles.boardSwitch} role="group" aria-label="打卡榜范围">
                  <button type="button" aria-pressed={boardScope === 'all'} onClick={() => setBoardScope('all')}>
                    全站
                  </button>
                  <button type="button" aria-pressed={boardScope === 'class'} onClick={() => setBoardScope('class')}>
                    班级
                  </button>
                </div>
              </div>
              <div className={`${styles.panelCard} ${styles.chartCard}`}>
                <Suspense fallback={<div className={styles.chartCanvas} />}>
                  <StreakChart data={streakBoard} />
                </Suspense>
              </div>
            </section>
        </div>

        <section className={styles.lowerSection}>
          <h2
            className="mb-3 text-[16px] font-extrabold"
            style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
          >
            🚀 快捷功能
          </h2>
          <div className={styles.shortcuts}>
            {QUICK_LINKS.map((q) => (
              <Link
                key={q.to}
                to={q.to}
                className={styles.shortcut}
              >
                <span className={q.icon === 'target' ? styles.shortcutIcon : styles.alertIcon}>
                  {q.icon === 'target' ? <TargetIcon /> : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="10" />
                      <path d="M12 8v4m0 4h.01" />
                    </svg>
                  )}
                </span>
                <b>{q.label}</b>
                <span>{q.desc}</span>
              </Link>
            ))}
          </div>
        </section>

        <Link to="/classes" className={styles.schoolBanner}>
          <span className={styles.schoolIcon}><PageTitleIcon route="/classes" /></span>
          <div className={styles.schoolCopy}>
            <b>班级</b>
            <p>创建自己的班级，或通过邀请码加入同学的班级</p>
          </div>
          <span className={styles.lowerAction}>前往班级 ›</span>
        </Link>

        <section className={styles.lowerSection}>
          <div className={styles.recentHeader}>
            <h2>📝 最近练习</h2>
            <Link to="/records">查看全部 ›</Link>
          </div>
          {recent.length ? (
            <ul className={styles.recentList}>
              {recent.map((q) => (
                <li key={q.id}>
                  <Link to="/records">
                    <span>{q.stem}</span>
                    <small>{answers[q.id].ok ? '答对' : '答错'} · {fromNow(answers[q.id].at)}</small>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className={styles.recentEmpty}>
              <TargetIcon />
              <b>还没有练习记录</b>
              <p>先做一套官方真题，开启你的上分之路吧</p>
              <Link to="/library" className={styles.lowerAction}>做官方真题 →</Link>
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
