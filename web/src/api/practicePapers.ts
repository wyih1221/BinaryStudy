import { questions } from '../data/questions'
import type { AnswerRecord } from '../data/types'
import { useAuth } from '../stores/auth'
import { practiceAttemptPath } from '../lib/studyRoutes'
import { request, USE_MOCK } from './http'

export type GradingMode = 'instant' | 'after_submit'

export interface PracticePaperSection {
  id: string
  title: string
  questionIds: string[]
}

export interface PracticePaperSettings {
  description?: string
  tags?: string[]
  passPercent?: number
  defaultPoints?: number
  points?: Record<string, number>
  sections?: PracticePaperSection[]
  shuffleQuestions?: boolean
  shuffleOptions?: boolean
  gradingMode?: GradingMode
  showQuestionTags?: boolean
}

export interface PracticePaper {
  key: string
  title: string
  count: number
  timeLimitMinutes: number | null
  editable: boolean
  settings?: PracticePaperSettings | null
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
  deadlineAt: number | null
  answers: Record<string, AnswerRecord>
  written?: Record<string, PracticeWrittenAnswer>
}

export interface PracticeWrittenGrade {
  model: string
  parts: { number: number; feedback: string; score?: number; maxScore?: number }[]
}

export interface PracticeWrittenAnswer {
  parts: string[]
  grade?: PracticeWrittenGrade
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
  timeLimitMinutes?: number | null
  settings?: PracticePaperSettings | null
}

export interface PracticePaperDetail extends PracticePaper {
  questionIds: string[]
}

interface PaperUpdate {
  title?: string
  questionIds?: string[]
  count?: number
  timeLimitMinutes?: number | null
  settings?: PracticePaperSettings | null
}

type DemoPaper = Omit<PracticePaper, 'editable' | 'timeLimitMinutes'> & {
  timeLimitMinutes?: number | null
  questionIds: string[]
}

interface DemoPapers {
  mine: DemoPaper[]
  attempts: Array<Omit<PracticeAttempt, 'deadlineAt' | 'paper'> & {
    paper: Omit<DemoPaper, 'questionIds'>
    startedAt: number
    submittedAt: number | null
    resultDeleted?: boolean
  }>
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
    all: { key: 'all', title: '全部题目', count: questions.length, questionIds: questions.map((q) => q.id), timeLimitMinutes: null, editable: false },
    years: years.map((year) => {
      const items = questions.filter((q) => q.year === year).sort((a, b) =>
        (a.number ?? Infinity) - (b.number ?? Infinity))
      return {
        key: `year-${year}`,
        title: `${year} 年真题${items.every((q) => q.type === '单选题') ? ' · 选择题' : ''}`,
        count: items.length,
        questionIds: items.map((q) => q.id),
        timeLimitMinutes: null,
        editable: false,
      }
    }),
  }
}

function demoAttempt(data: DemoPapers, id: string) {
  const attempt = data.attempts.find((item) => item.id === id)
  if (!attempt || attempt.resultDeleted) throw new Error('练习轮次不存在')
  return attempt
}

const papersPath = '/api/practice/papers'
const attemptPath = (id: string) => '/api/practice/attempts/' + encodeURIComponent(id)
const writtenPath = (id: string, questionId: string) => `${attemptPath(id)}/written/${encodeURIComponent(questionId)}`

