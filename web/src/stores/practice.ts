import { useMemo } from 'react'
import { loadQuestionCatalog, practiceApi } from '../api/practice'
import type { AnswerResult, PracticeRound, PracticeSnapshot } from '../api/practice'
import { practicePapersApi } from '../api/practicePapers'
import { ApiError, USE_MOCK } from '../api/http'
import { questions as demoQuestions } from '../data/questions'
import { queryClient } from '../lib/queryClient'
import { useAuth } from './auth'
import { create } from 'zustand'
import type { AnswerRecord, Question, WrongItem, WrongSource } from '../data/types'

export const SINGLE_WRONG_SOURCE = { key: 'single', title: '单题练习' }

/**
 * 刷题记录：键沿用旧站的 bh.answers / bh.fav / bh.wrong，
 * 这样从 wenguo 带过来的演示数据能直接接着用。
 */
const KEY_ANSWERS = 'bh.answers'
const KEY_FAV = 'bh.fav'
const KEY_WRONG = 'bh.wrong'
const mockRoundKey = () => 'bh.practice.round.' + (useAuth.getState().user?.id ?? 'guest')

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 隐私模式忽略 */
  }
}

interface PracticeState extends PracticeSnapshot {
  answers: Record<string, AnswerRecord & { source?: WrongSource }>
  loadedToken: string | null
  questions: Question[]

  /** 选中即判分；返回是否从错题本移除（用于提示文案） */
  answerQuestion: (question: Question, pick: string, roundId?: string) => Promise<AnswerResult>
  /** 收藏 / 取消收藏；返回操作后是否为已收藏 */
  toggleFavorite: (questionId: string) => Promise<boolean>
  addWrong: (questionId: string) => Promise<void>
  /** 从错题本移除（不影响答题记录） */
  removeWrong: (questionId: string) => Promise<void>
  reset: () => void
}

export const usePracticeStore = create<PracticeState>((set, get) => ({
  loadedToken: null,
  round: USE_MOCK ? readJson<PracticeRound | null>(mockRoundKey(), null) : null,
  questions: USE_MOCK ? demoQuestions : [],
  answers: USE_MOCK ? readJson<PracticeState['answers']>(KEY_ANSWERS, {}) : {},
  favorites: USE_MOCK ? readJson<string[]>(KEY_FAV, []) : [],
  wrong: USE_MOCK ? readJson<WrongItem[]>(KEY_WRONG, []) : [],

  async answerQuestion(question, pick, roundId) {
    if (!USE_MOCK) {
      return queuePractice(async () => {
        const key = JSON.stringify([roundId, question.id])
        const retry = retrySubmissions.get(key)
        const submissionId = retry?.pick === pick ? retry.id : crypto.randomUUID()
        retrySubmissions.set(key, { pick, id: submissionId })
        const response = await practiceApi.answer(question.id, pick, submissionId, roundId)
        return { ...response, finish: () => {
          retrySubmissions.delete(key)
          void queryClient.invalidateQueries({ queryKey: ['stats-summary'] })
          void queryClient.invalidateQueries({ queryKey: ['leaderboard'] })
        } }
      })
    }
    const ok = pick === question.answer
    const round = get().round
    let source: WrongSource | undefined
    if (!ok && !roundId) source = SINGLE_WRONG_SOURCE
    if (!ok && roundId && roundId !== round?.id) {
      const { paper: { key, title } } = await practicePapersApi.get(roundId)
      source = { key, title }
    }
    const at = Date.now()
    const answers = { ...get().answers, [question.id]: { pick, ok, at, source } }
    const before = get().wrong
    const addedToWrong = !ok && useAuth.getState().user?.settings?.wrongbookAuto !== false
    const existing = before.find((w) => w.id === question.id)
    const wrong = before.filter((w) => w.id !== question.id)
    if (!ok && (addedToWrong || existing)) wrong.push({ id: question.id, at: existing?.at ?? at, pick, source })

    if (round && round.id === roundId) {
      const nextRound = { ...round, answers: { ...round.answers, [question.id]: { pick, ok, at } } }
      set({ round: nextRound })
      writeJson(mockRoundKey(), nextRound)
    }
    set({ answers, wrong })
    writeJson(KEY_ANSWERS, answers)
    writeJson(KEY_WRONG, wrong)

    return { ok, addedToWrong, removedFromWrong: ok && existing !== undefined }
  },

  async toggleFavorite(questionId) {
    if (!USE_MOCK) {
      return queuePractice(async () => {
        const saved = !get().favorites.includes(questionId)
        const { practice } = await practiceApi.favorite(questionId, saved)
        return { practice, result: saved }
      })
    }
    const current = get().favorites
    const has = current.includes(questionId)
    const favorites = has ? current.filter((id) => id !== questionId) : [...current, questionId]
    set({ favorites })
    writeJson(KEY_FAV, favorites)
    return !has
  },

  async addWrong(questionId) {
    if (!USE_MOCK) {
      await queuePractice(() => practiceApi.wrong(questionId, true))
      return
    }
    const wrong = get().wrong
    if (wrong.some((item) => item.id === questionId)) return
    const answer = get().answers[questionId]
    if (answer?.ok !== false) throw new Error('只能收录最近一次答错的题目')
    const next = [...wrong, { id: questionId, at: Date.now(), pick: answer.pick, source: answer.source }]
    set({ wrong: next })
    writeJson(KEY_WRONG, next)
  },

  async removeWrong(questionId) {
    if (!USE_MOCK) {
      await queuePractice(() => practiceApi.wrong(questionId, false))
      return
    }
    const wrong = get().wrong.filter((w) => w.id !== questionId)
    set({ wrong })
    writeJson(KEY_WRONG, wrong)
  },

  reset() {
    if (!USE_MOCK) return
    set({ answers: {}, favorites: [], wrong: [], round: null })
    writeJson(mockRoundKey(), null)
    writeJson(KEY_ANSWERS, {})
    writeJson(KEY_FAV, [])
    writeJson(KEY_WRONG, [])
  },
}))

