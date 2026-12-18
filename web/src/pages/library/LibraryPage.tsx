import { SearchInput } from '../../components/SearchInput'
import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { Pagination, useListPagination } from '../../components/Pagination'
import { levelLabel } from '../../components/LevelTag'
import tagChipStyles from '../../components/TagChip.module.css'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, Navigate, useBeforeUnload, useBlocker, useLocation, useMatch, useNavigate } from 'react-router-dom'
import { libraryMinePath, libraryOfficialPath, libraryQuestionCode, libraryQuestionPath, practiceMinePath, withSearch } from '../../lib/studyRoutes'
import { Modal } from '../../components/Modal'
import { useReveal } from '../../lib/useReveal'
import { usePracticeStore } from '../../stores/practice'
import { CustomQuestionLibrary } from './CustomQuestionLibrary'
import { PracticePaperBuilder, practicePaperModes } from './PracticePaperBuilder'
import type { PracticePaperMode } from './PracticePaperBuilder'
import type { PracticePaperDetail } from '../../api/practicePapers'
import styles from './PracticePaperBuilder.module.css'

type Tab = '官方题库' | '我的题库'
const TABS: Tab[] = ['官方题库', '我的题库']
const LEVEL_ORDER = ['简单', '中等', '较难', '未标注']
const SELECTION_PATH = '/library/select'

interface FilterSelectProps {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}

function FilterSelect({ label, value, onChange, children }: FilterSelectProps) {
  return (
    <span className="bh-lib-select">
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {children}
      </select>
      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor"
        strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </span>
  )
}

