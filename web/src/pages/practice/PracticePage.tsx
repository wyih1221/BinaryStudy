import { DropdownSelect } from '../../components/DropdownSelect'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { levelLabel } from '../../components/LevelTag'
import tagChipStyles from '../../components/TagChip.module.css'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useMatch, useNavigate, useSearchParams } from 'react-router-dom'
import { USE_MOCK } from '../../api/http'
import { practiceApi } from '../../api/practice'
import type { QuestionHistoryItem } from '../../api/practice'
import { practicePapersApi, saveDemoPracticeAnswer } from '../../api/practicePapers'
import type { PracticeAttempt, PracticePaper, PracticePaperSettings, PracticeWrittenAnswer as SavedWrittenAnswer } from '../../api/practicePapers'
import { customQuestionTypes } from '../../api/customQuestions'
import type { CustomQuestion } from '../../api/customQuestions'
import { Modal } from '../../components/Modal'
import { fromNow } from '../../lib/time'
import { toast } from '../../lib/toast'
import { useReveal } from '../../lib/useReveal'
import { UnsubmittedAnswer, useAnswerDraft } from '../../lib/useAnswerDraft'
import { useAuth } from '../../stores/auth'
import { summarize, loadPracticeSnapshot, submitPracticePaper, usePracticeStore, useQuestionsWithHistory } from '../../stores/practice'
import { libraryMinePath, libraryOfficialPath, libraryQuestionPath, practiceMinePath, practiceOfficialComprehensivePath, practiceOfficialListPath, practiceOfficialPath, practicePaperKind, practiceQuestionPath, withSearch } from '../../lib/studyRoutes'
import type { AnswerRecord, Question, QuestionOption } from '../../data/types'
import { PracticeOverview } from './PracticeOverview'
import { PracticeWrittenAnswer, useWrittenGrades } from './PracticeWrittenAnswer'
import historyStyles from './LibraryHistoryCard.module.css'
import sheetStyles from './PracticeAnswerSheet.module.css'

const ANSWER_CARD_PAGE_SIZE = 30

function paperQuestionPoints(settings: PracticePaperSettings | null | undefined, questionId: string) {
  return settings?.points?.[questionId] ?? settings?.defaultPoints ?? 0
}

function getAnswerSheetGroups(items: Question[], paper?: PracticePaper) {
  const sectionByQuestion = new Map<string, number>()
  const sections = (paper?.settings?.sections ?? []).map(({ title, questionIds }, section) => {
    for (const id of questionIds) {
      if (!sectionByQuestion.has(id)) sectionByQuestion.set(id, section)
    }
    return { title, indices: [] as number[] }
  })
  const remaining = { title: sections.length ? '其他题目' : '', indices: [] as number[] }
  items.forEach(({ id }, index) => {
    const section = sectionByQuestion.get(id)
    const group = section === undefined ? remaining : sections[section]
    group.indices.push(index)
  })
  return [...sections, remaining].filter(({ indices }) => indices.length)
}

const DISPLAY_OPTION_KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