export const practicePapersApi = {
  async list(): Promise<PracticePapers> {
    if (!USE_MOCK) return request('GET', papersPath)
    const { mine, attempts } = loadDemo()
    return {
      ...demoSystemPapers(),
      mine: mine.map((paper) => ({
        ...paper,
        timeLimitMinutes: paper.timeLimitMinutes ?? null,
        editable: !attempts.some((attempt) => attempt.paper.key === paper.key),
      })),
      attempts: attempts.filter((attempt) => !attempt.resultDeleted).map(({ id, paper, answers, startedAt, submittedAt }) => ({
        id, paperKey: paper.key, count: paper.count, startedAt, submittedAt,
        done: Object.keys(answers).length,
        correct: Object.values(answers).filter((answer) => answer.ok).length,
      })),
    }
  },
  async getPaper(key: string): Promise<PracticePaperDetail> {
    if (!USE_MOCK) return request('GET', `${papersPath}/${encodeURIComponent(key)}`)
    const { mine, attempts } = loadDemo()
    const paper = mine.find((item) => item.key === key)
    if (!paper) throw new Error('资源不存在')
    return {
      ...paper,
      timeLimitMinutes: paper.timeLimitMinutes ?? null,
      editable: !attempts.some((attempt) => attempt.paper.key === key),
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
    const paper: DemoPaper = {
      key: `mine-${crypto.randomUUID()}`,
      title: input.title,
      count: ids.length,
      questionIds: ids,
      timeLimitMinutes: input.timeLimitMinutes ?? null,
      ...(input.settings ? { settings: input.settings } : {}),
    }
    data.mine.unshift(paper)
    saveDemo(data)
    return { ...paper, timeLimitMinutes: paper.timeLimitMinutes ?? null, editable: true }
  },
  async update(key: string, input: PaperUpdate): Promise<PracticePaper> {
    if (!USE_MOCK) return request('PATCH', `${papersPath}/${encodeURIComponent(key)}`, input)
    const data = loadDemo()
    const paper = data.mine.find((item) => item.key === key)
    if (!paper) throw new Error('资源不存在')
    if (data.attempts.some((attempt) => attempt.paper.key === key)) throw new Error('此试卷已有练习记录，无法编辑')
    const { title, questionIds, count, timeLimitMinutes, settings } = input
    if (title !== undefined) paper.title = title.trim()
    if (questionIds !== undefined) {
      paper.questionIds = [...questionIds]
      paper.count = questionIds.length
    } else if (count !== undefined) {
      const maxCount = Math.max(paper.count, questions.length)
      if (!Number.isInteger(count) || count < 1 || count > maxCount) throw new Error(`题目数量必须为 1 至 ${maxCount} 的整数`)
      const existing = new Set(paper.questionIds)
      const extra = count > existing.size ? questions.filter((question) => !existing.has(question.id)).map((question) => question.id) : []
      paper.questionIds = [...paper.questionIds, ...extra].slice(0, count)
      paper.count = count
    }
    if (timeLimitMinutes !== undefined) {
      if (timeLimitMinutes !== null && (!Number.isInteger(timeLimitMinutes) || timeLimitMinutes < 1 || timeLimitMinutes > 300)) {
        throw new Error('限时分钟数必须为 1 至 300 的整数')
      }
      paper.timeLimitMinutes = timeLimitMinutes
    }
    if (settings !== undefined) {
      paper.settings = settings
    }
    saveDemo(data)
    return { ...paper, timeLimitMinutes: paper.timeLimitMinutes ?? null, editable: true }
  },
  async duplicate(key: string): Promise<PracticePaper> {
    if (!USE_MOCK) return request('POST', `${papersPath}/${encodeURIComponent(key)}/duplicate`)
    const data = loadDemo()
    const source = data.mine.find((item) => item.key === key)
    if (!source) throw new Error('资源不存在')
    const suffix = '（副本）'
    const base = source.title.trim().slice(0, 100 - suffix.length)
    const copy: DemoPaper = {
      ...source,
      key: `mine-${crypto.randomUUID()}`,
      title: base + suffix,
      questionIds: [...source.questionIds],
      settings: source.settings ? structuredClone(source.settings) : undefined,
    }
    data.mine.unshift(copy)
    saveDemo(data)
    return { ...copy, timeLimitMinutes: copy.timeLimitMinutes ?? null, editable: true }
  },
  async remove(key: string): Promise<void> {
    if (!USE_MOCK) return request('DELETE', `${papersPath}/${encodeURIComponent(key)}`)
    const data = loadDemo()
    const next = data.mine.filter((item) => item.key !== key)
    if (next.length === data.mine.length) throw new Error('资源不存在')
    data.mine = next
    saveDemo(data)
  },
  async start(key: string): Promise<{ id: string }> {
    if (!USE_MOCK) return request('POST', `${papersPath}/${encodeURIComponent(key)}/attempts`)
    const data = loadDemo()
    const active = data.attempts.find((item) => item.paper.key === key && !item.submitted)
    if (active) return { id: active.id }
    const { all, years } = demoSystemPapers()
    const source = [all, ...years, ...data.mine].find((item) => item.key === key)
    if (!source?.count) throw new Error('这套试卷暂无题目')
    const { questionIds, ...paper } = source as { questionIds: string[] } & PracticePaper
    const attemptIDs = [...questionIds]
    if (paper.settings?.shuffleQuestions && attemptIDs.length > 1) {
      for (let i = attemptIDs.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[attemptIDs[i], attemptIDs[j]] = [attemptIDs[j], attemptIDs[i]]
      }
    }
    const id = crypto.randomUUID()
    data.attempts.unshift({
      id, paper, questionIds: attemptIDs, position: 0, submitted: false, answers: {}, startedAt: Date.now(), submittedAt: null,
    })
    saveDemo(data)
    return { id }
  },
  async get(id: string): Promise<PracticeAttempt> {
    if (!USE_MOCK) return request('GET', attemptPath(id))
    const attempt = demoAttempt(loadDemo(), id)
    const timeLimitMinutes = attempt.paper.timeLimitMinutes ?? null
    return {
      ...attempt,
      paper: { ...attempt.paper, timeLimitMinutes, editable: false },
      deadlineAt: timeLimitMinutes === null ? null : attempt.startedAt + timeLimitMinutes * 60_000,
    }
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
  saveWritten(id: string, questionId: string, parts: string[]) {
    return request<PracticeWrittenAnswer | null>('PUT', writtenPath(id, questionId), { parts })
  },
  gradeWritten(id: string, questionId: string) {
    return request<PracticeWrittenGrade>('POST', writtenPath(id, questionId) + '/grade')
  },
  async removeResult(id: string): Promise<void> {
    if (!USE_MOCK) return request('DELETE', attemptPath(id))
    const data = loadDemo()
    const attempt = demoAttempt(data, id)
    if (!attempt.submitted) throw new Error('本轮尚未交卷')
    attempt.resultDeleted = true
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
