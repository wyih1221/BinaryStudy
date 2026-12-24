import { useQuery } from '@tanstack/react-query'
import { request, USE_MOCK } from './http'
import { useAuth } from '../stores/auth'

interface Counts {
  totalCount: number
  correctCount: number
  accuracy: number | null
}

interface StatsSummary extends Counts {
  todayCount: number
  streakDays: number
  subjects: (Counts & { subject: string })[]
}

interface RankedEntry {
  userId: number
  username: string
  value: number
  rank: number
}

export const statsSummaryQuery = (userId: number | undefined) => ({
  queryKey: ['stats-summary', userId] as const,
  queryFn: () => request<StatsSummary>('GET', '/api/stats/summary'),
  enabled: !USE_MOCK && userId !== undefined,
})

export function useStatsSummary() {
  const userId = useAuth((state) => state.user?.id)
  return useQuery(statsSummaryQuery(userId))
}

export interface DailyStats {
  date: string
  count: number
}

export function dailyStatsQuery(userId: number | undefined, range: { days: number } | { year: number }, date: string) {
  const search = 'days' in range ? 'days=' + range.days : 'year=' + range.year
  return {
    queryKey: ['stats-daily', userId, search, date],
    queryFn: async () => {
      const { items } = await request<{ items: DailyStats[] }>('GET', '/api/stats/heatmap?' + search)
      if ('year' in range && items[0]?.date !== range.year + '-01-01') {
        throw new Error('服务器未返回所选年份的打卡记录')
      }
      return items
    },
  }
}

export function useDailyStats(range: { days: number } | { year: number }, date: string, enabled = true) {
  const userId = useAuth((state) => state.user?.id)
  return useQuery({
    ...dailyStatsQuery(userId, range, date),
    enabled: enabled && !USE_MOCK && userId !== undefined,
  })
}

export const leaderboardQuery = (
  userId: number | undefined,
  scope: 'all' | 'class',
  classId: number | undefined,
  metric: 'checkin' | 'count',
) => ({
  queryKey: ['leaderboard', userId, scope, scope === 'class' ? classId : undefined, metric] as const,
  queryFn: () => readLeaderboard(metric, scope === 'class' ? classId : undefined),
})

export function readLeaderboard(metric: 'checkin' | 'count', classId?: number) {
  const query = new URLSearchParams({ scope: classId === undefined ? 'all' : 'class', metric })
  if (classId !== undefined) query.set('classId', String(classId))
  return request<{ items: RankedEntry[] }>('GET', '/api/leaderboard?' + query)
}