const retrySubmissions = new Map<string, { pick: string; id: string }>()
let pendingPracticeWrite: Promise<unknown> = Promise.resolve()
let pendingPracticeLoad: { token: string; promise: Promise<void> } | undefined

useAuth.subscribe((state, previous) => {
  if (state.token === previous.token) return
  if (USE_MOCK) {
    usePracticeStore.setState({ round: readJson<PracticeRound | null>(mockRoundKey(), null) })
  } else {
    retrySubmissions.clear()
    usePracticeStore.setState({ loadedToken: null, questions: [], answers: {}, favorites: [], wrong: [], round: null })
  }
})

function checkPracticeSession(token: string | null) {
  if (!token || useAuth.getState().token !== token) throw new Error('登录状态已变化')
}

function handlePracticeError(token: string | null, error: unknown): never {
  if (error instanceof ApiError && error.code === 40102 && useAuth.getState().token === token) {
    useAuth.getState().logout()
  }
  throw error
}

export async function submitPracticePaper(id: string) {
  const previous = USE_MOCK ? await practicePapersApi.get(id) : undefined
  const result = await practicePapersApi.submit(id)
  if (previous && !previous.submitted && previous.paper.settings?.gradingMode === 'after_submit') {
    const { questions, answerQuestion } = usePracticeStore.getState()
    for (const question of questions) {
      const answer = result.answers[question.id]
      if (answer) await answerQuestion(question, answer.pick, id)
    }
  }
  return result
}

export function loadPractice(token: string) {
  if (pendingPracticeLoad?.token === token) return pendingPracticeLoad.promise

  // Publish practice data in the same order as mutations. A slow catalog must never replay an old snapshot.
  const promise = Promise.all([loadPracticeSnapshot(), loadQuestionCatalog()]).then(([, questions]) => {
    checkPracticeSession(token)
    usePracticeStore.setState({ questions, loadedToken: token })
  }).catch((error: unknown) => {
    handlePracticeError(token, error)
  }).finally(() => {
    if (pendingPracticeLoad?.promise === promise) pendingPracticeLoad = undefined
  })

  pendingPracticeLoad = { token, promise }
  return promise
}

export function loadPracticeSnapshot() {
  return queuePractice(async () => ({ practice: await practiceApi.load(), result: undefined }))
}

function queuePractice<T>(action: () => Promise<{ practice: PracticeSnapshot; result: T; finish?: () => void }>) {
  const token = useAuth.getState().token
  const next = pendingPracticeWrite.then(async () => {
    checkPracticeSession(token)
    try {
      const { practice, result, finish } = await action()
      checkPracticeSession(token)
      finish?.()
      usePracticeStore.setState(practice)
      return result
    } catch (error) {
      return handlePracticeError(token, error)
    }
  })
  pendingPracticeWrite = next.catch(() => undefined)
  return next
}

export function questionsWithHistory({ questions, answers, wrong, favorites }: Pick<PracticeState, 'questions' | 'answers' | 'wrong' | 'favorites'>) {
  const listed = new Set(questions.map((question) => question.id))
  const historical = new Set([...Object.keys(answers), ...wrong.map((item) => item.id), ...favorites])
  return [
    ...questions,
    ...demoQuestions.filter((question) => !listed.has(question.id) && historical.has(question.id)),
  ]
}

export function useQuestionsWithHistory() {
  const questions = usePracticeStore((state) => state.questions)
  const answers = usePracticeStore((state) => state.answers)
  const wrong = usePracticeStore((state) => state.wrong)
  const favorites = usePracticeStore((state) => state.favorites)
  return useMemo(() => questionsWithHistory({ questions, answers, wrong, favorites }), [questions, answers, wrong, favorites])
}

/** 一组题目的练习进度 */
export function summarize(list: Question[], answers: Record<string, AnswerRecord>) {
  const done = list.filter((q) => answers[q.id]).length
  const ok = list.filter((q) => answers[q.id]?.ok).length
  const graded = list.filter((q) => answers[q.id]?.ok != null).length
  return { done, ok, total: list.length, rate: graded ? Math.round((ok / graded) * 100) : null }
}
