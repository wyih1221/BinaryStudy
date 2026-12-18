import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { Pagination, useListPagination } from '../../components/Pagination'
import { levelLabel } from '../../components/LevelTag'
import tagChipStyles from '../../components/TagChip.module.css'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useBeforeUnload, useBlocker, useLocation, useMatch, useNavigate } from 'react-router-dom'
import { libraryMinePath, libraryOfficialPath, libraryQuestionCode, libraryQuestionPath, practiceMinePath, withSearch } from '../../lib/studyRoutes'
import { Modal } from '../../components/Modal'
import { useReveal } from '../../lib/useReveal'
import { usePracticeStore } from '../../stores/practice'
import { CustomQuestionLibrary } from './CustomQuestionLibrary'
import { LibraryFilterPanel } from './LibraryFilterPanel'
import type { TagGroup } from './LibraryFilterPanel'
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
  const selectionEntry = useRef<string>()
  const savedEditRef = useRef(false)
  const isEditingPaper = Boolean(editingPaper)
  const selecting = isEditingPaper || useMatch(SELECTION_PATH) !== null
  const hasSelectionEntry = isEditingPaper || (selectionEntry.current !== undefined && location.state?.selectionEntry === selectionEntry.current)
  const mine = useMatch(libraryMinePath) !== null
  const active: Tab = mine ? '我的题库' : '官方题库'
  const [subject, setSubject] = useState('全部')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [selectedTopics, setSelectedTopics] = useState<string[]>([])
  const [selectedYears, setSelectedYears] = useState<number[]>([])
  const [selectedChapters, setSelectedChapters] = useState<string[]>([])
  const [selectedDifficulties, setSelectedDifficulties] = useState<string[]>([])
  const [selectedTypes, setSelectedTypes] = useState<string[]>([])
  const [keyword, setKeyword] = useState('')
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

  const { chapterGroups, topicGroups } = useMemo(() => {
    const activeSubjects = subject === '全部' ? subjects.filter((item) => item !== '全部') : [subject]
    const nextChapters: TagGroup[] = []
    const nextTopics: TagGroup[] = []
    for (const subj of activeSubjects) {
      const chapSet = new Set<string>()
      const topicSet = new Set<string>()
      for (const q of questions) {
        if (q.subject !== subj) continue
        if (q.chapter) chapSet.add(q.chapter)
        for (const t of q.topics ?? []) {
          if (t) topicSet.add(t)
        }
      }
      if (chapSet.size > 0) nextChapters.push({ subject: subj, values: [...chapSet] })
      if (topicSet.size > 0) nextTopics.push({ subject: subj, values: [...topicSet] })
    }
    return { chapterGroups: nextChapters, topicGroups: nextTopics }
  }, [questions, subjects, subject])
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
      if (selectedChapters.length > 0 && !selectedChapters.includes(q.chapter)) return false
      if (selectedDifficulties.length > 0 && !selectedDifficulties.includes(q.level)) return false
      if (selectedTypes.length > 0) {
        const qType = q.type === '综合题' ? '综合题' : '选择题'
        if (!selectedTypes.includes(qType)) return false
      }
      if (matchesCode) return libraryQuestionCode(q) === kw
      if (kw && ![q.stem, q.subject, q.chapter, q.ai, ...q.options.map((option) => option.analysis)]
        .some((text) => text.toLowerCase().includes(kw))) return false
      return true
    })
  }, [questions, subject, selectedTopics, selectedYears, selectedChapters, selectedDifficulties, selectedTypes, keyword, favoritesOnly, favorites])

  const pagination = useListPagination(
    shown,
    JSON.stringify([
      selecting, subject, selectedTopics, selectedYears, selectedChapters, selectedDifficulties, selectedTypes, keyword, favoritesOnly,
    ]),
  )
  const listTop = useRef<HTMLDivElement>(null)

  const isOfficial = active === '官方题库'
  const hasFilter = subject !== '全部' || selectedChapters.length > 0 || selectedTopics.length > 0
    || selectedYears.length > 0 || selectedDifficulties.length > 0 || selectedTypes.length > 0
    || keyword.trim() !== '' || favoritesOnly

  function toggleFilterItem<T>(setter: React.Dispatch<React.SetStateAction<T[]>>, value: T) {
    setter((items) => (items.includes(value) ? items.filter((item) => item !== value) : [...items, value]))
  }

  function resetFilters() {
    setSubject('全部')
    setSelectedChapters([])
    setSelectedTopics([])
    setSelectedYears([])
    setSelectedDifficulties([])
    setSelectedTypes([])
    setKeyword('')
    setFavoritesOnly(false)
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
            {!selecting && !isOfficial && <p className="bh-lib-sub">自建题目仅自己可见</p>}
          </div>
          {selecting && (
            <Link to={isEditingPaper ? practiceMinePath : libraryOfficialPath} replace className="bh-btn bh-btn-ghost">
              {isEditingPaper ? '返回我的试卷' : '返回题库'}
            </Link>
          )}
        </div>

        {!selecting && <div className="bh-lib-tabs">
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
                    if (!on) navigate(withSearch(tab === '我的题库' ? libraryMinePath : libraryOfficialPath, new URLSearchParams(location.search)))
                  }}
                >
                  {tab}
                </button>
              )
            })}
          </SegmentedSlider>
        </div>}

        {isOfficial ? (
          <>
            <LibraryFilterPanel
              subjects={subjects}
              subject={subject}
              onSubjectChange={(next) => {
                setSubject(next)
                setSelectedChapters([])
                setSelectedTopics([])
              }}
              favoritesOnly={favoritesOnly}
              onToggleFavorites={() => setFavoritesOnly((value) => !value)}
              difficulties={difficulties}
              selectedDifficulties={selectedDifficulties}
              onToggleDifficulty={(level) => toggleFilterItem(setSelectedDifficulties, level)}
              chapterGroups={chapterGroups}
              selectedChapters={selectedChapters}
              onToggleChapter={(value) => toggleFilterItem(setSelectedChapters, value)}
              topicGroups={topicGroups}
              selectedTopics={selectedTopics}
              onToggleTopic={(value) => toggleFilterItem(setSelectedTopics, value)}
              years={years}
              selectedYears={selectedYears}
              onToggleYear={(value) => toggleFilterItem(setSelectedYears, value)}
              selectedTypes={selectedTypes}
              onToggleType={(value) => toggleFilterItem(setSelectedTypes, value)}
              keyword={keyword}
              onKeywordChange={setKeyword}
              hasFilter={hasFilter}
              onReset={resetFilters}
              resultCount={shown.length}
              onSearch={() => listTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            />

            {!selecting && <div className={styles.toolbar} aria-label="组卷操作">
              <div className={styles.actions}>
                <button type="button" className="bh-btn bh-btn-grape" disabled={!questions.length}
                  onClick={openSelection}>{practicePaperModes.manual}</button>
                <button type="button" className="bh-btn bh-btn-ghost" disabled={!shown.length}
                  onClick={() => setPaperMode('filtered')}>{practicePaperModes.filtered}</button>
                <button type="button" className="bh-btn bh-btn-ghost" disabled={!questions.length}
                  onClick={() => setPaperMode('random')}>{practicePaperModes.random}</button>
              </div>
            </div>}

            <div className="bh-lib-head">
              <h2 className="bh-lib-head-title">官方真题</h2>
              <span className="bh-lib-head-count">
                {hasFilter ? `筛出 ${shown.length} 题 / 共 ${questions.length} 题` : `共 ${questions.length} 题`}
              </span>
            </div>

            {shown.length ? (
              <div ref={listTop} style={{ scrollMarginTop: 76 }}>
                <div className="bh-lib-list">
                  {pagination.items.map((q, i) => {
                    const number = pagination.offset + i + 1
                    const code = libraryQuestionCode(q)
                    const subjectTags = new Set([q.subject, q.chapter, ...(q.topics ?? [])])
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
