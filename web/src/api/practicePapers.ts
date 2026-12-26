import { questions } from '../data/questions'
import type { AnswerRecord, Question } from '../data/types'
import { useAuth } from '../stores/auth'
import { ApiError, request, USE_MOCK } from './http'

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
  provideAnalysis?: boolean
  autoExpandAnalysis?: boolean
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
  round: number
  count: number
  startedAt: number
  submittedAt: number | null
  done: number
  choiceDone: number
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
  score?: number
  maxScore?: number
  scale?: 'original' | 'percentage'
  parts: { number: number; feedback: string; score?: number; maxScore?: number }[]
}

export interface PracticeWrittenAnswer {
  parts: string[]
  grade?: PracticeWrittenGrade
}

interface PracticePapers {
  all: PracticePaper
  years: PracticePaper[]
  mixedAll?: PracticePaper
  mixedYears: PracticePaper[]
  comprehensiveAll: PracticePaper
  comprehensiveYears: PracticePaper[]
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
  lastPaperNumber?: number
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
  const choices = questions.filter((question) => question.type !== '综合题')
  const written = questions.filter((question) => question.type === '综合题')
  function demoPaper(key: string, title: string, items: typeof questions) {
    return { key, title, count: items.length, questionIds: items.map((question) => question.id), timeLimitMinutes: null, editable: false }
  }
  function byYear(items: typeof questions, prefix: string, label?: string) {
    return years.map((year) => demoPaper(`${prefix}year-${year}`, `${year} 年真题${label ? ` · ${label}` : ''}`,
      items.filter((question) => question.year === year).sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity))))
      .filter((paper) => paper.count > 0)
  }
  return {
    all: demoPaper('all', '全部题目', choices),
    years: byYear(choices, '', '选择题'),
    mixedAll: demoPaper('mixed-all', '全部题目', questions),
    mixedYears: byYear(questions, 'mixed-'),
    comprehensiveAll: demoPaper('comprehensive-all', '全部综合题', written),
    comprehensiveYears: byYear(written, 'comprehensive-', '综合题'),
  }
}

function nextDemoPaperKey(data: DemoPapers) {
  data.lastPaperNumber = (data.lastPaperNumber ?? 0) + 1
  return `mine-${data.lastPaperNumber}`
}

function demoAttempt(data: DemoPapers, id: string) {
  const attempt = data.attempts.find((item) => item.id === id)
  if (!attempt || attempt.resultDeleted) throw new Error('练习轮次不存在')
  return attempt
}

const papersPath = '/api/practice/papers'
const attemptPath = (id: string) => '/api/practice/attempts/' + encodeURIComponent(id)
const writtenPath = (id: string, questionId: string) => `${attemptPath(id)}/written/${encodeURIComponent(questionId)}`
const pendingWrittenGrades = new Map<string, Promise<PracticeWrittenGrade>>()

function paperTitle({ key, title }: Pick<PracticePaper, 'key' | 'title'>) {
  return key.startsWith('mixed-year-') ? title.replace(/ · 全部$/, '') : title
}

