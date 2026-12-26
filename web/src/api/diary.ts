import { request, upload } from './http'
import { getToken } from '../lib/token'
import type { DiaryEntry, Paper, Photo } from '../pages/diary/diaryStore'

export type DiaryIndexItem = { at: number; date: string; tags: string[]; deleted: boolean }
export type DiaryCard = Pick<DiaryEntry, 'at' | 'title' | 'paper' | 'paperColor' | 'mood'> & { excerpt: string }

export const diaryIndexQuery = (userId: number | undefined) => ({
  queryKey: ['diary', userId, 'index'] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    request<DiaryIndexItem[]>('GET', '/api/diary/index', undefined, { signal }),
  enabled: userId !== undefined,
})

export const diaryListQuery = (userId: number | undefined) => ({
  queryKey: ['diary', userId, 'all'] as const,
  queryFn: async ({ signal }: { signal: AbortSignal }) => (await diaryApi.list('all', signal)).items.map(toDiaryEntry),
  enabled: userId !== undefined,
})

export const diaryDetailQuery = (userId: number | undefined, id: number) => ({
  queryKey: ['diary', userId, 'detail', id] as const,
  queryFn: () => diaryApi.detail(id),
  enabled: userId !== undefined && Number.isFinite(id),
})

export interface DiaryEntryDto {
  id: number
  title: string
  body: string
  date: string
  time?: string
  paper: string
  paperColor: string
  mood: string
  tags: string[]
  photos: Photo[]
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface DiaryInput {
  title: string
  body: string
  date: string
  time?: string
  paper: Paper
  paperColor: string
  mood: string
  tags: string[]
  photos: Array<Pick<Photo, 'id' | 'name' | 'width' | 'ratio' | 'inline' | 'style'>>
}

export function photoUrl(id: string) {
  return `/api/diary/photos/${id}`
}

export function toDiaryEntry(dto: DiaryEntryDto): DiaryEntry {
  return {
    at: dto.id,
    title: dto.title,
    body: dto.body,
    date: dto.date,
    time: dto.time,
    paper: dto.paper as Paper,
    paperColor: dto.paperColor || undefined,
    mood: dto.mood,
    tags: dto.tags,
    deleted: Boolean(dto.deletedAt),
    createdAt: dto.createdAt,
    photos: dto.photos.map((photo) => ({ ...photo, url: photoUrl(photo.id) })),
  }
}

export const diaryApi = {
  cards(ids: number[], signal: AbortSignal) {
    return request<DiaryCard[]>('GET', '/api/diary/cards?ids=' + ids.join(','), undefined, { signal })
  },
  matches(keyword: string, signal: AbortSignal) {
    return request<number[]>('GET', '/api/diary/matches?q=' + encodeURIComponent(keyword), undefined, { signal })
  },
  async list(scope: 'active' | 'deleted' | 'all', signal?: AbortSignal) {
    const token = getToken()
    const items = new Map<number, DiaryEntryDto>()
    const params = new URLSearchParams({ scope, limit: '100' })
    for (;;) {
      const page = await request<{ items: DiaryEntryDto[]; nextCursor: string }>('GET', '/api/diary/entries?' + params, undefined, { signal })
      if (token !== getToken()) throw new Error('登录状态已变化')
      for (const item of page.items) items.set(item.id, item)
      if (!page.nextCursor) return { items: Array.from(items.values()) }
      if (page.nextCursor === params.get('cursor')) throw new Error('笔记分页位置重复，请重试')
      params.set('cursor', page.nextCursor)
    }
  },
  detail(id: number) {
    return request<DiaryEntryDto>('GET', `/api/diary/entries/${id}`)
  },
  create(input: DiaryInput) {
    return request<DiaryEntryDto>('POST', '/api/diary/entries', input)
  },
  update(id: number, input: DiaryInput & { baseUpdatedAt: string | undefined }) {
    return request<DiaryEntryDto>('PATCH', `/api/diary/entries/${id}`, input)
  },
  remove(id: number) {
    return request<{ id: number }>('DELETE', `/api/diary/entries/${id}`)
  },
  restore(id: number) {
    return request<DiaryEntryDto>('POST', `/api/diary/entries/${id}/restore`)
  },
  purge(id: number) {
    return request<{ id: number }>('DELETE', `/api/diary/entries/${id}?permanent=1`)
  },
  uploadPhoto(file: Blob, id?: string) {
    const form = new FormData()
    if (id) form.set('id', id)
    form.set('file', file, 'photo.webp')
    return upload<{ id: string; url: string }>('/api/diary/photos', form)
  },
}
