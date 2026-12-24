import { useQuery } from '@tanstack/react-query'
import { Navigate, useParams, useSearchParams } from 'react-router-dom'
import { practicePapersQuery, type PracticeAttemptSummary } from '../../api/practicePapers'
import { officialPracticePaperKey, practiceMinePath, practiceOfficialListPath, practicePaperKind, practicePaperPath, withSearch } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'
import { AttemptContent, PracticePaperState } from './PracticeAttemptPage'
import { PracticeOverview } from './PracticeOverview'

export function PracticePaperPage() {
  const { paperId, paperCode, paperNumber } = useParams()
  const [search] = useSearchParams()
  if (paperId && /^(?:mine-.+|(?:mixed-|comprehensive-)?(?:all|year-[1-9]\d{3}))$/.test(paperId)) {
    return <Navigate replace to={withSearch(practicePaperPath(paperId), search)} />
  }

  const key = paperCode ? officialPracticePaperKey(paperCode) : paperNumber ? `mine-${paperNumber}` : undefined
  if (!key) return <PracticePaperState error="找不到这份试卷。" />
  return <PaperContent paperKey={key} round={search.get('round')} />
}

export function findPaperAttempt(attempts: PracticeAttemptSummary[], paperKey: string, round: string | null) {
  return attempts.find((item) => item.paperKey === paperKey && (round === null
    ? item.submittedAt === null
    : item.submittedAt !== null && String(item.round) === round))
}

function PaperContent({ paperKey, round }: { paperKey: string; round: string | null }) {
  const userId = useAuth((state) => state.user?.id)
  const papers = useQuery(practicePapersQuery(userId))
  const mine = paperKey.startsWith('mine-')
  const kind = practicePaperKind(paperKey)
  const backTo = mine ? practiceMinePath : practiceOfficialListPath(kind)
  if (!papers.data) return <PracticePaperState error={papers.error?.message} backTo={backTo} />

  const attempt = findPaperAttempt(papers.data.attempts, paperKey, round)
  if (attempt) return <AttemptContent key={attempt.id} attempt={attempt} />
  if (round !== null) return <PracticePaperState error="找不到这轮练习结果。" backTo={backTo} />
  return <PracticeOverview key={paperKey} section={mine ? 'mine' : 'official'} paperId={paperKey} kind={kind} />
}
