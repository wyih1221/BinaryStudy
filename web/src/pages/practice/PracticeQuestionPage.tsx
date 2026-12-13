import { useParams } from 'react-router-dom'
import { PracticeQuestions } from './PracticePage'

export function PracticeQuestionPage() {
  const { questionId } = useParams()
  return <PracticeQuestions questionId={questionId} />
}
