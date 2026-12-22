import { useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { practiceOfficialComprehensivePath } from '../../lib/studyRoutes'
import { usePracticeStore } from '../../stores/practice'
import { PracticeQuestions } from './PracticePage'

export function PracticeComprehensivePage() {
  const { paperKey } = useParams()
  const catalog = usePracticeStore((s) => s.questions)

  const paper = useMemo(() => {
    const allComp = catalog.filter((q) => q.type === '综合题')
    if (paperKey === 'all') {
      return { title: '全部综合题', questions: allComp }
    }
    const match = paperKey ? /^year-(\d{4})$/.exec(paperKey) : null
    if (!match) return null
    const year = Number(match[1])
    const items = allComp
      .filter((q) => q.year === year)
      .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
    if (items.length === 0) return null
    return { title: `${year} 年真题${year === 2027 ? ' · 新东方回忆版' : ''} · 综合题`, questions: items }
  }, [catalog, paperKey])

  if (!paper) {
    return (
      <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main">
        <div className="app-page-content">
          <div className="bh-empty" role="alert">
            找不到这份综合题试卷。
            <Link className="bh-btn bh-btn-ghost" to={practiceOfficialComprehensivePath}>返回综合题</Link>
          </div>
        </div>
      </main>
    )
  }

  return <PracticeQuestions key={paperKey} comprehensivePaper={paper} />
}
