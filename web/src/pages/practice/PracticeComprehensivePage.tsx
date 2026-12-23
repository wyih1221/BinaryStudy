import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useParams } from 'react-router-dom'
import { practicePapersApi, practicePapersQuery } from '../../api/practicePapers'
import { practiceOfficialListPath, practicePaperPath } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'

export function PracticeComprehensivePage() {
  const { paperKey } = useParams()
  const owner = useAuth((state) => state.user?.id)
  const client = useQueryClient()
  const valid = paperKey === 'all' || /^year-\d{4}$/.test(paperKey ?? '')
  const key = `comprehensive-${paperKey}`
  const attempt = useQuery({
    queryKey: ['open-comprehensive-practice', owner, paperKey],
    queryFn: async () => {
      await practicePapersApi.start(key)
      await client.invalidateQueries({ queryKey: practicePapersQuery(owner).queryKey })
      return practicePaperPath(key)
    },
    enabled: valid,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  if (attempt.data) return <Navigate to={attempt.data} replace />
  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main">
      <div className="app-page-content">
        <div className="bh-empty" role={valid && !attempt.isError ? 'status' : 'alert'}>
          {valid ? attempt.error?.message ?? '正在开启综合题练习…' : '找不到这份综合题试卷。'}
          <Link className="bh-btn bh-btn-ghost" to={practiceOfficialListPath('comprehensive')}>返回综合题</Link>
        </div>
      </div>
    </main>
  )
}
