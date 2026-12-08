import { request } from './http'

export type FocusStatus = 'completed' | 'stopped'
export type FocusRange = 'all' | 'today' | '7d' | '30d'

export interface FocusSession {
  id: number
  label: string
  plannedMinutes: number
  actualSeconds: number
  status: FocusStatus
  startedAt: string
  finishedAt: string
}

export interface FocusDailyStat {
  date: string
  seconds: number
  count: number
}

export interface FocusStats {
  todayCount: number
  todaySeconds: number
  weekSeconds: number
  totalCount: number
  totalSeconds: number
  streakDays: number
  daily: FocusDailyStat[]
}

export interface FocusListFilters {
  range: FocusRange
  keyword: string
}

export interface FocusListResponse {
  items: FocusSession[]
  total: number
  page: number
  pageSize: number
  hasMore: boolean
  stats: FocusStats
}

export const focusPageSize = 10

export const initialFocusFilters: FocusListFilters = {
  range: 'all',
  keyword: '',
}

export const focusApi = {
  list(filters: FocusListFilters, page: number, pageSize = focusPageSize) {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      range: filters.range,
      tzOffset: String(new Date().getTimezoneOffset()),
    })
    if (filters.keyword.trim()) params.set('keyword', filters.keyword.trim())
    return request<FocusListResponse>('GET', '/api/focus/sessions?' + params.toString())
  },
  create(input: {
    label: string
    plannedMinutes: number
    actualSeconds: number
    status: FocusStatus
    startedAt?: string
  }) {
    return request<{ session: FocusSession }>('POST', '/api/focus/sessions', input)
  },
  remove(id: number) {
    return request<{ id: number }>('DELETE', '/api/focus/sessions/' + id)
  },
}

export const focusSessionsQuery = (
  userId: number | undefined,
  filters: FocusListFilters = initialFocusFilters,
  page = 1,
) => ({
  queryKey: ['focus', userId, filters, page] as const,
  queryFn: () => focusApi.list(filters, page),
  enabled: userId !== undefined,
})
