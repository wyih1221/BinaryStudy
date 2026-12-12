import { request } from './http'

export const FORTUNE_LEVELS = ['上上签', '上签', '中吉', '中签', '平签', '下签', '下下签'] as const
export type FortuneLevel = (typeof FORTUNE_LEVELS)[number]

export interface FortuneAspects {
  rhythm: string
  focus: string
  mindset: string
}

export interface FortuneDraw {
  id: number
  subject: string
  wish: string
  lotNo: number
  level: FortuneLevel
  title: string
  poem: string[]
  summary: string
  goodFor: string
  avoidFor: string
  aspects: FortuneAspects
  drawnAt: string
}

export interface FortuneListFilters {
  level: string
  keyword: string
}

export interface FortuneListResponse {
  items: FortuneDraw[]
  total: number
  totalAll: number
  page: number
  pageSize: number
  hasMore: boolean
}

export interface DrawFortuneResponse {
  draw: FortuneDraw
  totalAll: number
}

export const fortunePageSize = 10

export const initialFortuneFilters: FortuneListFilters = {
  level: '',
  keyword: '',
}

export const fortuneApi = {
  list(filters: FortuneListFilters, page: number, pageSize = fortunePageSize) {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    })
    if (filters.level.trim()) params.set('level', filters.level.trim())
    if (filters.keyword.trim()) params.set('keyword', filters.keyword.trim())
    return request<FortuneListResponse>('GET', '/api/fortune/draws?' + params.toString())
  },
  draw(input: { subject: string; wish: string }) {
    return request<DrawFortuneResponse>('POST', '/api/fortune/draws', input)
  },
  remove(id: number) {
    return request<{ id: number }>('DELETE', '/api/fortune/draws/' + id)
  },
}

export const fortuneListQuery = (
  userId: number | undefined,
  filters: FortuneListFilters = initialFortuneFilters,
  page = 1,
) => ({
  queryKey: ['fortune', userId, filters, page] as const,
  queryFn: () => fortuneApi.list(filters, page),
  enabled: userId !== undefined,
})
