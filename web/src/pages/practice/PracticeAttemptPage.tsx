import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { request } from '../../api/http'
import { practicePapersApi, practicePapersKey } from '../../api/practicePapers'
import { practiceOfficialPath } from '../../lib/studyRoutes'
import type { Question } from '../../data/types'
import { useAuth } from '../../stores/auth'
import { usePracticeStore } from '../../stores/practice'
import { PracticeQuestions } from './PracticePage'

export function PracticeAttemptPage() {
  const { attemptId } = useParams()
  return attemptId ? <AttemptContent key={attemptId} id={attemptId} /> : null
}

function AttemptContent({ id }: { id: string }) {
  const userId = useAuth((state) => state.user?.id)
  const catalog = usePracticeStore((state) => state.questions)
  const client = useQueryClient()
  const key = ['practice-attempt', userId, id]
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const attempt = await practicePapersApi.get(id)
      const byID = new Map(catalog.map((question) => [question.id, question]))
      const questions = await Promise.all(attempt.questionIds.map((questionID) =>
        byID.get(questionID) ?? request<Question>('GET', '/api/questions/' + encodeURIComponent(questionID))))
      return { ...attempt, questions }
    },
  })
  if (!query.data) {
    return <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main">
      <div className="app-page-content">
        <div className="bh-empty" role={query.isError ? 'alert' : 'status'}>
          {query.isError ? query.error.message : '正在加载本轮练习…'}
          {query.isError && <Link className="bh-btn bh-btn-ghost" to={practiceOfficialPath}>返回练习</Link>}
        </div>
      </div>
    </main>
  }
  return <PracticeQuestions attempt={query.data} updateAttempt={(changes) => {
    client.setQueryData<typeof query.data>(key, (previous) => previous && ({ ...previous, ...changes }))
    void client.invalidateQueries({ queryKey: practicePapersKey })
  }} />
}
