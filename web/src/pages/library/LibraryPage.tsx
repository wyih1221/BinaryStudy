import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { Pagination, useQueryListPagination } from '../../components/Pagination'
import { levelLabel } from '../../components/LevelTag'
import tagChipStyles from '../../components/TagChip.module.css'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { Link, useLocation, useMatch, useNavigate, useSearchParams } from 'react-router-dom'
import { customQuestionApi } from '../../api/customQuestions'
import type { CustomQuestionInput } from '../../api/customQuestions'
import { USE_MOCK } from '../../api/http'
import { toast } from '../../lib/toast'
import { libraryMinePath, libraryOfficialPath, libraryQuestionCode, libraryQuestionPath, practicePaperNewPath } from '../../lib/studyRoutes'
import { useReveal } from '../../lib/useReveal'
import { useAuth } from '../../stores/auth'
import { usePracticeStore } from '../../stores/practice'
import { blankCustomQuestion, CustomQuestionEditor } from './CustomQuestionEditor'
import { CustomQuestionLibrary } from './CustomQuestionLibrary'
import { LibraryFilterPanel } from './LibraryFilterPanel'
import { buildOrderedTagGroups } from './libraryTagOrder'
import filterStyles from './LibraryFilterPanel.module.css'
import styles from './PracticePaperBuilder.module.css'

type Tab = '官方题库' | '我的题库'
const TABS: Tab[] = ['官方题库', '我的题库']
const LEVEL_ORDER = ['简单', '中等', '较难', '未标注']

