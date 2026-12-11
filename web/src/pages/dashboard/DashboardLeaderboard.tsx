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

export function DashboardLeaderboard({ userId }: { userId?: number }) {
  const [scope, setScope] = useState<'all' | 'class'>(USE_MOCK ? 'class' : 'all')
  const [metric, setMetric] = useState<'checkin' | 'count'>('checkin')
  const [selectedClass, setSelectedClass] = useState<number>()
  const classes = useQuery({
    queryKey: ['leaderboard-classes', userId],
    queryFn: readMyClasses,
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
  const needsClass = !USE_MOCK && scope === 'class'

  return (
    <section className={`v3-card ${styles.panelCard} ${styles.leaderboard}`}>
      <div className={styles.panelHeader}>
        <h2>🏆 排行榜 {USE_MOCK && <small className={styles.chartDemo}>示例数据</small>}</h2>
        <SegmentedSlider variant="indigo" className={styles.boardSwitch} role="group" aria-label="榜单范围">
          <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>全站</button>
          <button type="button" aria-pressed={scope === 'class'} onClick={() => setScope('class')}>班级</button>
        </SegmentedSlider>
      </div>
      <div className={styles.chartCardBody}>
        <div className={styles.boardControls}>
          <select className="bh-select" aria-label="榜单指标" value={metric}
            onChange={(event) => setMetric(event.target.value === 'count' ? 'count' : 'checkin')}>
            <option value="checkin">打卡天数</option>
            <option value="count">答题量</option>
          </select>
          {needsClass && classId !== undefined && (
            <select className="bh-select" aria-label="选择榜单班级" value={classId}
              onChange={(event) => setSelectedClass(Number(event.target.value))}>
              {classItems.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
        </div>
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
          ) : (
            <Suspense fallback={<p role="status">正在加载图表…</p>}>
              <LeaderboardChart rows={rows} unit={metric === 'checkin' ? '天' : '题'} />
            </Suspense>
          )}
        </div>
      </div>
    </section>
  )
}
