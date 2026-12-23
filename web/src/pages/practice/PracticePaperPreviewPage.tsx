import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { PracticeAttempt, PracticePaperDetail } from '../../api/practicePapers'
import { practiceMinePath } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'
import { usePracticeStore } from '../../stores/practice'
import { loadAttemptQuestions, PracticePaperState } from './PracticeAttemptPage'
import { PracticeQuestions, shuffleWithSeed } from './PracticePage'
import { previewStorageKey } from './practicePaperPreview'

export function PracticePaperPreviewPage() {
  const userId = useAuth((state) => state.user?.id)
  const catalog = usePracticeStore((state) => state.questions)
  const [attempt, setAttempt] = useState<PracticeAttempt | null>(() => {
    const snapshot = window.sessionStorage.getItem(previewStorageKey)
    if (!snapshot) return null
    const { questionIds, ...paper } = JSON.parse(snapshot) as PracticePaperDetail
    const id = crypto.randomUUID()
    return {
      id, paper,
      questionIds: paper.settings?.shuffleQuestions ? shuffleWithSeed(questionIds, id) : questionIds,
      deadlineAt: null, position: 0, submitted: false, answers: {},
    }
  })
  const questions = useQuery({
    queryKey: ['practice-paper-preview', userId, attempt?.id],
    queryFn: () => loadAttemptQuestions(attempt!.questionIds, catalog),
    enabled: Boolean(attempt),
  })
  if (!attempt) return <PracticePaperState error="请从组卷或编辑页面打开试卷预览。" backTo={practiceMinePath} />
  if (!questions.data) return <PracticePaperState error={questions.error?.message} backTo={practiceMinePath} />
  return <PracticeQuestions preview attempt={{ ...attempt, questions: questions.data }}
    updateAttempt={(changes) => setAttempt((current) => current && { ...current, ...changes })} />
}
