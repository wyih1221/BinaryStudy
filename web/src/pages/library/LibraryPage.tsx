import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { Pagination, useQueryListPagination } from '../../components/Pagination'
import { levelLabel } from '../../components/LevelTag'
import tagChipStyles from '../../components/TagChip.module.css'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useBeforeUnload, useBlocker, useLocation, useMatch, useNavigate, useSearchParams } from 'react-router-dom'
import { libraryMinePath, libraryOfficialPath, libraryQuestionCode, libraryQuestionPath, practiceMinePath } from '../../lib/studyRoutes'
import { Modal } from '../../components/Modal'
import { useReveal } from '../../lib/useReveal'
import { usePracticeStore } from '../../stores/practice'
import { CustomQuestionLibrary } from './CustomQuestionLibrary'
import { LibraryFilterPanel } from './LibraryFilterPanel'
import { buildOrderedTagGroups } from './libraryTagOrder'
import { PracticePaperBuilder, practicePaperModes } from './PracticePaperBuilder'
import type { PracticePaperMode } from './PracticePaperBuilder'
import type { PracticePaperDetail } from '../../api/practicePapers'
import styles from './PracticePaperBuilder.module.css'

type Tab = '官方题库' | '我的题库'
const TABS: Tab[] = ['官方题库', '我的题库']
const LEVEL_ORDER = ['简单', '中等', '较难', '未标注']
const SELECTION_PATH = '/library/select'

