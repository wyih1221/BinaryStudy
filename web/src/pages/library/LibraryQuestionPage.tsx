import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { customQuestionApi } from '../../api/customQuestions'
import type { Question } from '../../data/types'
import { libraryMinePath, libraryOfficialPath, libraryQuestionCode, libraryQuestionPath, mistakesQuestionPath, recordsQuestionPath, withSearch } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'
import { usePracticeStore, useQuestionsWithHistory } from '../../stores/practice'
import { PracticeQuestions } from '../practice/PracticePage'
import { buildLibraryModeQuestions, filterLibraryQuestions, readLibraryFilterParams } from './LibraryPage'

export function LibraryQuestionPage() {
  const { questionCode, customQuestionId } = useParams()
  const { pathname } = useLocation()
  if (customQuestionId !== undefined) {
    const id = Number(customQuestionId)
    return /^\d+$/.test(customQuestionId) && Number.isSafeInteger(id) && id > 0
      ? <CustomQuestionPage key={id} id={id} />
      : <QuestionStatus backTo={libraryMinePath} backLabel="返回题库" error>找不到这道题。</QuestionStatus>
  }
  const viewMode = pathname.startsWith('/mistakes/')
    ? 'mistakes'
    : pathname.startsWith('/records/')
      ? 'records'
      : 'library'
  return <OfficialQuestionPage code={questionCode} viewMode={viewMode} />
}

function OfficialQuestionPage({ code, viewMode }: { code: string | undefined; viewMode: 'library' | 'mistakes' | 'records' }) {
  const [searchParams] = useSearchParams()
  const catalog = usePracticeStore((state) => state.questions)
  const historyQuestions = useQuestionsWithHistory()
  const wrong = usePracticeStore((state) => state.wrong)
  const answers = usePracticeStore((state) => state.answers)
  const favorites = usePracticeStore((state) => state.favorites)

  const filters = useMemo(() => readLibraryFilterParams(searchParams), [searchParams])
  const listKey = searchParams.toString()

  const modeQuestions = useMemo(
    () => buildLibraryModeQuestions(viewMode, catalog, historyQuestions, wrong, answers),
    [viewMode, catalog, historyQuestions, wrong, answers],
  )
  const filteredList = useMemo(
    () => filterLibraryQuestions(modeQuestions, filters, favorites),
    [modeQuestions, filters, favorites],
  )

  const [mistakeSnapshot, setMistakeSnapshot] = useState<{ key: string; questions: Question[] } | null>(null)
  const reviewList = useMemo(() => {
    if (viewMode !== 'mistakes') return []
    const base = mistakeSnapshot?.key === listKey ? mistakeSnapshot.questions : filteredList
    if (code && !base.some((item) => (libraryQuestionCode(item) ?? item.id) === code)) {
      const found = historyQuestions.find((item) => (libraryQuestionCode(item) ?? item.id) === code)
      if (found) return [found, ...base]
    }
    return base
  }, [viewMode, mistakeSnapshot, listKey, filteredList, code, historyQuestions])

  if (viewMode === 'mistakes' && (!mistakeSnapshot || mistakeSnapshot.key !== listKey)) {
    setMistakeSnapshot({ key: listKey, questions: filteredList })
  }

  const question = (viewMode === 'mistakes' ? reviewList : filteredList).find((item) =>
    (libraryQuestionCode(item) ?? item.id) === code)
    ?? historyQuestions.find((item) => (libraryQuestionCode(item) ?? item.id) === code)

  const backTo = viewMode === 'mistakes'
    ? withSearch('/mistakes', searchParams)
    : viewMode === 'records'
      ? withSearch('/records', searchParams)
      : withSearch(libraryOfficialPath, searchParams)
  const backLabel = viewMode === 'mistakes'
    ? '返回错题本'
    : viewMode === 'records'
      ? '返回做题记录'
      : '返回题库'

  if (!question || code === undefined) {
    return <QuestionStatus backTo={backTo} backLabel={backLabel} error>找不到这道题。</QuestionStatus>
  }

  if (viewMode === 'mistakes') {
    const questionsForReview = reviewList.some((item) => item.id === question.id)
      ? reviewList
      : [question, ...reviewList]
    return (
      <PracticeQuestions
        questionId={question.id}
        mistakesPaper={{
          questions: questionsForReview,
          backTo,
          questionPath: (q) => withSearch(mistakesQuestionPath(q), searchParams),
        }}
      />
    )
  }

  const navList = filteredList.some((item) => item.id === question.id) ? filteredList : modeQuestions
  return (
    <PracticeQuestions
      key={question.id}
      questionId={question.id}
      library={{
        code,
        questions: navList,
        backTo,
        backLabel,
        iconRoute: viewMode === 'records' ? '/records' : '/library',
        questionPath: (q) => withSearch(
          viewMode === 'records' ? recordsQuestionPath(q) : libraryQuestionPath(q),
          searchParams,
        ),
      }}
    />
  )
}

function CustomQuestionPage({ id }: { id: number }) {
  const userId = useAuth((state) => state.user?.id)
  const query = useQuery({
    queryKey: ['custom-question', userId, id],
    queryFn: () => customQuestionApi.detail(id),
  })
  if (!query.data) {
    return (
      <QuestionStatus backTo={libraryMinePath} backLabel="返回题库" error={query.isError}>
        {query.isError ? query.error.message : '正在加载题目…'}
      </QuestionStatus>
    )
  }
  return <PracticeQuestions library={{ customQuestion: query.data }} />
}

function QuestionStatus({ backTo, backLabel, error, children }: { backTo: string; backLabel: string; error: boolean; children: string }) {
  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main">
      <div className="app-page-content">
        <div className="bh-empty" role={error ? 'alert' : 'status'}>
          {children}
          <Link className="bh-btn bh-btn-ghost" to={backTo}>{backLabel}</Link>
        </div>
      </div>
    </main>
  )
}