export function LibraryPage({ editingPaper }: { editingPaper?: PracticePaperDetail } = {}) {
  const questions = usePracticeStore((state) => state.questions)
  const subjects = ['全部', ...new Set(questions.map((question) => question.subject))]
  const answers = usePracticeStore((s) => s.answers)
  const favorites = usePracticeStore((s) => s.favorites)
  const wrong = usePracticeStore((s) => s.wrong)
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
  const [topic, setTopic] = useState('')
  const [year, setYear] = useState('')
  const [chapter, setChapter] = useState('全部')
  const [difficulty, setDifficulty] = useState('全部')
  const [questionType, setQuestionType] = useState('全部')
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

  const stats = useMemo(() => {
    const ids = new Set(questions.map((q) => q.id))
    const doneIds = Object.keys(answers).filter((id) => ids.has(id))
    const done = doneIds.length
    const ok = doneIds.filter((id) => answers[id].ok).length
    return {
      total: questions.length,
      done,
      rate: done ? Math.round((ok / done) * 100) : null,
      wrong: wrong.filter((w) => ids.has(w.id)).length,
    }
  }, [questions, answers, wrong])

  const chapters = [...new Set(questions.filter((q) => subject === '全部' || q.subject === subject).map((q) => q.chapter))]
  const topics = [...new Set(questions.flatMap((question) => question.topics ?? []))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
  const years = [...new Set(questions.flatMap((question) => question.year ? [question.year] : []))].sort((a, b) => b - a)
  const difficulties = [...new Set(questions.map((q) => q.level))]
    .sort((a, b) => LEVEL_ORDER.indexOf(a) - LEVEL_ORDER.indexOf(b))

  const shown = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    const matchesCode = /^\d{7}$/.test(kw) && questions.some((q) => libraryQuestionCode(q) === kw)
    return questions.filter((q) => {
      if (favoritesOnly && !favorites.includes(q.id)) return false
      if (subject !== '全部' && q.subject !== subject) return false
      if (topic && !q.topics?.includes(topic)) return false
      if (year && q.year !== Number(year)) return false
      if (chapter !== '全部' && q.chapter !== chapter) return false
      if (difficulty !== '全部' && q.level !== difficulty) return false
      if (questionType === '选择题' && q.type === '综合题') return false
      if (questionType === '综合题' && q.type !== '综合题') return false
      if (matchesCode) return libraryQuestionCode(q) === kw
      if (kw && ![q.stem, q.subject, q.chapter, q.ai, ...q.options.map((option) => option.analysis)]
        .some((text) => text.toLowerCase().includes(kw))) return false
      return true
    })
  }, [questions, subject, topic, year, chapter, difficulty, questionType, keyword, favoritesOnly, favorites])

  const pagination = useListPagination(shown, JSON.stringify([selecting, subject, topic, year, chapter, difficulty, questionType, keyword, favoritesOnly]))
  const listTop = useRef<HTMLDivElement>(null)

  const isOfficial = active === '官方题库'
  const hasFilter = subject !== '全部' || chapter !== '全部' || topic !== '' || year !== ''
    || difficulty !== '全部' || questionType !== '全部' || keyword.trim() !== '' || favoritesOnly

  function resetFilters() {
    setSubject('全部')
    setChapter('全部')
    setTopic('')
    setYear('')
    setDifficulty('全部')
    setQuestionType('全部')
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
          {selecting ? (
            <Link to={isEditingPaper ? practiceMinePath : libraryOfficialPath} replace className="bh-btn bh-btn-ghost">
              {isEditingPaper ? '返回我的试卷' : '返回题库'}
            </Link>
          ) : isOfficial && (
            <div className="bh-lib-actions">
              <Link to="/focus" className="bh-lib-quiet" title="进入专注模式">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"
                  strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="10" x2="14" y1="2" y2="2" />
                  <line x1="12" x2="15" y1="14" y2="11" />
                  <circle cx="12" cy="14" r="8" />
                </svg>
                专注模式
              </Link>
              <Link to={practiceMinePath} className="bh-btn bh-btn-ghost">我的试卷</Link>
            </div>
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
            {!selecting && <div className="v3-stats mt-5 bh-lib-stats">
              <div className="v3-stat">
                <div className="v3-stat-ic bg-grape-soft text-grape-deep">
                  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
                    strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="size-5" aria-hidden="true">
                    <path d="M12 7v14" />
                    <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
                  </svg>
                </div>
                <div>
                  <div className="v3-stat-label">题目总数</div>
                  <div className="v3-stat-val">
                    {stats.total}
                    <em>题</em>
                  </div>
                </div>
              </div>

              <div className="v3-stat">
                <div className="v3-stat-ic bg-mint-soft text-mint">
                  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
                    strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="size-5" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                </div>
                <div>
                  <div className="v3-stat-label">已练题目</div>
                  <div className="v3-stat-val">
                    {stats.done}
                    <em>题</em>
                  </div>
                </div>
              </div>

              <div className="v3-stat">
                <div className="v3-stat-ic bg-peach-soft text-peach-deep">
                  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
                    strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="size-5" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" />
                    <circle cx="12" cy="12" r="6" />
                    <circle cx="12" cy="12" r="2" />
                  </svg>
                </div>
                <div>
                  <div className="v3-stat-label">正确率</div>
                  <div className="v3-stat-val">
                    {stats.rate === null ? (
                      '—'
                    ) : (
                      <>
                        {stats.rate}
                        <em>%</em>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="v3-stat">
                <div className="v3-stat-ic bg-mango-soft text-mango">
                  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
                    strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="size-5" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" x2="12" y1="8" y2="12" />
                    <line x1="12" x2="12.01" y1="16" y2="16" />
                  </svg>
                </div>
                <div>
                  <div className="v3-stat-label">待复习错题</div>
                  <div className="v3-stat-val">
                    {stats.wrong}
                    <em>道</em>
                  </div>
                </div>
              </div>
            </div>}

            <div className="bh-lib-tools">
              <div className="bh-lib-tools-row">
                <div className="bh-chips bh-lib-subjects">
                  {subjects.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`bh-chip${s === subject ? ' is-on' : ''}`}
                      onClick={() => { setSubject(s); setChapter('全部') }}
                    >
                      {s}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`bh-chip bh-lib-fav${favoritesOnly ? ' is-on' : ''}`}
                    aria-pressed={favoritesOnly}
                    onClick={() => setFavoritesOnly((value) => !value)}
                  >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill={favoritesOnly ? 'currentColor' : 'none'}
                      stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 17.3 6.2 21l1.6-6.6L2.5 9.6l6.8-.6L12 2.7l2.7 6.3 6.8.6-5.3 4.8L17.8 21z" />
                    </svg>
                    只看收藏
                  </button>
                </div>
                <SearchInput
                  className="bh-lib-search"
                  type="search"
                  placeholder="搜索题号、题干、章节或解析"
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  aria-label="搜索题目"
                  onClear={() => setKeyword('')}
                />
              </div>

              <div className="bh-lib-tools-row is-filters">
                <FilterSelect label="筛选章节" value={chapter} onChange={setChapter}>
                  <option value="全部">全部章节</option>
                  {chapters.map((value) => <option key={value}>{value}</option>)}
                </FilterSelect>
                {topics.length > 0 && (
                  <FilterSelect label="筛选知识点" value={topic} onChange={setTopic}>
                    <option value="">全部知识点</option>
                    {topics.map((value) => <option key={value}>{value}</option>)}
                  </FilterSelect>
                )}
                {years.length > 0 && (
                  <FilterSelect label="筛选年份" value={year} onChange={setYear}>
                    <option value="">全部年份</option>
                    {years.map((value) => <option key={value} value={String(value)}>{value} 年</option>)}
                  </FilterSelect>
                )}
                <FilterSelect label="筛选难度" value={difficulty} onChange={setDifficulty}>
                  <option value="全部">全部难度</option>
                  {difficulties.map((value) => <option key={value} value={value}>{levelLabel(value)}</option>)}
                </FilterSelect>
                <FilterSelect label="筛选题型" value={questionType} onChange={setQuestionType}>
                  <option value="全部">全部题型</option>
                  <option value="选择题">选择题</option>
                  <option value="综合题">综合题</option>
                </FilterSelect>
                {hasFilter && (
                  <button type="button" className="bh-lib-reset" onClick={resetFilters}>重置筛选</button>
                )}
              </div>
            </div>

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
