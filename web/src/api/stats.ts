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

export function useStatsSummary() {
  const userId = useAuth((state) => state.user?.id)
  return useQuery({
    queryKey: ['stats-summary', userId],
    queryFn: () => request<StatsSummary>('GET', '/api/stats/summary'),
    enabled: !USE_MOCK && userId !== undefined,
  })
}

export function readLeaderboard(metric: 'checkin' | 'count', classId?: number) {
  const query = new URLSearchParams({ scope: classId === undefined ? 'all' : 'class', metric })
  if (classId !== undefined) query.set('classId', String(classId))
  return request<{ items: RankedEntry[] }>('GET', '/api/leaderboard?' + query)
}