export const practicePapersApi = {
  async list(): Promise<PracticePapers> {
    if (!USE_MOCK) {
      const papers = await request<PracticePapers>('GET', papersPath)
      return { ...papers, mixedYears: papers.mixedYears.map((paper) => ({ ...paper, title: paperTitle(paper) })) }
    }
    const { mine, attempts } = loadDemo()
    const rounds = new Map<string, number>()
    const history = attempts.slice().reverse().map(({ id, paper, answers, written, startedAt, submittedAt, resultDeleted }) => {
      const round = (rounds.get(paper.key) ?? 0) + 1
      rounds.set(paper.key, round)
      return {
        id, paperKey: paper.key, round, count: paper.count, startedAt, submittedAt, resultDeleted,
        done: Object.keys(answers).length + Object.keys(written ?? {}).length,
        choiceDone: Object.keys(answers).length,
        correct: submittedAt === null && paper.settings?.gradingMode === 'after_submit'
          ? 0 : Object.values(answers).filter((answer) => answer.ok).length,
      }
    })
    return {
      ...demoSystemPapers(),
      mine: mine.map((paper) => ({
        ...paper,
        timeLimitMinutes: paper.timeLimitMinutes ?? null,
        editable: !attempts.some((attempt) => attempt.paper.key === paper.key && !attempt.resultDeleted),
      })),
      attempts: history.reverse().filter((attempt) => !attempt.resultDeleted),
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
      editable: !attempts.some((attempt) => attempt.paper.key === key && !attempt.resultDeleted),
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
      key: nextDemoPaperKey(data),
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
    if (data.attempts.some((attempt) => attempt.paper.key === key && !attempt.resultDeleted)) throw new Error('此试卷已有练习记录，无法编辑')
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
    const { all, years, mixedAll, mixedYears, comprehensiveAll, comprehensiveYears } = demoSystemPapers()
    const source = [all, ...years, mixedAll, ...mixedYears, comprehensiveAll, ...comprehensiveYears, ...data.mine].find((item) => item.key === key)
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
  async get(id: string, includeQuestions = false): Promise<PracticeAttempt & { questions?: Question[] }> {
    if (!USE_MOCK) {
      const attempt = await request<PracticeAttempt & { serverNow: number; questions?: Question[] }>(
        'GET', attemptPath(id) + (includeQuestions ? '?includeQuestions=true' : ''),
      )
      if (attempt.deadlineAt !== null && !attempt.submitted) {
        if (!Number.isFinite(attempt.serverNow)) throw new Error('无法确认服务器时间，请刷新重试')
        attempt.deadlineAt = Date.now() + (attempt.deadlineAt - attempt.serverNow)
      }
      return { ...attempt, paper: { ...attempt.paper, title: paperTitle(attempt.paper) } }
    }
    const attempt = demoAttempt(loadDemo(), id)
    const timeLimitMinutes = attempt.paper.timeLimitMinutes ?? null
    return {
      ...attempt,
      paper: { ...attempt.paper, title: paperTitle(attempt.paper), timeLimitMinutes, editable: false },
      deadlineAt: timeLimitMinutes === null ? null : attempt.startedAt + timeLimitMinutes * 60_000,
    }
  },
  async move(id: string, position: number): Promise<void> {
    if (!USE_MOCK) return request('PATCH', attemptPath(id), { position })
    const data = loadDemo()
    demoAttempt(data, id).position = position
    saveDemo(data)
  },
  submitExpired(id: string) {
    return request<Awaited<ReturnType<typeof practicePapersApi.submit>> | { submitted: false; remainingMs: number }>(
      'POST', attemptPath(id) + '/submit?automatic=true',
    )
  },
  async submit(id: string): Promise<{ submitted: true; answers: Record<string, AnswerRecord>; written?: PracticeAttempt['written'] }> {
    if (!USE_MOCK) return request('POST', attemptPath(id) + '/submit')
    const data = loadDemo()
    const attempt = demoAttempt(data, id)
    if (!attempt.submitted && attempt.paper.settings?.gradingMode === 'after_submit') {
      for (const question of questions) {
        const answer = attempt.answers[question.id]
        if (answer) answer.ok = answer.pick === question.answer
      }
    }
    attempt.submitted = true
    attempt.submittedAt = attempt.submittedAt ?? Date.now()
    saveDemo(data)
    return { submitted: true, answers: attempt.answers, written: attempt.written }
  },
  async saveWritten(id: string, questionId: string, parts: string[], base: string[]): Promise<PracticeWrittenAnswer | null> {
    if (!USE_MOCK) return request('PUT', writtenPath(id, questionId), { parts, base })
    const data = loadDemo()
    const attempt = demoAttempt(data, id)
    const written = attempt.written ??= {}
    const current = written[questionId]?.parts ?? []
    if (JSON.stringify(current) !== JSON.stringify(base) && JSON.stringify(current) !== JSON.stringify(parts)) {
      throw new ApiError(40912, '服务器答案已变化，请选择保留哪份答案', current)
    }
    const answer = parts.some((part) => part.trim()) ? { parts } : null
    if (answer) written[questionId] = answer
    else delete written[questionId]
    saveDemo(data)
    return answer
  },
  gradeWritten(id: string, questionId: string) {
    const path = writtenPath(id, questionId) + '/grade'
    const pending = pendingWrittenGrades.get(path)
    if (pending) return pending
    const grade = request<PracticeWrittenGrade>('POST', path).finally(() => pendingWrittenGrades.delete(path))
    pendingWrittenGrades.set(path, grade)
    return grade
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

export const practicePapersKey = ['practice-papers']
export const practicePapersQuery = (userId: number | undefined) => ({
  queryKey: [...practicePapersKey, userId],
  queryFn: practicePapersApi.list,
})
