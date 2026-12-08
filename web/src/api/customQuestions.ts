import { request } from './http'

export const customQuestionTypes = {
  choice: '单选题',
  judge: '判断题',
  comprehensive: '综合题',
}

export const customSubjects = ['数据结构', '计算机组成原理', '操作系统', '计算机网络'] as const
export type CustomQuestionType = keyof typeof customQuestionTypes

export interface CustomQuestionInput {
  type: CustomQuestionType
  subject: string
  chapter: string
  difficulty: number
  stem: string
  topics: string[]
  options?: Array<{ key: string; text: string }>
  answer?: string
  referenceAnswer?: string
  scorePoints?: string[]
  analysis: string
  source?: string
}

export interface CustomQuestion extends CustomQuestionInput {
  id: number
  createdAt: string
  updatedAt: string
}

export interface CustomQuestionFilters {
  keyword: string
  subject: string
  chapter: string
  type: string
  difficulty: string
  topic: string
  sort: 'newest' | 'oldest'
}

export const customQuestionPageSize = 10

export const initialCustomQuestionFilters: CustomQuestionFilters = {
  keyword: '', subject: '', chapter: '', type: '', difficulty: '', topic: '', sort: 'newest',
}

export const customQuestionListQuery = (
  userId: number | undefined,
  filters: CustomQuestionFilters = initialCustomQuestionFilters,
  page = 1,
) => ({
  queryKey: ['custom-questions', userId, filters, page] as const,
  queryFn: () => customQuestionApi.list(filters, page),
})

export const customQuestionApi = {
  list(filters: CustomQuestionFilters, page: number) {
    const params = new URLSearchParams({ page: String(page), pageSize: String(customQuestionPageSize) })
    for (const [key, value] of Object.entries(filters)) {
      if (value.trim()) params.set(key, value.trim())
    }
    return request<{ items: CustomQuestion[]; total: number; hasMore: boolean }>(
      'GET', '/api/me/questions?' + params.toString(),
    )
  },
  detail: (id: number) => request<CustomQuestion>('GET', '/api/me/questions/' + id),
  create: (input: CustomQuestionInput) => request<CustomQuestion>('POST', '/api/questions', input),
  update: (id: number, input: CustomQuestionInput) => request<CustomQuestion>('PATCH', '/api/questions/' + id, input),
  remove: (id: number) => request<null>('DELETE', '/api/questions/' + id),
}
