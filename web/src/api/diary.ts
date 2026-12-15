import { request, upload } from './http'
import type { DiaryEntry, Paper, Photo } from '../pages/diary/diaryStore'

export const diaryListQuery = (userId: number | undefined) => ({
  queryKey: ['diary', userId, 'all'] as const,
  queryFn: async () => (await diaryApi.list('all')).items.map(toDiaryEntry),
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
  list(scope: 'active' | 'deleted' | 'all') {
    return request<{ items: DiaryEntryDto[] }>('GET', `/api/diary/entries?scope=${scope}`)
  },
  detail(id: number) {
    return request<DiaryEntryDto>('GET', `/api/diary/entries/${id}`)
  },
  create(input: DiaryInput) {
    return request<DiaryEntryDto>('POST', '/api/diary/entries', input)
  },
  update(id: number, input: DiaryInput) {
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
