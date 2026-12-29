import { request } from './http'

export const MINDMAP_SUBJECTS = ['数据结构', '计算机组成原理', '操作系统', '计算机网络', '自定义'] as const
export type MindMapSubject = (typeof MINDMAP_SUBJECTS)[number] | string

export interface MindMapSummary {
  id: number
  isOfficial: boolean
  subject: string
  chapter: string
  title: string
  tags: string[]
  nodeCount: number
  updatedAt: string
}

export interface MindMapDetail {
  id: number
  isOfficial: boolean
  subject: string
  chapter: string
  title: string
  tags: string[]
  data: string
  createdAt: string
  updatedAt: string
}

export interface MindMapInput {
  expectedUpdatedAt?: string
  title: string
  subject: string
  chapter?: string
  tags?: string[]
  data?: string
  sourceId?: number
}

export const mindMapApi = {
  list(filters?: { scope?: 'all' | 'official' | 'mine'; subject?: string; keyword?: string }) {
    const params = new URLSearchParams()
    if (filters?.scope) params.set('scope', filters.scope)
    if (filters?.subject) params.set('subject', filters.subject)
    if (filters?.keyword?.trim()) params.set('keyword', filters.keyword.trim())
    const query = params.toString()
    return request<{ items: MindMapSummary[] }>('GET', '/api/mind-maps' + (query ? `?${query}` : ''))
  },
  detail(id: number) {
    return request<{ item: MindMapDetail }>('GET', `/api/mind-maps/${id}`)
  },
  create(input: MindMapInput) {
    return request<{ item: MindMapDetail }>('POST', '/api/mind-maps', input)
  },
  update(id: number, input: MindMapInput) {
    return request<{ item: MindMapDetail }>('PUT', `/api/mind-maps/${id}`, input)
  },
  remove(id: number, expectedUpdatedAt?: string) {
    const version = expectedUpdatedAt === undefined ? '' : '?' + new URLSearchParams({ expectedUpdatedAt })
    return request<{ id: number }>('DELETE', `/api/mind-maps/${id}${version}`)
  },
}

export const mindMapListQuery = (userId: number | undefined) => ({
  queryKey: ['mind-maps', userId] as const,
  queryFn: async () => (await mindMapApi.list()).items,
  enabled: userId !== undefined,
})

export const mindMapDetailQuery = (userId: number | undefined, id: number | null) => ({
  queryKey: ['mind-map', userId, id] as const,
  queryFn: async () => (await mindMapApi.detail(id!)).item,
  enabled: userId !== undefined && id !== null,
})
