import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { request } from '../../api/http'
import { practicePapersApi, practicePapersQuery, type PracticeAttemptSummary } from '../../api/practicePapers'
import { practiceOfficialPath, practicePaperPath } from '../../lib/studyRoutes'
import type { Question } from '../../data/types'
import { useAuth } from '../../stores/auth'
import { usePracticeStore } from '../../stores/practice'
import { PracticeQuestions } from './PracticePage'

export function PracticeAttemptPage() {
  const { attemptId } = useParams()
  const userId = useAuth((state) => state.user?.id)
  const papers = useQuery(practicePapersQuery(userId))
  const attempt = papers.data?.attempts.find(({ id }) => id === attemptId)
  if (attempt) return <Navigate replace to={practicePaperPath(attempt.paperKey, attempt.submittedAt === null ? undefined : attempt.round)} />
  return <PracticePaperState error={papers.error?.message ?? (papers.data ? '找不到这轮练习。' : undefined)} />
}

export function PracticePaperState({ error, backTo = practiceOfficialPath }: { error?: string; backTo?: string }) {
  return <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main">
    <div className="app-page-content">
      <div className="bh-empty" role={error ? 'alert' : 'status'}>
        {error ?? '正在加载练习…'}
        {error && <Link className="bh-btn bh-btn-ghost" to={backTo}>返回练习</Link>}
      </div>
    </div>
  </main>
}

export function loadAttemptQuestions(questionIds: string[], catalog: Question[]) {
  const byID = new Map(catalog.map((question) => [question.id, question]))
  return Promise.all(questionIds.map((id) => byID.get(id) ?? request<Question>('GET', '/api/questions/' + encodeURIComponent(id))))
}

export const practiceAttemptQuery = (userId: number | undefined, id: string) => ({
  queryKey: ['practice-attempt', userId, id],
  queryFn: async () => {
    const catalog = usePracticeStore.getState().questions
    const attempt = await practicePapersApi.get(id, catalog.length === 0)
    const questions = attempt.questions ?? await loadAttemptQuestions(attempt.questionIds, catalog)
    return { ...attempt, questions }
  },
})

export function AttemptContent({ attempt: { id, paperKey, round } }: { attempt: PracticeAttemptSummary }) {
  const userId = useAuth((state) => state.user?.id)
  const client = useQueryClient()
  const navigate = useNavigate()
  const options = practiceAttemptQuery(userId, id)
  const key = options.queryKey
  const query = useQuery(options)
  if (!query.data) return <PracticePaperState error={query.error?.message} />
  return <PracticeQuestions attempt={query.data} updateAttempt={(changes) => {
    client.setQueryData<typeof query.data>(key, (previous) => previous && ({ ...previous, ...changes }))
    const papers = practicePapersQuery(userId)
    if (changes.submitted) {
      client.setQueryData(papers.queryKey, (previous: Awaited<ReturnType<typeof papers.queryFn>> | undefined) =>
        previous && { ...previous, attempts: previous.attempts.map((attempt) =>
          attempt.id === id ? { ...attempt, submittedAt: Date.now() } : attempt) })
      void navigate(practicePaperPath(paperKey, round), { replace: true })
    }
    void client.invalidateQueries({ queryKey: papers.queryKey, refetchType: changes.written && !changes.submitted ? 'none' : 'active' })
  }} />
}
