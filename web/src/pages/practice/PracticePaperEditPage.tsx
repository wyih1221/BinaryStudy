import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { practicePapersApi } from '../../api/practicePapers'
import { practiceMinePath } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'
import { LibraryPage } from '../library/LibraryPage'

export function PracticePaperEditPage() {
  const { paperKey } = useParams()
  const userId = useAuth((state) => state.user?.id)
  const query = useQuery({
    queryKey: ['practice-paper-detail', userId, paperKey],
    queryFn: () => practicePapersApi.getPaper(paperKey!),
    enabled: Boolean(paperKey),
    refetchOnMount: 'always',
  })

  if (!paperKey || query.isError || (query.data && !query.data.editable)) {
    const message = !paperKey
      ? '找不到这份试卷。'
      : query.isError
        ? query.error.message
        : '此试卷已有练习记录，无法编辑。'
    return (
      <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main">
        <div className="app-page-content">
          <div className="bh-empty" role="alert">
            {message}
            <Link className="bh-btn bh-btn-ghost" to={practiceMinePath}>返回我的试卷</Link>
          </div>
        </div>
      </main>
    )
  }

  if (!query.data) {
    return (
      <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main">
        <div className="app-page-content">
          <div className="bh-empty" role="status">正在加载试卷…</div>
        </div>
      </main>
    )
  }

  return <LibraryPage key={`${query.data.key}:${query.data.questionIds.join(',')}`} editingPaper={query.data} />
}
