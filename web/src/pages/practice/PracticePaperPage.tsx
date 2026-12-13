import { useParams } from 'react-router-dom'
import { PracticeOverview } from './PracticeOverview'

export function PracticePaperPage() {
  const { paperId } = useParams()
  return paperId ? <PracticeOverview section={paperId.startsWith('mine-') ? 'mine' : 'official'} paperId={paperId} /> : null
}