export function LibraryPage({ editingPaper }: { editingPaper?: PracticePaperDetail } = {}) {
  const questions = usePracticeStore((state) => state.questions)
  const subjects = ['全部', ...new Set(questions.map((question) => question.subject))]
  const favorites = usePracticeStore((s) => s.favorites)
  const contentRef = useReveal<HTMLDivElement>()

  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const selectionEntry = useRef<string>()
  const savedEditRef = useRef(false)
  const isEditingPaper = Boolean(editingPaper)
  const selecting = isEditingPaper || useMatch(SELECTION_PATH) !== null
  const hasSelectionEntry = isEditingPaper || (selectionEntry.current !== undefined && location.state?.selectionEntry === selectionEntry.current)
  const mine = useMatch(libraryMinePath) !== null
  const active: Tab = mine ? '我的题库' : '官方题库'
  const subject = searchParams.get('subject') || '全部'
  const favoritesOnly = searchParams.get('fav') === '1'
  const selectedTopics = searchParams.getAll('topic')
  const selectedYears = searchParams.getAll('year').map(Number).filter((n) => Number.isInteger(n) && n > 0)
  const selectedDifficulties = searchParams.getAll('difficulty')
  const selectedTypes = searchParams.getAll('type')
  const keyword = searchParams.get('q') ?? ''
  const [paperMode, setPaperMode] = useState<PracticePaperMode | null>(null)
  const [selected, setSelected] = useState<string[]>(() => editingPaper?.questionIds ?? [])

  useEffect(() => {
    if (!selecting) {
      selectionEntry.current = undefined
      setSelected([])
      setPaperMode(null)
    }
  }, [selecting])

  const initialIds = editingPaper?.questionIds ?? []
  const selectionChanged = isEditingPaper
    ? (selected.length !== initialIds.length || selected.some((id, idx) => id !== initialIds[idx]))
    : selected.length > 0
  const hasUnsavedSelection = selecting && selectionChanged && !savedEditRef.current
  const blocker = useBlocker(({ nextLocation }) =>
    !savedEditRef.current && hasUnsavedSelection && nextLocation.pathname !== (isEditingPaper ? location.pathname : SELECTION_PATH),
  )
  useBeforeUnload((event) => {
    if (!hasUnsavedSelection) return
    event.preventDefault()
    event.returnValue = true
  })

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

  const pagination = useQueryListPagination(shown, 10, searchParams, setSearchParams, questions.length > 0)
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

  function toggleSelection(id: string) {
    setSelected((ids) => ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id])
  }

  function openSelection() {
    const entry = crypto.randomUUID()
    selectionEntry.current = entry
    navigate(SELECTION_PATH, { state: { selectionEntry: entry } })
  }

  if (selecting && !hasSelectionEntry) return <Navigate to={libraryOfficialPath} replace />

  const topBar = !selecting ? (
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
      {isOfficial && (
        <div className={styles.actions} aria-label="组卷操作">
          <button type="button" className="bh-btn bh-btn-grape" disabled={!questions.length}
            onClick={openSelection}>{practicePaperModes.manual}</button>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={!shown.length}
            onClick={() => setPaperMode('filtered')}>{practicePaperModes.filtered}</button>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={!questions.length}
            onClick={() => setPaperMode('random')}>{practicePaperModes.random}</button>
        </div>
      )}
    </>
  ) : null

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className={`app-page-content${selecting ? ` ${styles.selectionPage}` : ''}`}>
        <div className="v3-page-head">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 v41-page-title">
              <PageTitleIcon route="/library" />
              {isEditingPaper ? '编辑试卷' : selecting ? '手动选题组卷' : active}
            </h1>
          </div>
          {selecting && (
            <Link to={isEditingPaper ? practiceMinePath : libraryOfficialPath} replace className="bh-btn bh-btn-ghost">
              {isEditingPaper ? '返回我的试卷' : '返回题库'}
            </Link>
          )}
        </div>

        {!isOfficial && topBar && (
          <div className={styles.topToolbar}>{topBar}</div>
        )}

        {isOfficial ? (
          <>
            <LibraryFilterPanel
              header={topBar}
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

            {shown.length ? (
              <div ref={listTop} className={styles.listSection}>
                <div className={styles.listCard}>
                  <div className="bh-lib-list">
                    {pagination.items.map((q, i) => {
                      const number = pagination.offset + i + 1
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
                                <span className={tagChipStyles.chip} data-tone="orange">{q.year} 年</span>
                              )}
                              <span className={tagChipStyles.chip} data-tone="orange">{q.type === '综合题' ? '综合题' : '选择题'}</span>
                              {q.number !== undefined && (
                                <span className={tagChipStyles.chip} data-tone="orange">第 {q.number} 题</span>
                              )}
                            </span>
                          </span>
                        </>
                      )
                      return selecting && q.type !== '综合题' ? (
                        <label key={q.id} className={`bh-lib-item ${styles.selectable}`}>
                          <input type="checkbox" checked={selected.includes(q.id)} onChange={() => toggleSelection(q.id)}
                            aria-label={`选择第 ${number} 题`} />
                          {details}
                        </label>
                      ) : (
                        <Link key={q.id} to={libraryQuestionPath(q)} className="bh-lib-item">
                          {details}
                        </Link>
                      )
                    })}
                  </div>
                </div>
                <Pagination page={pagination.page} pageCount={pagination.pageCount} label="题库分页" onChange={goPage} />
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
        ) : <CustomQuestionLibrary />}
        {selecting && (
          <div className={styles.selectionBar} data-reveal="off" role="region" aria-label="已选题目">
            <div className={styles.selection}>
              <b aria-live="polite">已选 {selected.length} 题</b>
              {selected.length > 0 && <button type="button" className="bh-lib-reset" onClick={() => setSelected([])}>清空选题</button>}
            </div>
            <button type="button" className="bh-btn bh-btn-grape" disabled={selected.length === 0}
              onClick={() => setPaperMode('manual')}>{isEditingPaper ? '保存试卷' : '生成试卷'}</button>
          </div>
        )}
      </div>
      {paperMode && <PracticePaperBuilder mode={paperMode} selectedIds={selected}
        filteredIds={shown.map((q) => q.id)} catalogIds={questions.map((q) => q.id)}
        editingPaper={editingPaper}
        onClose={() => setPaperMode(null)} onSaved={() => {
          if (isEditingPaper) savedEditRef.current = true
          else if (paperMode === 'manual') setSelected([])
        }} />}
      {blocker.state === 'blocked' && (
        <Modal open compact title="放弃本次选题？" onClose={blocker.reset} footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" onClick={blocker.reset}>继续选题</button>
          <button type="button" className="bh-btn bh-btn-grape" onClick={blocker.proceed}>放弃并离开</button>
        </>}>
          <p>离开后，本次选中的 {selected.length} 道题将被清空。</p>
        </Modal>
      )}
    </main>
  )
}
