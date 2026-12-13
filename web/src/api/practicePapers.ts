import { questions } from '../data/questions'
import type { AnswerRecord } from '../data/types'
import { useAuth } from '../stores/auth'
import { practiceAttemptPath } from '../lib/studyRoutes'
import { request, USE_MOCK } from './http'

export interface PracticePaper {
  key: string
  title: string
  count: number
}

export interface PracticeAttemptSummary {
  id: string
  paperKey: string
  count: number
  startedAt: number
  submittedAt: number | null
  done: number
  correct: number
}

export interface PracticeAttempt {
  id: string
  paper: PracticePaper
  questionIds: string[]
  position: number
  submitted: boolean
  answers: Record<string, AnswerRecord>
}

interface PracticePapers {
  all: PracticePaper
  years: PracticePaper[]
  mine: PracticePaper[]
  attempts: PracticeAttemptSummary[]
}

interface PaperInput {
  title: string
  questionIds: string[]
  randomCount?: number
}

interface DemoPapers {
  mine: Array<PracticePaper & { questionIds: string[] }>
  attempts: Array<PracticeAttempt & { startedAt: number; submittedAt: number | null }>
}

function demoKey() {
  return 'bh.practice.papers.' + useAuth.getState().user?.id
}

function loadDemo(): DemoPapers {
  const saved = localStorage.getItem(demoKey())
  return saved ? JSON.parse(saved) : { mine: [], attempts: [] }
}

function saveDemo(data: DemoPapers) {
  localStorage.setItem(demoKey(), JSON.stringify(data))
}

function demoSystemPapers() {
  const years = [...new Set(questions.flatMap((q) => q.year === undefined ? [] : [q.year]))].sort((a, b) => b - a)
  return {
    all: { key: 'all', title: '全部题目', count: questions.length, questionIds: questions.map((q) => q.id) },
    years: years.map((year) => {
      const items = questions.filter((q) => q.year === year).sort((a, b) =>
        (a.number ?? Infinity) - (b.number ?? Infinity))
      return {
        key: `year-${year}`,
        title: `${year} 年真题${items.every((q) => q.type === '单选题') ? ' · 选择题' : ''}`,
        count: items.length,
        questionIds: items.map((q) => q.id),
      }
    }),
  }
}

function demoAttempt(data: DemoPapers, id: string) {
  const attempt = data.attempts.find((item) => item.id === id)
  if (!attempt) throw new Error('练习轮次不存在')
  return attempt
}

const papersPath = '/api/practice/papers'
const attemptPath = (id: string) => '/api/practice/attempts/' + encodeURIComponent(id)

export const practicePapersApi = {
  async list(): Promise<PracticePapers> {
    if (!USE_MOCK) return request('GET', papersPath)
    const { mine, attempts } = loadDemo()
    return {
      ...demoSystemPapers(),
      mine,
      attempts: attempts.map(({ id, paper, answers, startedAt, submittedAt }) => ({
        id, paperKey: paper.key, count: paper.count, startedAt, submittedAt,
        done: Object.keys(answers).length,
        correct: Object.values(answers).filter((answer) => answer.ok).length,
      })),
    }
  },
  async create(input: PaperInput): Promise<PracticePaper> {
    if (!USE_MOCK) return request('POST', papersPath, input)
    const data = loadDemo()
    const ids = [...input.questionIds]
    if (input.randomCount !== undefined) {
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        const id = ids[i]
        ids[i] = ids[j]
        ids[j] = id
      }
      ids.length = input.randomCount
    }
    const paper = { key: `mine-${crypto.randomUUID()}`, title: input.title, count: ids.length, questionIds: ids }
    data.mine.unshift(paper)
    saveDemo(data)
    return paper
  },
  async start(key: string): Promise<{ id: string }> {
    if (!USE_MOCK) return request('POST', `${papersPath}/${encodeURIComponent(key)}/attempts`)
    const data = loadDemo()
    const active = data.attempts.find((item) => item.paper.key === key && !item.submitted)
    if (active) return { id: active.id }
    const { all, years } = demoSystemPapers()
    const source = [all, ...years, ...data.mine].find((item) => item.key === key)
    if (!source?.count) throw new Error('这套试卷暂无题目')
    const { questionIds, ...paper } = source
    const id = crypto.randomUUID()
    data.attempts.unshift({
      id, paper, questionIds, position: 0, submitted: false, answers: {}, startedAt: Date.now(), submittedAt: null,
    })
    saveDemo(data)
    return { id }
  },
  async get(id: string): Promise<PracticeAttempt> {
    if (!USE_MOCK) return request('GET', attemptPath(id))
    return demoAttempt(loadDemo(), id)
  },
  async move(id: string, position: number): Promise<void> {
    if (!USE_MOCK) return request('PATCH', attemptPath(id), { position })
    const data = loadDemo()
    demoAttempt(data, id).position = position
    saveDemo(data)
  },
  async submit(id: string): Promise<void> {
    if (!USE_MOCK) return request('POST', attemptPath(id) + '/submit')
    const data = loadDemo()
    const attempt = demoAttempt(data, id)
    attempt.submitted = true
    attempt.submittedAt = attempt.submittedAt ?? Date.now()
    saveDemo(data)
  },
  async removeResult(id: string): Promise<void> {
    if (!USE_MOCK) return request('DELETE', attemptPath(id))
    const data = loadDemo()
    const attempt = demoAttempt(data, id)
    if (!attempt.submitted) throw new Error('本轮尚未交卷')
    data.attempts = data.attempts.filter((item) => item.id !== id)
    saveDemo(data)
  },
}

export function saveDemoPracticeAnswer(id: string, questionId: string, answer: AnswerRecord) {
  if (!USE_MOCK) return
  const data = loadDemo()
  demoAttempt(data, id).answers[questionId] = answer
  saveDemo(data)
}

export const practiceAttemptUrl = practiceAttemptPath
export const practicePapersKey = ['practice-papers']
