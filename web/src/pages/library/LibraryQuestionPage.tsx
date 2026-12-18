import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { customQuestionApi } from '../../api/customQuestions'
import { libraryMinePath, libraryOfficialPath, libraryQuestionCode } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'
import { usePracticeStore } from '../../stores/practice'
import { PracticeQuestions } from '../practice/PracticePage'

export function LibraryQuestionPage() {
  const { questionCode, customQuestionId } = useParams()
  if (customQuestionId !== undefined) {
    const id = Number(customQuestionId)
    return /^\d+$/.test(customQuestionId) && Number.isSafeInteger(id) && id > 0
      ? <CustomQuestionPage key={id} id={id} />
      : <QuestionStatus backTo={libraryMinePath} error>找不到这道题。</QuestionStatus>
  }
  return <OfficialQuestionPage code={questionCode} />
}

function OfficialQuestionPage({ code }: { code: string | undefined }) {
  const question = usePracticeStore((state) => state.questions.find((item) =>
    (libraryQuestionCode(item) ?? item.id) === code))
  if (!question || code === undefined) {
    return <QuestionStatus backTo={libraryOfficialPath} error>找不到这道题。</QuestionStatus>
  }
  return <PracticeQuestions key={question.id} questionId={question.id} library={{ code }} />
}

function CustomQuestionPage({ id }: { id: number }) {
  const userId = useAuth((state) => state.user?.id)
  const query = useQuery({
    queryKey: ['custom-question', userId, id],
    queryFn: () => customQuestionApi.detail(id),
  })
  if (!query.data) {
    return (
      <QuestionStatus backTo={libraryMinePath} error={query.isError}>
        {query.isError ? query.error.message : '正在加载题目…'}
      </QuestionStatus>
    )
  }
  return <PracticeQuestions library={{ customQuestion: query.data }} />
}

function QuestionStatus({ backTo, error, children }: { backTo: string; error: boolean; children: string }) {
  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main">
      <div className="app-page-content">
        <div className="bh-empty" role={error ? 'alert' : 'status'}>
          {children}
          <Link className="bh-btn bh-btn-ghost" to={backTo}>返回题库</Link>
        </div>
      </div>
    </main>
  )
}