export function LibraryPage() {
  const questions = usePracticeStore((state) => state.questions)
  const subjects = ['全部', ...new Set(questions.map((question) => question.subject))]
  const favorites = usePracticeStore((s) => s.favorites)
  const contentRef = useReveal<HTMLDivElement>()

  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const mine = useMatch(libraryMinePath) !== null
  const active: Tab = mine ? '我的题库' : '官方题库'
  const subject = searchParams.get('subject') || '全部'
  const favoritesOnly = searchParams.get('fav') === '1'
  const selectedTopics = searchParams.getAll('topic')
  const selectedYears = searchParams.getAll('year').map(Number).filter((n) => Number.isInteger(n) && n > 0)
  const selectedDifficulties = searchParams.getAll('difficulty')
  const selectedTypes = searchParams.getAll('type')
  const keyword = searchParams.get('q') ?? ''
  const [creatingCustom, setCreatingCustom] = useState(false)
  const [customFilterSlot, setCustomFilterSlot] = useState<HTMLDivElement | null>(null)
  const userId = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()

  const topicGroups = useMemo(
    () => buildOrderedTagGroups(questions, subjects, subject, (q) => q.topics ?? []),
    [questions, subjects, subject],
  )
  const years = [...new Set(questions.flatMap((question) => question.year ? [question.year] : []))].sort((a, b) => b - a)
  const difficulties = [...new Set(questions.map((q) => q.level))]
    .sort((a, b) => LEVEL_ORDER.indexOf(a) - LEVEL_ORDER.indexOf(b))

  const shown = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    const matchesCode = /^\d{7}$/.test(kw) && questions.some((q) => libraryQuestionCode(q) === kw)
    return questions.filter((q) => {
      if (favoritesOnly && !favorites.includes(q.id)) return false
      if (subject !== '全部' && q.subject !== subject) return false
      if (selectedTopics.length > 0 && !selectedTopics.some((t) => q.topics?.includes(t))) return false
      if (selectedYears.length > 0 && (q.year === undefined || !selectedYears.includes(q.year))) return false
      if (selectedDifficulties.length > 0 && !selectedDifficulties.includes(q.level)) return false
      if (selectedTypes.length > 0) {
        const qType = q.type === '综合题' ? '综合题' : '选择题'
        if (!selectedTypes.includes(qType)) return false
      }
      if (matchesCode) return libraryQuestionCode(q) === kw
      if (kw && ![q.stem, q.subject, ...(q.topics ?? []), q.ai, ...q.options.map((option) => option.analysis)]
        .some((text) => text.toLowerCase().includes(kw))) return false
      return true
    })
  }, [questions, subject, selectedTopics, selectedYears, selectedDifficulties, selectedTypes, keyword, favoritesOnly, favorites])

  const pagination = useQueryListPagination(shown, 15, searchParams, setSearchParams, questions.length > 0)
  const listTop = useRef<HTMLDivElement>(null)

  const isOfficial = active === '官方题库'
  const hasFilter = subject !== '全部' || selectedTopics.length > 0
    || selectedYears.length > 0 || selectedDifficulties.length > 0 || selectedTypes.length > 0
    || keyword.trim() !== '' || favoritesOnly

  function updateParams(mutate: (params: URLSearchParams) => void) {
    const next = new URLSearchParams(searchParams)
    mutate(next)
    next.delete('page')
    setSearchParams(next, { replace: true, state: location.state })
  }

  function toggleParam(key: string, value: string) {
    updateParams((params) => {
      const current = params.getAll(key)
      const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
      params.delete(key)
      for (const item of next) params.append(key, item)
    })
  }

  function resetFilters() {
    updateParams((params) => {
      for (const key of ['subject', 'fav', 'difficulty', 'topic', 'year', 'type', 'q']) {
        params.delete(key)
      }
    })
  }

  function goPage(page: number) {
    pagination.setPage(page)
    listTop.current?.scrollIntoView({ block: 'start' })
  }

  async function saveNewCustomQuestion(input: CustomQuestionInput) {
    const saved = await customQuestionApi.create(input)
    queryClient.setQueryData(['custom-question', userId, saved.id], saved)
    setCreatingCustom(false)
    void queryClient.invalidateQueries({ queryKey: ['custom-questions', userId] })
    toast('题目已保存', 'ok')
  }

  const topBar = (
    <>
      <SegmentedSlider variant="gray" role="tablist" aria-label="题库来源">
        {TABS.map((tab) => {
          const on = tab === active
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                if (!on) navigate(tab === '我的题库' ? libraryMinePath : libraryOfficialPath)
              }}
            >
              {tab}
            </button>
          )
        })}
      </SegmentedSlider>
      <div className={styles.actions} aria-label="组卷操作">
        {!isOfficial && !USE_MOCK && (
          <button
            type="button"
            className="bh-btn bh-btn-ghost"
            onClick={() => setCreatingCustom(true)}
          >
            ＋ 新建题目
          </button>
        )}
        <button type="button" className="bh-btn bh-btn-grape" disabled={!questions.length}
          onClick={() => navigate(practicePaperNewPath)}>组卷</button>
      </div>
    </>
  )

  return (
    <main
      className={`v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main ${styles.libraryMain}`}
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div
        ref={contentRef}
        className={`app-page-content ${styles.libraryContent}`}
      >
        <div className="v3-page-head">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 v41-page-title">
              <PageTitleIcon route="/library" />
              {active}
            </h1>
          </div>
        </div>

        <div className={filterStyles.card} data-reveal="item">
          {topBar && <div className={filterStyles.cardHeader}>{topBar}</div>}
          {isOfficial ? (
            <LibraryFilterPanel
              bare
              subjects={subjects}
              subject={subject}
              onSubjectChange={(next) => {
                updateParams((params) => {
                  if (next === '全部') params.delete('subject')
                  else params.set('subject', next)
                  params.delete('topic')
                })
              }}
              favoritesOnly={favoritesOnly}
              onToggleFavorites={() => {
                updateParams((params) => {
                  if (favoritesOnly) params.delete('fav')
                  else params.set('fav', '1')
                })
              }}
              difficulties={difficulties}
              selectedDifficulties={selectedDifficulties}
              onToggleDifficulty={(level) => toggleParam('difficulty', level)}
              topicGroups={topicGroups}
              selectedTopics={selectedTopics}
              onToggleTopic={(value) => toggleParam('topic', value)}
              years={years}
              selectedYears={selectedYears}
              onToggleYear={(value) => toggleParam('year', String(value))}
              selectedTypes={selectedTypes}
              onToggleType={(value) => toggleParam('type', value)}
              onApplyTags={({ topics, years: nextYears, types }) => {
                updateParams((params) => {
                  params.delete('topic')
                  for (const item of topics) params.append('topic', item)
                  params.delete('year')
                  for (const item of nextYears) params.append('year', String(item))
                  params.delete('type')
                  for (const item of types) params.append('type', item)
                })
              }}
              keyword={keyword}
              onKeywordChange={(value) => {
                updateParams((params) => {
                  if (value) params.set('q', value)
                  else params.delete('q')
                })
              }}
              hasFilter={hasFilter}
              onReset={resetFilters}
              resultCount={shown.length}
            />
          ) : (
            <div ref={setCustomFilterSlot} style={{ display: 'contents' }} />
          )}
        </div>

        {isOfficial ? (
          <>

            {shown.length ? (
              <div ref={listTop} className={styles.listSection}>
                <div className={styles.listCard}>
                  <div className="bh-lib-list">
                    {pagination.items.map((q) => {
                      const code = libraryQuestionCode(q)
                      const subjectTags = new Set(
                        [q.subject, ...(q.topics ?? [])].filter((tag) => tag && tag !== '综合应用题'),
                      )
                      const levelTone = q.level === '较难' ? 'red' : q.level === '中等' ? 'amber' : undefined
                      const details = (
                        <>
                          {code && <span className={`bh-lib-no ${styles.questionCode}`}>{code}</span>}
                          <span className="bh-lib-main min-w-0 overflow-hidden">
                            <QuestionMarkdown className="bh-lib-stem" text={q.stem} singleLine />
                            <span className={styles.questionTags}>
                              {q.level !== '未标注' && (
                                <span className={tagChipStyles.chip} data-tone={levelTone}>{levelLabel(q.level)}</span>
                              )}
                              {[...subjectTags].map((tag) => (
                                <span key={tag} className={tagChipStyles.chip} data-tone="blue" title={tag}>{tag}</span>
                              ))}
                              {q.year !== undefined && (
                                <span className={tagChipStyles.chip} data-tone="orange">{q.year === 2027 ? '2027年' : `${q.year} 年`}</span>
                              )}
                              <span className={tagChipStyles.chip} data-tone="orange">{q.type === '综合题' ? '综合题' : '选择题'}</span>
                              {q.number !== undefined && (
                                <span className={tagChipStyles.chip} data-tone="orange">第 {q.number} 题</span>
                              )}
                            </span>
                          </span>
                        </>
                      )
                      return (
                        <Link key={q.id} to={libraryQuestionPath(q)} className="bh-lib-item">
                          {details}
                        </Link>
                      )
                    })}
                  </div>
                  <Pagination
                    variant="library"
                    sticky
                    page={pagination.page}
                    pageCount={pagination.pageCount}
                    label="题库分页"
                    onChange={goPage}
                  />
                </div>
              </div>
            ) : (
              <div className="bh-empty">
                <b>没有匹配的题目</b>
                换个关键词或科目试试
                {hasFilter && (
                  <button type="button" className="bh-btn bh-btn-ghost" onClick={resetFilters}>重置筛选</button>
                )}
              </div>
            )}
          </>
        ) : <CustomQuestionLibrary filterSlot={customFilterSlot} />}
      </div>
      {creatingCustom && (
        <CustomQuestionEditor
          initial={blankCustomQuestion}
          title="新建题目"
          onClose={() => setCreatingCustom(false)}
          onSave={saveNewCustomQuestion}
        />
      )}
    </main>
  )
}
