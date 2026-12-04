import { useAuth } from './auth'
import { create } from 'zustand'
import type { AnswerRecord, Question, WrongItem } from '../data/types'

/**
 * 刷题记录：键沿用旧站的 bh.answers / bh.fav / bh.wrong，
 * 这样从 wenguo 带过来的演示数据能直接接着用。
 */
const KEY_ANSWERS = 'bh.answers'
const KEY_FAV = 'bh.fav'
const KEY_WRONG = 'bh.wrong'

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

interface PracticeState {
  answers: Record<string, AnswerRecord>
  favorites: string[]
  wrong: WrongItem[]

  /** 选中即判分；返回是否从错题本移除（用于提示文案） */
  answerQuestion: (question: Question, pick: string) => { ok: boolean; removedFromWrong: boolean; addedToWrong: boolean }
  /** 收藏 / 取消收藏；返回操作后是否为已收藏 */
  toggleFavorite: (questionId: string) => boolean
  /** 从错题本移除（不影响答题记录） */
  addWrong: (questionId: string, pick: string) => void
  removeWrong: (questionId: string) => void
  reset: () => void
}

export const usePracticeStore = create<PracticeState>((set, get) => ({
  answers: readJson<Record<string, AnswerRecord>>(KEY_ANSWERS, {}),
  favorites: readJson<string[]>(KEY_FAV, []),
  wrong: readJson<WrongItem[]>(KEY_WRONG, []),

  answerQuestion(question, pick) {
    const ok = pick === question.answer
    const answers = {
      ...get().answers,
      [question.id]: { pick, ok, at: Date.now() },
    }

    const before = get().wrong
    const rest = before.filter((w) => w.id !== question.id)
    const addedToWrong = !ok && useAuth.getState().user?.settings?.wrongbookAuto !== false
    const wrong = ok ? rest : addedToWrong ? [...rest, { id: question.id, at: Date.now(), pick }] : before

    set({ answers, wrong })
    writeJson(KEY_ANSWERS, answers)
    writeJson(KEY_WRONG, wrong)

    return { ok, addedToWrong, removedFromWrong: ok && rest.length !== before.length }
  },

  toggleFavorite(questionId) {
    const current = get().favorites
    const has = current.includes(questionId)
    const favorites = has ? current.filter((id) => id !== questionId) : [...current, questionId]
    set({ favorites })
    writeJson(KEY_FAV, favorites)
    return !has
  },

  addWrong(questionId, pick) {
    const wrong = get().wrong
    if (wrong.some((item) => item.id === questionId)) return
    const next = [...wrong, { id: questionId, at: Date.now(), pick }]
    set({ wrong: next })
    writeJson(KEY_WRONG, next)
  },

  removeWrong(questionId) {
    const wrong = get().wrong.filter((w) => w.id !== questionId)
    set({ wrong })
    writeJson(KEY_WRONG, wrong)
  },

  reset() {
    set({ answers: {}, favorites: [], wrong: [] })
    writeJson(KEY_ANSWERS, {})
    writeJson(KEY_FAV, [])
    writeJson(KEY_WRONG, [])
  },
}))

/** 一组题目的练习进度 */
export function summarize(list: Question[], answers: Record<string, AnswerRecord>) {
  const done = list.filter((q) => answers[q.id]).length
  const ok = list.filter((q) => answers[q.id]?.ok).length
  return { done, ok, total: list.length, rate: done ? Math.round((ok / done) * 100) : 0 }
}
