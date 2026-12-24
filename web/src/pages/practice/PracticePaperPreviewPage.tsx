import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { PracticeAttempt, PracticePaperDetail } from '../../api/practicePapers'
import { practiceMinePath } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'
import { usePracticeStore } from '../../stores/practice'
import { loadAttemptQuestions, PracticePaperState } from './PracticeAttemptPage'
import { PracticeQuestions, shuffleWithSeed } from './PracticePage'
import { previewStorageKey } from './practicePaperPreview'

function readPreviewPaper() {
  const snapshot = window.sessionStorage.getItem(previewStorageKey)
  return snapshot ? JSON.parse(snapshot) as PracticePaperDetail : null
}

function previewQuestionsQuery(userId: number | undefined, questionIds: string[]) {
  return {
    queryKey: ['practice-paper-preview', userId, questionIds],
    queryFn: () => loadAttemptQuestions(questionIds, usePracticeStore.getState().questions),
  }
}

export function readPreviewQuestionsQuery(userId: number) {
  const paper = readPreviewPaper()
  if (paper) return previewQuestionsQuery(userId, paper.questionIds)
}

export function PracticePaperPreviewPage() {
  const userId = useAuth((state) => state.user?.id)
  const [attempt, setAttempt] = useState<PracticeAttempt | null>(() => {
    const snapshot = readPreviewPaper()
    if (!snapshot) return null
    const { questionIds, ...paper } = snapshot
    return {
      id: crypto.randomUUID(), paper, questionIds,
      deadlineAt: null, position: 0, submitted: false, answers: {},
    }
  })
  const questions = useQuery({
    ...previewQuestionsQuery(userId, attempt?.questionIds ?? []),
    enabled: Boolean(attempt),
  })
  if (!attempt) return <PracticePaperState error="请从组卷或编辑页面打开试卷预览。" backTo={practiceMinePath} />
  if (!questions.data) return <PracticePaperState error={questions.error?.message} backTo={practiceMinePath} />
  const ordered = attempt.paper.settings?.shuffleQuestions ? shuffleWithSeed(questions.data, attempt.id) : questions.data
  return <PracticeQuestions preview attempt={{ ...attempt, questions: ordered }}
    updateAttempt={(changes) => setAttempt((current) => current && { ...current, ...changes })} />
}
