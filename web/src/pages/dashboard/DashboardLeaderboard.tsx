import { DropdownSelect } from '../../components/DropdownSelect'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useState } from 'react'
import { USE_MOCK } from '../../api/http'
import { leaderboardQuery } from '../../api/stats'
import { studyApi, type StudyClass } from '../../api/study'
import { boards } from '../../data/demo'
import styles from './DashboardPage.module.css'

const LeaderboardChart = lazy(() => import('./DashboardCharts').then((module) => ({ default: module.LeaderboardChart })))

async function readMyClasses() {
  const classes: StudyClass[] = []
  for (let page = 1; ; page++) {
    const result = await studyApi.classes('', true, page)
    classes.push(...result.items)
    if (!result.hasMore) return classes
  }
}

const rankColors = ['#f59e0b', '#6366f1', '#10b981', '#3b82f6', '#a855f7']

export const dashboardClassesQuery = (userId: number | undefined) => ({
  queryKey: ['leaderboard-classes', userId],
  queryFn: readMyClasses,
})

export function DashboardLeaderboard({ userId, metric }: { userId?: number; metric: 'checkin' | 'count' }) {
  const [scope, setScope] = useState<'all' | 'class'>(USE_MOCK ? 'class' : 'all')
  const [selectedClass, setSelectedClass] = useState<number>()
  const classes = useQuery({
    ...dashboardClassesQuery(userId),
    enabled: !USE_MOCK && scope === 'class' && userId !== undefined,
    staleTime: 0,
  })
  const classItems = classes.data ?? []
  const classId = (classItems.find(({ id }) => id === selectedClass) ?? classItems[0])?.id
  const board = useQuery({
    ...leaderboardQuery(userId, scope, scope === 'class' ? classId : undefined, metric),
    enabled: !USE_MOCK && userId !== undefined && (scope === 'all' || classId !== undefined),
    refetchOnMount: 'always',
  })
  const rows = USE_MOCK
    ? boards[scope][metric === 'checkin' ? 'streak' : 'count'].map((entry, index) => ({ ...entry, id: index, rank: index + 1 }))
    : board.data?.items.slice(0, 5).map((entry) => ({
      id: entry.userId, rank: entry.rank, name: entry.username, value: entry.value, me: entry.userId === userId,
    }))
  const title = metric === 'checkin' ? '打卡榜' : '刷题榜'
  const needsClass = !USE_MOCK && scope === 'class'

  return (
    <section className={`v3-card ${styles.panelCard}`}>
      <div className={styles.panelHeader}>
        <h2>{title} {USE_MOCK && <small className={styles.chartDemo}>示例数据</small>}</h2>
        <SegmentedSlider variant="indigo" className={styles.boardSwitch} role="group" aria-label={title + '范围'}>
          <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>全站</button>
          <button type="button" aria-pressed={scope === 'class'} onClick={() => setScope('class')}>班级</button>
        </SegmentedSlider>
      </div>
      <div className={styles.chartCardBody}>
        {needsClass && classItems.length > 1 && (
          <DropdownSelect label={title + '班级'} className="w-full" value={classId}
            items={classItems.map(({ id, name }) => ({ value: id, label: `${name}` }))}
            onValueChange={(nextValue) => setSelectedClass(nextValue)} />
        )}
        <div className={styles.chartSlot}>
          {needsClass && classes.isError ? (
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void classes.refetch()}>班级读取失败，重试</button>
          ) : needsClass && classId === undefined && !classes.isPending ? (
            <p>加入班级后可查看班级榜</p>
          ) : board.isError ? (
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void board.refetch()}>榜单加载失败，重试</button>
          ) : rows === undefined ? (
            <p role="status">正在加载榜单…</p>
          ) : rows.length === 0 ? (
            <p>暂无上榜记录</p>
          ) : metric === 'checkin' ? (
            <ol className={styles.barList} aria-label="打卡榜名次">
              {rows.map(({ id, rank, name, value, me }, index) => {
                const color = rankColors[index % rankColors.length]
                return (
                  <li key={id}>
                    <span className={styles.barRank} style={{ background: color }} aria-label={`第 ${rank} 名`}>{rank}</span>
                    <span title={name} className={`${styles.boardName}${me ? ' ' + styles.isMe : ''}`}>{me ? name + '（我）' : name}</span>
                    <span className={styles.barTrack} aria-hidden="true">
                      <span style={{ width: Math.max(0, value) / Math.max(1, rows[0].value) * 100 + '%', background: color }} />
                    </span>
                    <strong>{value}天</strong>
                  </li>
                )
              })}
            </ol>
          ) : (
            <Suspense fallback={<p role="status">正在加载图表…</p>}>
              <LeaderboardChart rows={rows} unit="题" />
            </Suspense>
          )}
        </div>
      </div>
    </section>
  )
}
