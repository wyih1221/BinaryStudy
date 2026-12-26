import type { AnswerRecord, Question, WrongItem } from '../data/types'
import { request } from './http'

export interface PracticeRound {
  id: string
  answers: Record<string, AnswerRecord>
}

export interface PracticeSnapshot {
  round: PracticeRound | null
  answers: Record<string, AnswerRecord>
  favorites: string[]
  wrong: WrongItem[]
}

export interface AnswerResult {
  ok: boolean
  addedToWrong: boolean
  removedFromWrong: boolean
}

export interface QuestionHistoryItem {
  pick: string
  ok: boolean | null
  at: number
  source: string
}

interface PracticeMutation {
  practice: PracticeSnapshot
  result: AnswerResult
}

export const practiceApi = {
  load: () => request<PracticeSnapshot>('GET', '/api/me/practice'),
  answer: (questionId: string, pick: string, submissionId: string, roundId?: string) =>
    request<PracticeMutation>('POST', '/api/answers', { questionId, pick, submissionId, roundId }),
  favorite: (questionId: string, saved: boolean) =>
    request<PracticeMutation>(saved ? 'POST' : 'DELETE', '/api/favorites/' + encodeURIComponent(questionId)),
  wrong: (questionId: string, saved: boolean) =>
    request<PracticeMutation>(saved ? 'PUT' : 'DELETE', '/api/wrongbook/' + encodeURIComponent(questionId)),
  questionHistory: (questionId: string) =>
    request<{ items: QuestionHistoryItem[] }>('GET', '/api/me/practice/questions/' + encodeURIComponent(questionId) + '/history'),
}


export async function loadQuestionCatalog(): Promise<Question[]> {
  const questions: Question[] = []
  for (let page = 1; ; page++) {
    const result = await request<{ items: Question[]; hasMore: boolean }>(
      'GET', `/api/questions?page=${page}&pageSize=100`,
    )
    questions.push(...result.items)
    if (!result.hasMore) return questions
  }
}