function hashSeed(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function shuffleWithSeed<T>(items: T[], seed: string): T[] {
  if (items.length <= 1) return items
  const copy = [...items]
  let state = hashSeed(seed) || 1
  for (let i = copy.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const j = state % (i + 1)
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function paperOptions<T>(options: T[], attempt: PracticeAttempt | undefined, questionId: string) {
  return attempt?.paper.settings?.shuffleOptions ? shuffleWithSeed(options, `${attempt.id}:${questionId}`) : options
}

function QuestionAnalysis({ option, analysis }: { option?: string; analysis?: string }) {
  return <>
    {option && <div className="bh-q-result-text"><b>解析</b><QuestionMarkdown text={option} /></div>}
    {analysis ? (
      <div className={`bh-q-result-text${option ? ' is-ai' : ''}`}>
        <b>{option ? 'AI 讲题' : '解析'}</b><QuestionMarkdown text={analysis} />
      </div>
    ) : !option ? <p className="bh-q-result-text">暂无解析</p> : null}
  </>
}

function ReviewAnalysis({ initiallyOpen, className, children }: { initiallyOpen: boolean; className: string; children: ReactNode }) {
  const [open, setOpen] = useState(initiallyOpen)
  return (
    <details className={className} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer">答案解析</summary>
      {open && children}
    </details>
  )
}

function FavoriteQuestionButton({ active, disabled, onClick }: { active: boolean; disabled: boolean; onClick: () => void }) {
  const label = active ? '取消收藏' : '收藏本题'
  return (
    <button type="button" className={`bh-q-fav${active ? ' is-on' : ''}`} aria-label={label} title={label}
      aria-pressed={active} onClick={onClick} disabled={disabled}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill={active ? 'currentColor' : 'none'} stroke="currentColor"
        strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 17.3 6.2 21l1.6-6.6L2.5 9.6l6.8-.6L12 2.7l2.7 6.3 6.8.6-5.3 4.8L17.8 21z" />
      </svg>
    </button>
  )
}

function ReviewedObjectiveQuestion({ question, attempt, openAnalysis, inWrong }: {
  question: Question
  attempt: PracticeAttempt
  openAnalysis: boolean
  inWrong: boolean
}) {
  const settings = attempt.paper.settings
  const record = attempt.answers[question.id]
  const options = paperOptions(question.options, attempt, question.id)
  const labelFor = (key: string) => settings?.shuffleOptions
    ? DISPLAY_OPTION_KEYS[options.findIndex((option) => option.key === key)] ?? key : key
  const points = paperQuestionPoints(settings, question.id)
  const answer = options.find((option) => option.key === question.answer)
  const picked = options.find((option) => option.key === record?.pick)
  return <>
    {options.length > 0 && <ul className={sheetStyles.reviewOptions} aria-label="选项">
      {options.map((option) => (
        <li key={option.key} className={sheetStyles.reviewOption} data-state={option.key === question.answer ? 'correct' : option.key === record?.pick ? 'incorrect' : undefined}>
          <span className="bh-opt-k">{labelFor(option.key)}</span>
          <QuestionMarkdown text={option.text} figures={option.figures} />
        </li>
      ))}
    </ul>}
    <div className={`bh-q-result${record ? record.ok ? ' is-ok' : ' is-bad' : ''}`}>
      <div className={sheetStyles.reviewFeedback}>
        <strong>{record ? record.ok ? '回答正确' : '回答错误' : '未作答'}</strong>
        {points > 0 && <strong className={sheetStyles.reviewPoints}>{record?.ok ? points : 0} / {points} 分</strong>}
        {inWrong && <span className="bh-q-result-flag">已在错题本</span>}
      </div>
      {settings?.provideAnalysis !== false && <ReviewAnalysis className={sheetStyles.reviewAnalysis} initiallyOpen={openAnalysis}>
        {record && !record.ok && picked?.analysis && <div className="bh-q-result-note">
          你选了 {labelFor(record.pick)}<QuestionMarkdown text={picked.analysis} />
        </div>}
        <QuestionAnalysis option={answer?.analysis} analysis={question.ai} />
      </ReviewAnalysis>}
    </div>
  </>
}

interface AnswerSheetProps {
  items: Question[]
  answers: Record<string, AnswerRecord>
  written?: Record<string, SavedWrittenAnswer>
  cur: number
  page: number
  pageSize: number
  pageCount: number
  stats: ReturnType<typeof summarize>
  officialNumbers: boolean
  busy: boolean
  paper?: PracticePaper
  groups: ReturnType<typeof getAnswerSheetGroups>
  hideSummary?: boolean
  hideFeedback?: boolean
  inDialog?: boolean
  onSelect: (index: number) => void
  onPage: (page: number) => void
  onSubmit?: () => void
}

function AnswerSheet({ items, answers, written, cur, page, pageSize, pageCount, stats, officialNumbers, busy, paper, groups, hideSummary, hideFeedback, inDialog, onSelect, onPage, onSubmit }: AnswerSheetProps) {
  const start = (page - 1) * pageSize
  const settings = paper?.settings
  const showPoints = Boolean(settings?.defaultPoints || settings?.points || settings?.passPercent)
  const pointsFor = (index: number) => paperQuestionPoints(settings, items[index].id)
  const hasPaperInfo = settings?.description || settings?.tags?.length || paper?.timeLimitMinutes != null
  const sheetRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!paper) return
    const sheet = sheetRef.current
    const active = sheet?.querySelector('[aria-current="true"]')
    if (!sheet || !active || sheet.clientHeight === 0) return
    const viewport = sheet.getBoundingClientRect()
    const bounds = active.getBoundingClientRect()
    const delta = bounds.top < viewport.top ? bounds.top - viewport.top - 4
      : bounds.bottom > viewport.bottom ? bounds.bottom - viewport.bottom + 4 : 0
    if (delta) sheet.scrollBy({ top: delta, behavior: 'instant' })
  }, [cur, paper])
  let offset = 0
  return (
    <div ref={sheetRef} className={`bh-sheet${paper ? ` ${sheetStyles.paperSheet}` : ''}`}>
      {!inDialog && <div className="bh-sheet-head">
        <b>答题卡</b>
        {!hideSummary && <span>{stats.done} / {stats.total} 已答</span>}
      </div>}

      {!paper && !hideSummary && <div className="bh-sheet-legend">
        <span><i className="is-cur" />当前</span>
        {hideFeedback
          ? <span><i className="is-picked" />已答</span>
          : <>
              <span><i className="is-done" />答对</span>
              <span><i className="is-wrong" />答错</span>
            </>}
        {!hideFeedback && written && <span><i className="is-picked" />综合题已答</span>}
        <span><i />未做</span>
      </div>}

      {hasPaperInfo && <div className={sheetStyles.paperInfo}>
        <div className={sheetStyles.paperMeta}>
          {paper?.timeLimitMinutes != null && <span>限时 {paper.timeLimitMinutes} 分钟</span>}
          {settings?.tags?.map((tag) => <span key={tag} className={tagChipStyles.chip}>{tag}</span>)}
        </div>
        {settings?.description && <p>{settings.description}</p>}
      </div>}

      {groups.map(({ title, indices }, groupIndex) => {
        const visible = paper ? indices : indices.slice(Math.max(0, start - offset), Math.max(0, start + pageSize - offset))
        offset += indices.length
        if (!visible.length) return null
        return (
          <div key={groupIndex} className={paper ? sheetStyles.group : undefined}>
            {title && (
              <h2 className={sheetStyles.groupTitle}>
                {title}{showPoints && <span>（{indices.reduce((sum, index) => sum + pointsFor(index), 0)} 分）</span>}
              </h2>
            )}
            <div className="bh-sheet-grid">
              {visible.map((i) => {
                const item = items[i]
                const number = officialNumbers ? item.number ?? i + 1 : i + 1
                const record = answers[item.id]
                const writtenAnswered = Boolean(written?.[item.id])
                const answered = writtenAnswered || Boolean(record)
                const showAnswered = hideFeedback || writtenAnswered || record?.ok === null
                const state = answered ? (showAnswered ? ' is-picked' : (record?.ok ? ' is-done' : ' is-wrong')) : ''
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`bh-sheet-num${state}${i === cur ? ' is-cur' : ''}`}
                    aria-current={i === cur ? 'true' : undefined}
                    aria-label={`第 ${number} 题${answered ? (showAnswered ? '（已答）' : (record?.ok ? '（答对）' : '（答错）')) : '（未做）'}${showPoints ? `，${pointsFor(i)} 分` : ''}`}
                    title={showPoints ? `${pointsFor(i)} 分` : undefined}
                    disabled={busy}
                    onClick={() => onSelect(i)}
                  >
                    {number}
                    {paper && answered && showAnswered && <span aria-hidden="true" className={sheetStyles.status}>
                      •
                    </span>}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}

      {paper && !items.length && <p className="bh-empty">暂无题目</p>}

      {!paper && pageCount > 1 && (
        <div className="bh-sheet-pager">
          <button type="button" aria-label="上一组题目" disabled={page === 1} onClick={() => onPage(page - 1)}>‹</button>
          <label>
            <DropdownSelect label="答题卡页码" value={page}
              items={Array.from({ length: pageCount }, (_, index) => (
                ({ value: index + 1, label: `${index * pageSize + 1}–${Math.min((index + 1) * pageSize, items.length)}题` })
              ))}
              onValueChange={(nextValue) => onPage(nextValue)} />
            <span>/ {pageCount} 组</span>
          </label>
          <button type="button" aria-label="下一组题目" disabled={page === pageCount} onClick={() => onPage(page + 1)}>›</button>
        </div>
      )}

      {!hideSummary && (
        <>
          <div className="bh-sheet-stats">
            {hideFeedback ? (
              <>
                <div><b>{stats.done}</b><span>已答</span></div>
                <div><b>{Math.max(0, stats.total - stats.done)}</b><span>未答</span></div>
                <div><b>{stats.total}</b><span>总题数</span></div>
              </>
            ) : (
              <>
                <div><b>{stats.done}</b><span>已答</span></div>
                <div><b>{stats.ok}</b><span>答对</span></div>
                <div><b>{stats.rate !== null ? `${stats.rate}%` : '—'}</b><span>正确率</span></div>
              </>
            )}
          </div>

          {onSubmit && <button type="button" className="bh-btn bh-btn-grape bh-btn-block" disabled={busy} onClick={onSubmit}>
            交卷看结果
          </button>}
        </>
      )}
    </div>
  )
}

function QuestionHistoryCard({ questionId, isCustom, isComprehensive }: { questionId?: string; isCustom: boolean; isComprehensive?: boolean }) {
  const userId = useAuth((s) => s.user?.id)
  const savedAnswers = usePracticeStore((s) => s.answers)
  const query = useQuery({
    queryKey: ['question-history', userId, questionId],
    queryFn: () => practiceApi.questionHistory(questionId!),
    enabled: !USE_MOCK && !isCustom && Boolean(questionId),
  })

  const items: QuestionHistoryItem[] = useMemo(() => {
    if (isCustom || !questionId) return []
    if (!USE_MOCK) return query.data?.items ?? []
    const rec = savedAnswers[questionId]
    return rec ? [{ pick: rec.pick, ok: rec.ok, at: rec.at, source: rec.source?.title ?? '单题练习' }] : []
  }, [isCustom, questionId, query.data?.items, savedAnswers])

  const okCount = items.filter((item) => item.ok).length
  const wrongCount = items.filter((item) => item.ok === false).length
  const pending = items.length - okCount - wrongCount
  const summary = isCustom
    ? '自建题'
    : !USE_MOCK && query.isLoading
      ? '加载中'
      : items.length > 0
        ? `共 ${items.length} 次 · 对 ${okCount} / 错 ${wrongCount}${pending ? ` / 未评分 ${pending}` : ''}`
        : '0 次'

  return (
    <div className="bh-sheet">
      <div className="bh-sheet-head">
        <b>历史记录</b>
        <span>{summary}</span>
      </div>
      {isCustom ? (
        <div className={historyStyles.empty}>自建题暂无作答记录</div>
      ) : !USE_MOCK && query.isLoading ? (
        <div className={historyStyles.empty}>正在加载历史记录…</div>
      ) : !USE_MOCK && query.isError ? (
        <div className={historyStyles.error} role="alert">
          <span>{query.error instanceof Error ? query.error.message : '历史记录加载失败'}</span>
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void query.refetch()}>重试</button>
        </div>
      ) : items.length === 0 ? (
        <div className={historyStyles.empty}>暂无作答记录</div>
      ) : (
        <div className={historyStyles.list}>
          {items.map((item, idx) => (
            <div key={`${item.at}-${idx}`} className={historyStyles.item}>
              <div className={historyStyles.row}>
                <span className={`${historyStyles.badge} ${item.ok === null ? '' : item.ok ? historyStyles.isOk : historyStyles.isBad}`}>
                  {item.ok === null ? '未评分' : item.ok ? '✓ 正确' : '✕ 错误'}
                </span>
                <span className={historyStyles.pick}>{isComprehensive ? item.pick : `选 ${item.pick}`}</span>
              </div>
              <div className={historyStyles.meta}>
                <span className={historyStyles.source} title={item.source}>{item.source}</span>
                <span className={historyStyles.time}>{fromNow(item.at)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function PracticePage() {
  const [params] = useSearchParams()
  const mine = useMatch(practiceMinePath) !== null
  const comprehensive = useMatch(practiceOfficialComprehensivePath) !== null
  if (!mine && params.get('mode') === 'redo-all') return <PracticeQuestions />
  const kind = params.get('kind')
  return <PracticeOverview section={mine ? 'mine' : 'official'}
    kind={comprehensive || kind === 'comprehensive' ? 'comprehensive' : kind === 'choice' ? 'choice' : 'all'} />
}

export function PracticeQuestions({ attempt, questionId, updateAttempt, library, mistakesPaper, preview = false }: {
  attempt?: PracticeAttempt & { questions: Question[] }
  preview?: boolean
  questionId?: string
  updateAttempt?: (changes: Partial<PracticeAttempt>) => void
  library?: {
    code: string
    questions?: Question[]
    backTo?: string
    backLabel?: string
    iconRoute?: string
    questionPath?: (q: Question) => string
  } | { customQuestion: CustomQuestion }
  mistakesPaper?: {
    questions: Question[]
    backTo: string
    questionPath: (q: Question) => string
  }
}) {
  const customQuestion = library && 'customQuestion' in library ? library.customQuestion : undefined
  const libraryCode = library && 'code' in library ? library.code : undefined
  const libraryMeta = library && 'code' in library ? library : undefined
  const canPickInLibrary = Boolean(library && libraryMeta?.iconRoute !== '/records')
  const isComprehensivePaper = Boolean(attempt?.paper.key.startsWith('comprehensive-'))
  const allCatalog = usePracticeStore((state) => state.questions)
  const catalog = useMemo(
    () => (library ? allCatalog : allCatalog.filter((q) => q.type !== '综合题')),
    [allCatalog, library],
  )
  const historicalQuestions = useQuestionsWithHistory()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const redoAll = !library && !mistakesPaper && !isComprehensivePaper && !attempt && !questionId && searchParams.get('mode') === 'redo-all'
  const legacyQuestion = catalog.some((question) => question.id === questionId)
    ? undefined
    : historicalQuestions.find((question) => question.id === questionId)
  const questions = useMemo(
    () => mistakesPaper?.questions ?? attempt?.questions ?? (legacyQuestion ? [...catalog, legacyQuestion] : catalog),
    [mistakesPaper?.questions, attempt?.questions, catalog, legacyQuestion],
  )
  const hasWrittenQuestions = Boolean(attempt && questions.some((q) => q.type === '综合题'))
  const subjects = ['全部', ...new Set(questions.map((question) => question.subject))]
  const contentRef = useReveal<HTMLDivElement>()
  const pageRef = useRef<HTMLElement>(null)
  const questionRef = useRef<HTMLElement>(null)

  const savedAnswers = usePracticeStore((s) => s.answers)
  const round = usePracticeStore((s) => s.round)
  const [reviewAnswers, setReviewAnswers] = useState<Record<string, AnswerRecord>>({})
  const answers = mistakesPaper ? reviewAnswers : (attempt?.answers ?? (redoAll ? round?.answers ?? {} : savedAnswers))
  const favorites = usePracticeStore((s) => s.favorites)
  const answerQuestion = usePracticeStore((s) => s.answerQuestion)
  const wrong = usePracticeStore((s) => s.wrong)
  const addWrong = usePracticeStore((s) => s.addWrong)
  const toggleFavorite = usePracticeStore((s) => s.toggleFavorite)

  const [localSubject, setSubject] = useState(() => searchParams.get('subject') ?? '全部')
  const requestedSubject = searchParams.get('subject')
  const routeQuestion = questionId ? questions.find((question) => question.id === questionId) : undefined
  const subject = questionId ? (routeQuestion?.subject === requestedSubject ? requestedSubject : '全部') : localSubject
  const [localCur, setCur] = useState(() => {
    if (attempt) return attempt.submitted ? 0 : attempt.position
    if (!redoAll || !round) return 0
    const next = questions.findIndex((question) => !round.answers[question.id])
    return next === -1 ? 0 : next
  })
  const [redoId, setRedoId] = useState<string | null>(null)
  const [savingAnswer, setSavingAnswer] = useState(false)
  const [savingPosition, setSavingPosition] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [now, setNow] = useState(Date.now)
  const autoSubmitRequested = useRef(false)
  const [savingFavorite, setSavingFavorite] = useState(false)
  const [savingWrong, setSavingWrong] = useState(false)
  const [submitOpen, setSubmitOpen] = useState(false)
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false)
  const mobileSheetTarget = useRef<number>()
  const [aiFor, setAiFor] = useState<string | null>(null)
  const [aiTyped, setAiTyped] = useState('')
  const [libraryPick, setLibraryPick] = useState<string>()

  useEffect(() => {
    setRedoId(questionId && searchParams.get('redo') === '1' ? questionId : null)
  }, [questionId, searchParams])

  const list = useMemo(() => (mistakesPaper || attempt || subject === '全部' ? questions : questions.filter((q) => q.subject === subject)),
    [mistakesPaper, attempt, questions, subject])
  const cur = questionId ? list.findIndex((question) => question.id === questionId) : localCur
  const groups = useMemo(() => getAnswerSheetGroups(list, attempt?.paper), [list, attempt?.paper])
  const sheetOrder = useMemo(() => groups.flatMap(({ indices }) => indices), [groups])
  const sheetIndex = sheetOrder.indexOf(cur)
  const cardPageSize = ANSWER_CARD_PAGE_SIZE
  const currentPage = attempt ? 1 : Math.floor(Math.max(sheetIndex, 0) / cardPageSize) + 1

  // 换科目后把当前题号收进范围内
  useEffect(() => {
    setCur((prev) => Math.min(prev, Math.max(0, list.length - 1)))
  }, [list.length])

  const [cardPage, setCardPage] = useState(currentPage)
  const cardPageCount = attempt ? 1 : Math.max(1, Math.ceil(list.length / cardPageSize))

  useEffect(() => {
    setCardPage(currentPage)
  }, [cur, currentPage, subject])

  const question = customQuestion ? undefined : list[cur]
  const isWrittenQuestion = Boolean(attempt && question?.type === '综合题')
  const writtenId = isWrittenQuestion && !attempt?.submitted ? question?.id : undefined
  const writtenDraft = useAnswerDraft(attempt && writtenId ? `practice.${attempt.id}.${writtenId}` : undefined,
    writtenId ? attempt?.written?.[writtenId]?.parts ?? [] : [], attempt?.deadlineAt, async (parts, base) => {
    if (!attempt || !writtenId || !updateAttempt) throw new Error('作答轮次已变化，请刷新')
    const saved = preview
      ? (parts.some((part) => part.trim()) ? { parts } : undefined)
      : await practicePapersApi.saveWritten(attempt.id, writtenId, parts, base)
    const next = { ...attempt.written }
    if (saved) next[writtenId] = saved
    else delete next[writtenId]
    updateAttempt({ written: next })
    return saved?.parts ?? []
  })
  const { flush: persistWritten, trySave, markSubmitted } = writtenDraft
  // Submission updates the current attempt before the result route takes over. Only that route owns grading.
  const resultAttempt = !preview && searchParams.has('round') ? attempt : undefined
  const { requests: writtenGrades, retry: retryWrittenGrade, refreshFailed, refresh } = useWrittenGrades(resultAttempt, questions, question?.id)
  const rawOptions: (Pick<QuestionOption, 'key' | 'text'> & Partial<Pick<QuestionOption, 'analysis' | 'figures'>>)[] = customQuestion
    ? customQuestion.type === 'judge'
      ? [{ key: 'true', text: '正确' }, { key: 'false', text: '错误' }]
      : customQuestion.options ?? []
    : question?.options ?? []
  const paperSettings = attempt?.paper.settings ?? null
  const defaultExpandAnalysis = useAuth((state) => state.user?.settings?.autoExpandAnalysis === true)
  const expandAnalysis = (paperSettings?.gradingMode === 'after_submit' ? undefined : paperSettings?.autoExpandAnalysis)
    ?? defaultExpandAnalysis
  const showQuestionTags = paperSettings?.showQuestionTags !== false
  const provideAnalysis = paperSettings?.provideAnalysis !== false
  const mockPending = Boolean(attempt && !attempt.submitted && paperSettings?.gradingMode === 'after_submit')
  const options = useMemo(() => {
    return question && !customQuestion ? paperOptions(rawOptions, attempt, question.id) : rawOptions
  }, [rawOptions, attempt, question, customQuestion])
  const displayOptionKey = (key: string) => {
    if (!paperSettings?.shuffleOptions || !attempt || customQuestion) return key
    const idx = options.findIndex((o) => o.key === key)
    return idx >= 0 ? (DISPLAY_OPTION_KEYS[idx] ?? key) : key
  }
  const correctAnswer = customQuestion ? customQuestion.answer : question?.answer
  const officialNumbers = Boolean(attempt?.paper.key.startsWith('year-') || attempt?.paper.key.startsWith('comprehensive-year-'))
  const number = officialNumbers ? question?.number ?? cur + 1 : cur + 1
  const busy = savingAnswer || savingPosition || submitting
  const attemptId = attempt?.id
  const submitted = attempt?.submitted
  const reviewListRef = useRef<HTMLDivElement>(null)
  const reviewJumpScroll = useRef<number>()
  const jumpToReviewedQuestion = useCallback((index: number) => {
    const target = reviewListRef.current?.querySelector<HTMLElement>(`[data-result-index="${index}"]`)
    if (!target) return
    setCur(index)
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'start', behavior: 'instant' })
    reviewJumpScroll.current = window.scrollY
  }, [])

  useEffect(() => {
    if (!submitted) return
    const nodes = [...(reviewListRef.current?.querySelectorAll<HTMLElement>('[data-result-index]') ?? [])]
    if (!nodes.length) return
    let frame = 0
    function updateActiveQuestion() {
      frame = 0
      if (reviewJumpScroll.current === window.scrollY) return
      reviewJumpScroll.current = undefined
      const readingLine = Math.min(144, window.innerHeight / 3)
      let lower = 0
      let upper = nodes.length - 1
      while (lower < upper) {
        const middle = Math.ceil((lower + upper) / 2)
        if (nodes[middle].getBoundingClientRect().top <= readingLine) lower = middle
        else upper = middle - 1
      }
      setCur(sheetOrder[lower])
    }
    function onScroll() {
      if (!frame) frame = window.requestAnimationFrame(updateActiveQuestion)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [sheetOrder, submitted])
  const deadlineAt = attempt?.deadlineAt
  const timeLimitMinutes = attempt?.paper.timeLimitMinutes
  const remaining = preview && timeLimitMinutes != null ? timeLimitMinutes * 60
    : deadlineAt == null ? null : Math.max(0, Math.ceil((deadlineAt - now) / 1000))
  const expired = remaining === 0
  const practiceHome = attempt?.paper.key.startsWith('mine-') ? practiceMinePath
    : attempt ? practiceOfficialListPath(practicePaperKind(attempt.paper.key)) : practiceOfficialPath
  const record = question && redoId !== question.id ? answers[question.id] : undefined
  const optionsDisabled = library ? !canPickInLibrary : Boolean((!mockPending && record) || busy || submitted || expired)
  const [previewFavorites, setPreviewFavorites] = useState<Record<string, boolean>>({})
  const [previewWrong, setPreviewWrong] = useState<string[]>([])
  const isFavorite = question ? (previewFavorites[question.id] ?? favorites.includes(question.id)) : false

  // 切题时清掉 AI 讲题内容
  useEffect(() => {
    setAiFor(null)
    setAiTyped('')
  }, [question?.id])

  const aiText = (aiFor && questions.find((q) => q.id === aiFor)?.ai)
    || '这道题的关键是抓住定义之间的数量关系。'

  // AI 讲题：模拟打字机，2 字 / 22ms，与旧站节奏一致
  useEffect(() => {
    if (!aiFor) return
    const target = questions.find((q) => q.id === aiFor)
    const text = target?.ai ?? '这道题的关键是抓住定义之间的数量关系。'
    let i = 0
    setAiTyped('')
    const timer = window.setInterval(() => {
      i += 2
      setAiTyped(text.slice(0, i))
      if (i >= text.length) window.clearInterval(timer)
    }, 22)
    return () => window.clearInterval(timer)
  }, [questions, aiFor])

  const objectiveStats = summarize(list, answers)
  const stats = hasWrittenQuestions ? {
    ...objectiveStats,
    done: objectiveStats.done + Object.keys(attempt?.written ?? {}).length +
      (writtenId && writtenDraft.parts ? Number(writtenDraft.parts.some((part) => part.trim())) - Number(Boolean(attempt?.written?.[writtenId])) : 0),
  } : objectiveStats
  const scoreSummary = useMemo(() => {
    if (!paperSettings) return null
    const hasCustomScoring = Boolean(
      paperSettings.defaultPoints
      || (paperSettings.points && Object.keys(paperSettings.points).length > 0)
      || (paperSettings.passPercent ?? 0) > 0,
    )
    if (!hasCustomScoring) return null
    let totalPoints = 0
    let earnedPoints = 0
    for (const q of list) {
      if (q.type === '综合题') continue
      const pts = paperQuestionPoints(paperSettings, q.id)
      totalPoints += pts
      if (answers[q.id]?.ok) earnedPoints += pts
    }
    if (totalPoints === 0) return null
    const passPercent = hasWrittenQuestions ? 0 : paperSettings.passPercent ?? 0
    const passScore = passPercent > 0 ? Math.ceil((totalPoints * passPercent) / 100) : 0
    const passed = passPercent > 0 ? earnedPoints >= passScore : null
    return { totalPoints, earnedPoints, passPercent, passScore, passed }
  }, [paperSettings, list, answers, hasWrittenQuestions])

  function choiceClass(key: string): string {
    if (library) return libraryPick === key ? 'bh-opt is-pick' : 'bh-opt'
    if (mockPending) {
      return record?.pick === key ? 'bh-opt is-pick' : 'bh-opt'
    }
    if ((record || submitted) && key === correctAnswer) return 'bh-opt is-right'
    if (key === record?.pick) return 'bh-opt is-wrong'
    return 'bh-opt'
  }

  async function handlePick(key: string) {
    if (optionsDisabled || (deadlineAt != null && Date.now() >= deadlineAt)) return
    if (library) {
      setLibraryPick(key)
      return
    }
    if (!question) return
    if (preview || (USE_MOCK && mockPending)) {
      const answer = { pick: key, ok: !mockPending && key === correctAnswer, at: Date.now() }
      if (!preview && attempt) saveDemoPracticeAnswer(attempt.id, question.id, answer)
      updateAttempt?.({ answers: { ...answers, [question.id]: answer } })
      setRedoId(null)
      return
    }
    setSavingAnswer(true)
    try {
      const result = await answerQuestion(question, key, attempt?.id ?? (redoAll ? round?.id : undefined))
      if (mistakesPaper) {
        setReviewAnswers((prev) => ({ ...prev, [question.id]: { pick: key, ok: result.ok, at: Date.now() } }))
      } else if (attempt) {
        const answer = { pick: key, ok: result.ok, at: Date.now() }
        saveDemoPracticeAnswer(attempt.id, question.id, answer)
        updateAttempt?.({ answers: { ...answers, [question.id]: answer } })
      }
      setRedoId(null)
      if (result.removedFromWrong) toast('已从错题本移除这道题', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '提交失败，请重试', 'error')
    } finally {
      setSavingAnswer(false)
    }
  }

  async function handleFavorite(target: Question) {
    if (savingFavorite) return
    if (preview) {
      const favorite = previewFavorites[target.id] ?? favorites.includes(target.id)
      setPreviewFavorites((previous) => ({ ...previous, [target.id]: !favorite }))
      toast(favorite ? '已取消收藏' : '已收藏')
      return
    }
    setSavingFavorite(true)
    try {
      const nowFavorite = await toggleFavorite(target.id)
      toast(nowFavorite ? '已收藏' : '已取消收藏')
    } catch (error) {
      toast(error instanceof Error ? error.message : '收藏更新失败，请重试', 'error')
    } finally {
      setSavingFavorite(false)
    }
  }

  async function handleAddWrong(target: Question) {
    if (savingWrong) return
    if (preview) {
      setPreviewWrong((previous) => [...previous, target.id])
      toast('已加入错题本', 'ok')
      return
    }
    setSavingWrong(true)
    try {
      await addWrong(target.id)
      toast('已加入错题本', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '收录失败，请重试', 'error')
    } finally {
      setSavingWrong(false)
    }
  }

  function goPrev() {
    if (cur > 0) void selectQuestion(cur - 1)
    else toast('已经是第一题')
  }

  function goNext() {
    if (cur < list.length - 1) void selectQuestion(cur + 1)
    else toast('已经是最后一题')
  }

  async function selectQuestion(index: number, scroll = false) {
    if (busy) return
    if (index === cur) {
      if (scroll && attempt) questionRef.current?.scrollIntoView({ block: 'start' })
      return
    }
    if (attempt && !attempt.submitted) {
      setSavingPosition(true)
      try {
        await persistWritten()
        if (!preview) await practicePapersApi.move(attempt.id, index)
        updateAttempt?.({ position: index })
      } catch (error) {
        toast(error instanceof Error ? error.message : '进度保存失败，请重试', 'error')
        return
      } finally {
        setSavingPosition(false)
      }
    }
    if (questionId) openQuestion(list[index].id, subject)
    else setCur(index)
    if (scroll) {
      if (attempt) questionRef.current?.scrollIntoView({ block: 'start' })
      else window.scrollTo({ top: 0 })
    }
  }

  function openQuestion(id: string, nextSubject: string) {
    if (mistakesPaper) {
      const target = mistakesPaper.questions.find((item) => item.id === id)
      if (target) navigate(mistakesPaper.questionPath(target))
      return
    }
    const params = new URLSearchParams(searchParams)
    if (id !== questionId) params.delete('redo')
    if (nextSubject === '全部') params.delete('subject')
    else params.set('subject', nextSubject)
    navigate(withSearch(practiceQuestionPath(id), params))
  }

  const submitAttempt = useCallback(async () => {
    if (!attemptId || busy || submitted) return
    setSubmitting(true)
    try {
      if (expired) await trySave()
      else await persistWritten()
      if (preview) {
        const graded = { ...answers }
        for (const question of questions) {
          const answer = answers[question.id]
          if (answer) graded[question.id] = { ...answer, ok: answer.pick === question.answer }
        }
        updateAttempt?.({ submitted: true, answers: graded })
      } else {
        const result = expired && !USE_MOCK
          ? await practicePapersApi.submitExpired(attemptId)
          : await submitPracticePaper(attemptId)
        if (!result.submitted) {
          const current = Date.now()
          autoSubmitRequested.current = false
          setNow(current)
          updateAttempt?.({ deadlineAt: current + result.remainingMs })
          setSubmitOpen(false)
          return
        }
        markSubmitted()
        updateAttempt?.(result)
      }
      const token = useAuth.getState().token
      if (!preview && !USE_MOCK && token) void loadPracticeSnapshot().catch(() => toast('练习记录刷新失败，请稍后刷新页面', 'error'))
      setSubmitOpen(false)
    } catch (error) {
      if (expired) setSubmitOpen(true)
      toast(error instanceof Error ? error.message : '交卷失败，请重试', 'error')
    } finally {
      setSubmitting(false)
    }
  }, [answers, attemptId, busy, expired, markSubmitted, persistWritten, preview, questions, submitted, trySave, updateAttempt])

  useEffect(() => {
    if (deadlineAt == null || submitted) return
    setNow(Date.now())
    const timer = window.setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current >= deadlineAt) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [deadlineAt, submitted])

  useEffect(() => {
    if (!expired || submitted || busy || autoSubmitRequested.current) return
    autoSubmitRequested.current = true
    setMobileSheetOpen(false)
    setSubmitOpen(false)
    void submitAttempt()
  }, [expired, submitted, busy, submitAttempt])

  const answerOption = options.find((o) => o.key === correctAnswer)
  const pickedOption = record ? options.find((o) => o.key === record.pick) : undefined
  const analysis = customQuestion ? customQuestion.analysis : question?.ai
  const answerAnalysis = <QuestionAnalysis option={answerOption?.analysis} analysis={analysis} />
  const showingAi = question !== undefined && aiFor === question.id
  const inWrong = question ? previewWrong.includes(question.id) || wrong.some((item) => item.id === question.id) : false

  function renderWrittenQuestion(item: Question) {
    return <PracticeWrittenAnswer
      question={item} parts={writtenId === item.id ? writtenDraft.parts : undefined} saved={attempt?.written?.[item.id]}
      request={writtenGrades[item.id]} submitted={Boolean(submitted)} busy={busy || expired} preview={preview} provideAnalysis={provideAnalysis}
      onChange={(parts) => writtenDraft.change(parts, deadlineAt != null && deadlineAt - Date.now() < 3000)}
      onRetry={() => retryWrittenGrade(item.id)}
    />
  }

  useEffect(() => {
    if (submitOpen || mobileSheetOpen) return

    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return
      const page = pageRef.current
      const target = event.target
      if (!page || !(target instanceof Element)) return
      if (target !== document.body && target !== document.documentElement && !page.contains(target)) return
      if (target.closest('input, textarea, select, [contenteditable], [role="combobox"], [role="listbox"], [role="menu"], [role="dialog"]')) return

      const arrow = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
      if (arrow ? event.shiftKey : !/^[a-z]$/i.test(event.key)) return
      if (submitted && arrow) {
        const index = sheetOrder[sheetIndex + (event.key === 'ArrowLeft' ? -1 : 1)]
        if (index === undefined) return
        event.preventDefault()
        jumpToReviewedQuestion(index)
        return
      }
      const key = arrow ? event.key : event.key.toUpperCase()
      const button = page.querySelector<HTMLButtonElement>(`button[aria-keyshortcuts="${key}"]:not(:disabled)`)
      if (!button) return
      event.preventDefault()
      button.click()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [jumpToReviewedQuestion, mobileSheetOpen, sheetIndex, sheetOrder, submitted, submitOpen])

  useEffect(() => {
    if (!mobileSheetOpen) return
    const desktop = window.matchMedia('(min-width: 1024px)')
    const closeOnDesktop = () => {
      if (desktop.matches) setMobileSheetOpen(false)
    }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [mobileSheetOpen])

  function selectFromSheet(index: number) {
    if (submitted) jumpToReviewedQuestion(index)
    else void selectQuestion(index, true)
  }

  function renderAnswerSheet(inDialog = false) {
    return <AnswerSheet
      items={list}
      answers={answers}
      written={attempt?.written}
      cur={cur}
      page={Math.min(cardPage, cardPageCount)}
      pageSize={cardPageSize}
      pageCount={cardPageCount}
      stats={stats}
      officialNumbers={officialNumbers}
      busy={busy}
      paper={attempt?.paper}
      groups={groups}
      hideSummary={Boolean(mistakesPaper || submitted)}
      hideFeedback={mockPending || (hasWrittenQuestions && !objectiveStats.done)}
      inDialog={inDialog}
      onSelect={inDialog ? (index) => {
        mobileSheetTarget.current = index
        setMobileSheetOpen(false)
      } : selectFromSheet}
      onPage={setCardPage}
      onSubmit={attempt ? undefined : () => setSubmitOpen(true)}
    />
  }

  if (redoAll && !round) return <Navigate to="/library" replace />
  if (questionId && !routeQuestion) return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main">
      <div className="app-page-content">
        <div className="bh-empty" role="alert">找不到这道题。<Link to="/library">返回题库</Link></div>
      </div>
    </main>
  )

  return (
    <main
      ref={pageRef}
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content">
        <div className="v3-page-head">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 v41-page-title">
              <PageTitleIcon route={mistakesPaper ? '/mistakes' : libraryMeta?.iconRoute ?? '/practice'} />
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                {mistakesPaper ? '错题复习' : attempt?.paper.title ?? (library ? (libraryCode ?? String(customQuestion?.id ?? '')) : questionId ? '单题练习' : '练习')}
              </span>
            </h1>
            {mistakesPaper && (
              <p className="bh-prac-sub">错题自动组卷 · 点击即判分，不限时</p>
            )}
            {!library && !mistakesPaper && !hasWrittenQuestions && (!attempt || attempt.submitted) && <p className="bh-prac-sub">
              {attempt
                ? `本轮已交卷 · 答对 ${stats.ok} / ${stats.done} 题${scoreSummary ? ` · 得分 ${scoreSummary.earnedPoints} / ${scoreSummary.totalPoints} 分${scoreSummary.passed === null ? '' : scoreSummary.passed ? '（已及格）' : '（未及格）'}` : ''}`
                : redoAll ? '本轮重做 · 交卷后统一看结果' : '按科目专项突破，选中即判分，答错自动进错题本'}
            </p>}
            {hasWrittenQuestions && submitted && <p className="bh-prac-sub">
              本轮已交卷 · 已答 {stats.done} / {stats.total} 题
              {objectiveStats.done > 0 && ` · 选择题答对 ${objectiveStats.ok} / ${objectiveStats.done} 题`}
              {scoreSummary && ` · 选择题得分 ${scoreSummary.earnedPoints} / ${scoreSummary.totalPoints} 分`}
            </p>}
            {!submitted && remaining !== null && (
              expired ? <p className="bh-prac-sub" role="status">{submitting ? '正在确认交卷时间…' : '请确认交卷状态'}</p>
                : <p className="bh-prac-sub" role="timer">剩余时间 {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}</p>
            )}
          </div>
          {attempt ? (
            <div className={sheetStyles.headerActions}>
              {refreshFailed && <button type="button" className="bh-btn bh-btn-ghost" onClick={refresh}>重试同步练习记录</button>}
              {submitted && <Link className="bh-btn bh-btn-ghost" to={practiceHome}>
                {isComprehensivePaper ? '返回综合题' : '返回练习'}
              </Link>}
              {!submitted && <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => setSubmitOpen(true)}>交卷</button>}
            </div>
          ) : <Link className="bh-btn bh-btn-ghost" to={mistakesPaper ? mistakesPaper.backTo : library ? (libraryMeta?.backTo ?? (customQuestion ? libraryMinePath : libraryOfficialPath)) : '/mistakes'}>
            {mistakesPaper ? '返回错题本' : library ? (libraryMeta?.backLabel ?? '返回题库') : '错题本 →'}
          </Link>}
        </div>

        {!library && !mistakesPaper && !isComprehensivePaper && !attempt && <div className="bh-prac-bar">
          <div className="bh-chips bh-prac-subjects">
            {subjects.map((s) => (
              <button
                key={s}
                type="button"
                className={`bh-chip${s === subject ? ' is-on' : ''}`}
                onClick={() => {
                  if (questionId) {
                    const first = questions.find((item) => s === '全部' || item.subject === s)
                    if (first) openQuestion(first.id, s)
                  } else {
                    setSubject(s)
                    setCur(0)
                  }
                }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>}

        {submitted && attempt && !preview && list.map((item, i) => item.type === '综合题' &&
          <UnsubmittedAnswer key={item.id} scope={`practice.${attempt.id}.${item.id}`}
            number={officialNumbers ? item.number ?? i + 1 : i + 1} saved={attempt.written?.[item.id]?.parts} />)}

        {attempt && <div className={sheetStyles.mobileSheetToolbar} data-reveal="off">
          <button type="button" className="bh-btn bh-btn-ghost" aria-haspopup="dialog" aria-expanded={mobileSheetOpen}
            onClick={() => setMobileSheetOpen(true)}>答题卡</button>
        </div>}

        <div className={`bh-prac${submitted ? ` ${sheetStyles.reviewLayout}` : ''}`}>
          {attempt?.submitted ? (
            <div className={sheetStyles.reviewList} ref={reviewListRef} data-reveal="off">
              {groups.map(({ title, indices }, groupIndex) => (
                <section key={groupIndex} className={`v3-card ${sheetStyles.reviewGroup}`} aria-label={title || '试卷题目'}>
                  <header className={sheetStyles.reviewGroupHeader}>
                    <h2>{title || '试卷题目'}</h2>
                    <span>{indices.length} 题</span>
                  </header>
                  {indices.map((index) => {
                    const item = list[index]
                    const itemNumber = officialNumbers ? item.number ?? index + 1 : index + 1
                    const favorite = previewFavorites[item.id] ?? favorites.includes(item.id)
                    const inWrongbook = previewWrong.includes(item.id) || wrong.some(({ id }) => id === item.id)
                    return (
                      <article key={item.id} tabIndex={-1} aria-label={`第 ${itemNumber} 题`} className={sheetStyles.reviewQuestion}
                        data-result-index={index}>
                        <div className={sheetStyles.reviewQuestionHead}>
                          <h3>第 {itemNumber} 题</h3>
                          {showQuestionTags && <>
                            <span className={tagChipStyles.chip} data-tone="orange">{item.type}</span>
                            <span className={tagChipStyles.chip} data-tone="blue">{item.subject}</span>
                            {item.level !== '未标注' && <span className={tagChipStyles.chip}
                              data-tone={item.level === '较难' ? 'red' : item.level === '中等' ? 'amber' : undefined}>{levelLabel(item.level)}</span>}
                            {item.year !== undefined && <span className={tagChipStyles.chip} data-tone="orange">{item.year} 年</span>}
                            {item.topics?.filter((topic) => topic !== item.subject).map((topic, topicIndex) => (
                              <span key={`${topic}-${topicIndex}`} className={tagChipStyles.chip} data-tone="blue" title={topic}>{topic}</span>
                            ))}
                          </>}
                          <FavoriteQuestionButton active={favorite} disabled={savingFavorite} onClick={() => void handleFavorite(item)} />
                        </div>
                        <QuestionMarkdown className="bh-q-stem" text={item.stem} figures={item.figures} />
                        {item.type === '综合题' ? <>
                          {renderWrittenQuestion(item)}
                          {provideAnalysis && <ReviewAnalysis className="bh-q-result" initiallyOpen={defaultExpandAnalysis}>
                            <QuestionAnalysis analysis={item.ai} />
                          </ReviewAnalysis>}
                        </> : <ReviewedObjectiveQuestion question={item} attempt={attempt} openAnalysis={expandAnalysis}
                          inWrong={inWrongbook} />}
                      </article>
                    )
                  })}
                </section>
              ))}
              {!list.length && <div className="bh-empty">这份试卷暂无题目</div>}
            </div>
          ) : <section className={`bh-q-card ${sheetStyles.questionAnchor}`} ref={questionRef}>
            <div className="bh-q-top">
              {!library && (
                <span className="bh-q-idx">
                  第 <b>{number}</b> 题<em> / 共 {list.length} 题</em>
                </span>
              )}
              {(library || showQuestionTags) && (question || customQuestion) && (
                <div className={historyStyles.tagsWrap}>
                  {question ? (
                    <>
                      {question.level !== '未标注' && (
                        <span
                          className={tagChipStyles.chip}
                          data-tone={question.level === '较难' ? 'red' : question.level === '中等' ? 'amber' : undefined}
                        >
                          {levelLabel(question.level)}
                        </span>
                      )}
                      {[...new Set([question.subject, ...(question.topics ?? [])])].filter(Boolean).map((tag) => (
                        <span key={tag} className={tagChipStyles.chip} data-tone="blue" title={tag}>{tag}</span>
                      ))}
                      {question.year !== undefined && (
                        <span className={tagChipStyles.chip} data-tone="orange">{question.year === 2027 ? '2027年' : `${question.year} 年`}</span>
                      )}
                      <span className={tagChipStyles.chip} data-tone="orange">
                        {library && question.type !== '综合题' ? '选择题' : question.type}
                      </span>
                      {question.number !== undefined && (
                        <span className={tagChipStyles.chip} data-tone="orange">第 {question.number} 题</span>
                      )}
                    </>
                  ) : customQuestion ? (
                    <>
                      <span className={tagChipStyles.chip} data-tone="amber">难度 {customQuestion.difficulty}</span>
                      {[...new Set([customQuestion.subject, ...customQuestion.topics])].filter(Boolean).map((tag) => (
                        <span key={tag} className={tagChipStyles.chip} data-tone="blue" title={tag}>{tag}</span>
                      ))}
                      <span className={tagChipStyles.chip} data-tone="orange">{customQuestionTypes[customQuestion.type]}</span>
                    </>
                  ) : null}
                </div>
              )}
              {question && <FavoriteQuestionButton active={isFavorite} disabled={savingFavorite} onClick={() => void handleFavorite(question)} />}
            </div>

            <QuestionMarkdown className="bh-q-stem" text={customQuestion?.stem ?? question?.stem ?? '这个科目下暂时没有题目'} figures={question?.figures} />

            {options.length > 0 && (
              <div className="bh-q-opts">
                {options.map((o, idx) => {
                  const visibleKey = customQuestion?.type === 'judge' ? DISPLAY_OPTION_KEYS[idx] : displayOptionKey(o.key)
                  const label = visibleKey || DISPLAY_OPTION_KEYS[idx] || o.key
                  return (
                    <button
                      key={o.key}
                      type="button"
                      className={choiceClass(o.key)}
                      aria-keyshortcuts={!optionsDisabled && /^[a-z]$/i.test(label) ? label.toUpperCase() : undefined}
                      aria-pressed={canPickInLibrary ? libraryPick === o.key : mockPending ? record?.pick === o.key : undefined}
                      disabled={optionsDisabled}
                      onClick={() => handlePick(o.key)}
                    >
                      <span className="bh-opt-k">{label}</span>
                      <QuestionMarkdown text={o.text} figures={o.figures} />
                    </button>
                  )
                })}
              </div>
            )}

            {!library && !isWrittenQuestion && !mockPending && (showingAi ? (
              <div className="bh-q-result is-ai">
                <div className="bh-q-result-head">
                  <span className="bh-q-result-badge">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"
                      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M11 2.8a1 1 0 0 1 1.97 0l1.05 5.56a2 2 0 0 0 1.6 1.59l5.55 1.05a1 1 0 0 1 0 1.97l-5.56 1.05a2 2 0 0 0-1.59 1.59L13 21.17a1 1 0 0 1-1.97 0l-1.05-5.56a2 2 0 0 0-1.59-1.59L2.83 13a1 1 0 0 1 0-1.97l5.56-1.05a2 2 0 0 0 1.59-1.59z" />
                    </svg>
                    AI 讲题
                  </span>
                  <span className="bh-q-result-actions">
                    <button type="button" onClick={() => setAiFor(null)}>收起</button>
                  </span>
                </div>
                <p className="bh-q-result-text">
                  {aiTyped}
                  {aiTyped.length < aiText.length && <span className="bh-q-caret" aria-hidden="true" />}
                </p>
              </div>
            ) : record ? (
              <div className={`bh-q-result${record.ok ? ' is-ok' : ' is-bad'}`}>
                <div className="bh-q-result-head">
                  <span className="bh-q-result-badge">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"
                      strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {record.ok ? <path d="m4.5 12.5 5 5 10-11" /> : <><path d="m6 6 12 12" /><path d="M18 6 6 18" /></>}
                    </svg>
                    <b>{record.ok ? '回答正确' : '回答错误'}</b>
                    {!library && !record.ok && <span>正确答案 {question?.answer ? displayOptionKey(question.answer) : ''}</span>}
                  </span>
                  <span className="bh-q-result-actions">
                    {!record.ok && question && (
                      inWrong
                        ? <span className="bh-q-result-flag">已在错题本</span>
                        : savedAnswers[question.id]?.ok === false &&
                          <button type="button" disabled={savingWrong} onClick={() => void handleAddWrong(question)}>加入错题本</button>
                    )}
                    {!attempt && <button type="button" onClick={() => {
                      if (question) setRedoId(question.id)
                      setAiFor(null)
                    }}>重做</button>}
                  </span>
                </div>

                {provideAnalysis && <details key={question?.id} className="mt-3" open={expandAnalysis}>
                  <summary className="cursor-pointer">答案解析</summary>
                  {!record.ok && pickedOption?.analysis && (
                    <div className="bh-q-result-note">你选了 {displayOptionKey(record.pick)}<QuestionMarkdown text={pickedOption.analysis} /></div>
                  )}
                  {answerAnalysis}
                </details>}
              </div>
            ) : null)}

            {isWrittenQuestion && question && renderWrittenQuestion(question)}
            {writtenId && (!preview || writtenDraft.conflictPanel) && (writtenDraft.error ? (
              <div className="bh-q-result-actions">
                <span role="alert">答案未保存，{writtenDraft.error}</span>
                {!expired && !writtenDraft.conflictPanel && <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => void trySave()}>重试保存</button>}
              </div>
            ) : (writtenDraft.parts || attempt?.written?.[writtenId]) &&
              <p className="bh-hint" role="status">{writtenDraft.dirty ? '正在保存…' : '本题已保存'}</p>)}
            {!expired && writtenDraft.conflictPanel}
            {writtenDraft.leaveDialog}

            {mistakesPaper && question?.type === '综合题' && (
              <details className="bh-q-result">
                <summary className="cursor-pointer">答案解析</summary>
                {answerAnalysis}
              </details>
            )}

            {library ? (
              <details className="bh-q-result">
                <summary className="cursor-pointer">答案解析</summary>
                {correctAnswer && <div className="bh-q-result-text">
                  <b>正确答案</b>
                  {customQuestion?.type === 'judge' ? answerOption?.text : <QuestionMarkdown text={correctAnswer} />}
                </div>}
                {customQuestion?.referenceAnswer && <div className="bh-q-result-text">
                  <b>参考答案</b><QuestionMarkdown text={customQuestion.referenceAnswer} />
                </div>}
                {customQuestion?.scorePoints && <div className="bh-q-result-text">
                  <b>评分点</b>
                  <ol>{customQuestion.scorePoints.map((point, index) => <li key={index}>{point}</li>)}</ol>
                </div>}
                {answerAnalysis}
              </details>
            ) : <div className="bh-q-foot">
              <button type="button" className="bh-btn bh-btn-ghost" aria-keyshortcuts="ArrowLeft" disabled={busy || cur <= 0} onClick={goPrev}>← 上一题</button>
              <div className="bh-q-foot-main">
                {!attempt && !mistakesPaper && !isComprehensivePaper && <button
                  type="button"
                  className="bh-btn bh-btn-ghost"
                  onClick={() => question && setAiFor(question.id)}
                >
                  AI 讲题
                </button>}
                <button type="button" className="bh-btn bh-btn-grape" aria-keyshortcuts="ArrowRight" disabled={busy || cur >= list.length - 1} onClick={goNext}>下一题 →</button>
              </div>
            </div>}
          </section>}

          <aside className={`bh-q-side${attempt ? ` ${sheetStyles.paperAside}` : ''}`} data-reveal={attempt ? 'off' : undefined}>
            {library ? (
              <div className={historyStyles.sideStack}>
                <QuestionHistoryCard
                  questionId={question?.id}
                  isCustom={Boolean(customQuestion)}
                  isComprehensive={question?.type === '综合题'}
                />
                {!customQuestion && question && (() => {
                  const navList = libraryMeta?.questions ?? allCatalog
                  const toPath = libraryMeta?.questionPath ?? libraryQuestionPath
                  const idx = navList.findIndex((item) => item.id === question.id)
                  const prevQ = idx > 0 ? navList[idx - 1] : undefined
                  const nextQ = idx >= 0 && idx < navList.length - 1 ? navList[idx + 1] : undefined
                  return (
                    <div className={historyStyles.pagerNav}>
                      <button
                        type="button"
                        className="bh-btn bh-btn-ghost"
                        aria-keyshortcuts="ArrowLeft"
                        disabled={!prevQ}
                        onClick={() => prevQ && navigate(toPath(prevQ))}
                      >
                        ← 上一题
                      </button>
                      <button
                        type="button"
                        className="bh-btn bh-btn-ghost"
                        aria-keyshortcuts="ArrowRight"
                        disabled={!nextQ}
                        onClick={() => nextQ && navigate(toPath(nextQ))}
                      >
                        下一题 →
                      </button>
                    </div>
                  )
                })()}
              </div>
            ) : renderAnswerSheet()}
          </aside>
        </div>
      </div>

      {attempt && <Modal open={mobileSheetOpen} title="答题卡" className={sheetStyles.mobileSheetModal}
        onClose={() => setMobileSheetOpen(false)} onCloseComplete={() => {
          const index = mobileSheetTarget.current
          mobileSheetTarget.current = undefined
          if (index !== undefined) window.requestAnimationFrame(() => selectFromSheet(index))
        }}>
        {renderAnswerSheet(true)}
      </Modal>}

      {!library && <Modal
        open={submitOpen && !submitted}
        title={attempt && !attempt.submitted ? '确认交卷' : '交卷结果'}
        onClose={() => !submitting && setSubmitOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="bh-btn bh-btn-ghost"
              disabled={submitting} onClick={() => setSubmitOpen(false)}
            >
              {attempt?.submitted ? '回看答题' : expired ? '关闭' : '继续练习'}
            </button>
            {attempt && !attempt.submitted ? <button type="button" className="bh-btn bh-btn-grape"
              disabled={busy} onClick={() => void submitAttempt()}>{submitting ? '正在交卷…' : '确认交卷'}</button>
              : <button type="button" className="bh-btn bh-btn-grape" onClick={() => navigate(attempt ? practiceHome : '/mistakes')}>
                {attempt ? '返回练习' : '看看错题'}
              </button>}
          </>
        }
      >
        <div className="bh-result">
          {autoSubmitRequested.current && <p role="status">
            {submitting ? '正在确认交卷时间…' : '交卷状态未确认，请重试。'}
          </p>}
          {hasWrittenQuestions ? (
            <>
              <p>已答 {stats.done} / {stats.total} 题</p>
              <p className="bh-hint">
                {preview ? (provideAnalysis ? '交卷后可对照综合题答案解析。' : '交卷后可回看本题作答。')
                  : submitted ? '判题结果显示在对应题目下方。' : '确认交卷后，已作答的题目将开始 AI 判题。'}
              </p>
            </>
          ) : mockPending ? (
            <>
              <div className="bh-result-num">
                {stats.done} / {stats.total}
              </div>
              <p>已答 {stats.done} 题，还有 {Math.max(0, stats.total - stats.done)} 题未答</p>
              <p className="bh-hint">模考模式下，确认交卷后将统一判分并揭晓答案{provideAnalysis ? '与解析' : ''}。</p>
            </>
          ) : (
            <>
              <div className="bh-result-num">
                {stats.rate === null ? '—' : <>{stats.rate}<em>%</em></>}
              </div>
              <p>
                共 {stats.total} 题，已答 {stats.done} 题，答对 {stats.ok} 题
              </p>
              {scoreSummary && (!attempt || attempt.submitted) && (
                <p>
                  本卷得分 <strong>{scoreSummary.earnedPoints} / {scoreSummary.totalPoints} 分</strong>
                  {scoreSummary.passed !== null && (
                    <span>（及格线 {scoreSummary.passScore} 分 · {scoreSummary.passed ? '已及格' : '未及格'}）</span>
                  )}
                </p>
              )}
              <p className="bh-hint">
                {stats.done < stats.total
                  ? `还有 ${stats.total - stats.done} 题没做，未答题目不计入正确率。`
                  : '全部完成，继续保持。'}
              </p>
            </>
          )}
        </div>
      </Modal>}
    </main>
  )
}
