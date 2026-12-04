import type { Question } from '../data/types'

export function QuestionTags({ year, topics }: Pick<Question, 'year' | 'topics'>) {
  if (year === undefined && !topics?.length) return null

  return (
    <span className="bh-mis-top">
      {year !== undefined && <span className="bh-mis-tag">{year} 年</span>}
      {topics?.map((topic) => <span key={topic} className="bh-mis-tag">{topic}</span>)}
    </span>
  )
}
