import { DropdownSelect } from '../../components/DropdownSelect'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { Tabs } from '@base-ui/react/tabs'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useBeforeUnload, useBlocker, useNavigate, useParams, useMatch } from 'react-router-dom'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { levelLabel } from '../../components/LevelTag'
import { Modal } from '../../components/Modal'
import { Pagination, useListPagination } from '../../components/Pagination'
import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import tagChipStyles from '../../components/TagChip.module.css'
import type { Question } from '../../data/types'
import { libraryQuestionCode, practiceMinePath, practicePaperEditPath, practicePaperNewPath, practicePaperPreviewPath } from '../../lib/studyRoutes'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'
import { usePracticeStore } from '../../stores/practice'
import { practicePapersApi, practicePapersKey } from '../../api/practicePapers'
import type { GradingMode, PracticePaperDetail, PracticePaperSection, PracticePaperSettings } from '../../api/practicePapers'
import { useReveal } from '../../lib/useReveal'
import { CustomQuestionLibrary } from '../library/CustomQuestionLibrary'
import { LibraryFilterPanel } from '../library/LibraryFilterPanel'
import { Icon } from '../mind-map/editor/icons'
import filterStyles from '../library/LibraryFilterPanel.module.css'
import { buildOrderedTagGroups } from '../library/libraryTagOrder'
import { PracticePaperBuilder } from '../library/PracticePaperBuilder'
import libStyles from '../library/PracticePaperBuilder.module.css'
import { previewStorageKey } from './practicePaperPreview'
import styles from './PracticePaperEditPage.module.css'

type EditorTab = 'arrange' | 'pick' | 'settings'
type SortKind = 'subject' | 'year' | 'difficulty' | 'shuffle'

const LEVEL_RANK: Record<string, number> = { '简单': 1, '中等': 2, '较难': 3, '未标注': 4 }
const SUBJECT_LIST = ['数据结构', '计算机组成原理', '操作系统', '计算机网络']
const QUESTION_TYPES = ['单选题', '判断题', '综合题']
const NATIVE_UNDO_TARGET = 'textarea, input:not([type="checkbox"], [type="radio"], [type="button"]), [contenteditable]:not([contenteditable="false"])'
const BLUEPRINT_TARGET_COUNT = 40
const EDITOR_TABS = [
  { value: 'pick', label: '选题' },
  { value: 'arrange', label: '编排' },
  { value: 'settings', label: '设置' },
] as const

const EMPTY_PAPER_DETAIL: PracticePaperDetail = {
  key: '',
  title: '',
  count: 0,
  timeLimitMinutes: null,
  editable: true,
  settings: null,
  questionIds: [],
}

function UniformPointsControls({ id, label, value, disabled, onChange, onApply, onClear }: {
  id: string
  label: string
  value: string
  disabled?: boolean
  onChange: (value: string) => void
  onApply: () => void
  onClear: () => void
}) {
  return (
    <div className={styles.arrangeToolGroup} role="group" aria-label={label}>
      <label className={styles.toolLabel} htmlFor={id}>统一设分</label>
      <div className={styles.scoreControl}>
        <input id={id} className={`bs-text-input ${styles.batchPointsInput}`} type="number" min={1} max={100} placeholder="分"
          aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className={`bh-btn bh-btn-grape ${styles.toolButton}`} disabled={disabled} onClick={onApply}>应用</button>
      </div>
      <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton}`} disabled={disabled} onClick={onClear}>清除分值</button>
    </div>
  )
}

function buildInitialSections(detail: PracticePaperDetail): PracticePaperSection[] {
  const validSet = new Set(detail.questionIds)
  const raw = detail.settings?.sections ?? []
  if (raw.length > 0) {
    const used = new Set<string>()
    const cleaned = raw.map((sec, idx) => {
      const qids = (sec.questionIds ?? []).filter((id) => validSet.has(id) && !used.has(id) && (used.add(id), true))
      return { id: sec.id || `sec-${idx + 1}`, title: sec.title || `第 ${idx + 1} 部分`, questionIds: qids }
    }).filter((sec) => sec.questionIds.length > 0)
    const missing = detail.questionIds.filter((id) => !used.has(id))
    if (missing.length > 0) {
      if (cleaned.length === 0) cleaned.push({ id: 'sec-1', title: '第 1 部分', questionIds: missing })
      else cleaned[0] = { ...cleaned[0], questionIds: [...cleaned[0].questionIds, ...missing] }
    }
    if (cleaned.length > 0) return cleaned
  }
  return [{ id: 'sec-1', title: '第 1 部分', questionIds: [...detail.questionIds] }]
}

export const practicePaperDetailQuery = (userId: number | undefined, paperKey: string | undefined) => ({
  queryKey: ['practice-paper-detail', userId, paperKey],
  queryFn: () => {
    if (!paperKey) throw new Error('缺少试卷编号')
    return practicePapersApi.getPaper(paperKey)
  },
})

export function PracticePaperEditPage() {
  const { paperNumber, legacyPaperKey } = useParams()
  const legacyNew = useMatch('/practice/papers/new')
  const paperKey = paperNumber ? `mine-${paperNumber}` : undefined
  const isCreate = !paperKey
  const userId = useAuth((state) => state.user?.id)
  const query = useQuery({
    ...practicePaperDetailQuery(userId, paperKey),
    enabled: !isCreate,
  })

  if (legacyNew) return <Navigate replace to={practicePaperNewPath} />
  if (legacyPaperKey) return <Navigate replace to={legacyPaperKey.startsWith('mine-') ? practicePaperEditPath(legacyPaperKey) : practiceMinePath} />
  if (isCreate) {
    return <PaperEditorWorkbench key="create" mode="create" detail={EMPTY_PAPER_DETAIL} />
  }

  if (query.isError || (query.data && !query.data.editable)) {
    const message = query.isError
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

  const stateKey = `${query.data.key}:${query.data.title}:${query.data.questionIds.join(',')}:${JSON.stringify(query.data.settings ?? null)}`
  return <PaperEditorWorkbench key={stateKey} mode="edit" detail={query.data} />
}

function PaperEditorWorkbench({ mode, detail }: { mode: 'create' | 'edit'; detail: PracticePaperDetail }) {
  const isCreate = mode === 'create'
  const navigate = useNavigate()
  const client = useQueryClient()
  const allCatalog = usePracticeStore((s) => s.questions)
  const favorites = usePracticeStore((s) => s.favorites)
  const questionsById = useMemo(() => new Map(allCatalog.map((q) => [q.id, q])), [allCatalog])

  const [tab, setTab] = useState<EditorTab>('pick')
  const [librarySource, setLibrarySource] = useState<'official' | 'mine'>('official')
  const [customFilterSlot, setCustomFilterSlot] = useState<HTMLDivElement | null>(null)
  const [builderMode, setBuilderMode] = useState<'filtered' | 'random' | null>(null)
  const [title, setTitle] = useState(detail.title)
  const contentRef = useReveal()
  const [description, setDescription] = useState(detail.settings?.description ?? '')
  const [timed, setTimed] = useState(detail.timeLimitMinutes !== null)
  const [minutesInput, setMinutesInput] = useState(detail.timeLimitMinutes !== null ? String(detail.timeLimitMinutes) : '60')
  const [defaultPointsInput, setDefaultPointsInput] = useState(
    detail.settings?.defaultPoints && detail.settings.defaultPoints > 0
      ? String(detail.settings.defaultPoints)
      : '',
  )
  const defaultPoints = (() => {
    const trimmed = defaultPointsInput.trim()
    if (!trimmed) return 0
    const n = Number(trimmed)
    return Number.isInteger(n) && n >= 1 && n <= 100 ? n : 0
  })()
  const [pointsMap, setPointsMap] = useState<Record<string, number>>(detail.settings?.points ?? {})
  const [passPercent, setPassPercent] = useState(detail.settings?.passPercent ?? 60)
  const [shuffleQuestions, setShuffleQuestions] = useState(Boolean(detail.settings?.shuffleQuestions))
  const [shuffleOptions, setShuffleOptions] = useState(Boolean(detail.settings?.shuffleOptions))
  const [showQuestionTags, setShowQuestionTags] = useState(detail.settings?.showQuestionTags !== false)
  const [gradingMode, setGradingMode] = useState<GradingMode>(detail.settings?.gradingMode ?? 'instant')
  const [provideAnalysis, setProvideAnalysis] = useState(detail.settings?.provideAnalysis !== false)
  const legacyAutoExpandAnalysis = detail.settings?.autoExpandAnalysis
  const [sections, setSections] = useState<PracticePaperSection[]>(() => buildInitialSections(detail))

  // UI 辅助状态
  const [batchPoints, setBatchPoints] = useState(defaultPointsInput)
  const [sectionBatchPoints, setSectionBatchPoints] = useState<Record<string, string>>({})
  const [titleError, setTitleError] = useState(false)
  const titleRef = useRef<HTMLInputElement>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const drag = useRef<{ qid: string; pointerId: number; original: PracticePaperSection[] } | null>(null)
  const arrangePanelRef = useRef<HTMLDivElement>(null)
  const dragRowTops = useRef<Map<string, number> | null>(null)
  const pickerResultsRef = useRef<HTMLDivElement>(null)

  // 题库筛选状态（复用官方题库 LibraryFilterPanel）
  const [pickSubject, setPickSubject] = useState('全部')
  const [pickTopics, setPickTopics] = useState<string[]>([])
  const [pickYears, setPickYears] = useState<number[]>([])
  const [pickDifficulties, setPickDifficulties] = useState<string[]>([])
  const [pickTypes, setPickTypes] = useState<string[]>([])
  const [pickFavOnly, setPickFavOnly] = useState(false)
  const [pickKeyword, setPickKeyword] = useState('')

  const flatQuestionIds = useMemo(() => sections.flatMap((s) => s.questionIds), [sections])
  const selectedSet = useMemo(() => new Set(flatQuestionIds), [flatQuestionIds])

  const currentSettings: PracticePaperSettings = useMemo(() => {
    const cleanPoints: Record<string, number> = {}
    for (const id of flatQuestionIds) {
      const p = pointsMap[id]
      if (p !== undefined && p !== defaultPoints) cleanPoints[id] = p
    }
    return {
      ...(description.trim() ? { description: description.trim() } : {}),
      passPercent,
      ...(defaultPoints > 0 ? { defaultPoints } : {}),
      ...(Object.keys(cleanPoints).length > 0 ? { points: cleanPoints } : {}),
      sections,
      shuffleQuestions,
      shuffleOptions,
      showQuestionTags,
      gradingMode,
      ...(!provideAnalysis ? { provideAnalysis: false } : {}),
      ...(legacyAutoExpandAnalysis !== undefined ? { autoExpandAnalysis: legacyAutoExpandAnalysis } : {}),
    }
  }, [description, passPercent, defaultPoints, pointsMap, flatQuestionIds, sections, shuffleQuestions, shuffleOptions, showQuestionTags, gradingMode, provideAnalysis, legacyAutoExpandAnalysis])

  const currentSnapshot = useMemo(() => JSON.stringify({
    title: title.trim(),
    timeLimitMinutes: timed ? Number(minutesInput) : null,
    questionIds: flatQuestionIds,
    settings: currentSettings,
  }), [title, timed, minutesInput, flatQuestionIds, currentSettings])
  const initialSnapshot = useRef(currentSnapshot)

  // 原始输入值也要恢复，保存用的快照已格式化这些值。
  const draft = { title, description, timed, minutesInput, defaultPointsInput, pointsMap, passPercent,
    shuffleQuestions, shuffleOptions, showQuestionTags, gradingMode, provideAnalysis, sections }
  const undoSnapshot = JSON.stringify(draft)
  const undoBaseline = useRef(undoSnapshot)
  const undoHistory = useRef<string[]>([])
  const [hasUndo, setHasUndo] = useState(false)

  const recordUndoStep = useCallback(() => {
    if (drag.current || undoBaseline.current === undoSnapshot) return
    undoHistory.current.push(undoBaseline.current)
    undoBaseline.current = undoSnapshot
    setHasUndo(true)
  }, [undoSnapshot])

  useLayoutEffect(() => {
    // 文本框在失焦时记录。拖拽期间只更新预览顺序，结束后记录一次。
    if (!draggedId && !document.activeElement?.matches('[data-paper-undo-input]')) recordUndoStep()
  }, [draggedId, recordUndoStep, tab])

  const undoLastEdit = useCallback(() => {
    recordUndoStep()
    const previous = undoHistory.current.pop()
    if (previous === undefined) return
    const restored = JSON.parse(previous) as typeof draft
    undoBaseline.current = previous
    setHasUndo(undoHistory.current.length > 0)
    setTitle(restored.title)
    setTitleError(false)
    setDescription(restored.description)
    setTimed(restored.timed)
    setMinutesInput(restored.minutesInput)
    setDefaultPointsInput(restored.defaultPointsInput)
    if (restored.defaultPointsInput !== defaultPointsInput) setBatchPoints(restored.defaultPointsInput)
    setPointsMap(restored.pointsMap)
    setPassPercent(restored.passPercent)
    setShuffleQuestions(restored.shuffleQuestions)
    setShuffleOptions(restored.shuffleOptions)
    setShowQuestionTags(restored.showQuestionTags)
    setGradingMode(restored.gradingMode)
    setProvideAnalysis(restored.provideAnalysis)
    setSections(restored.sections)
  }, [defaultPointsInput, recordUndoStep])

  const savedRef = useRef(false)
  const isDirty = isCreate
    ? (
      flatQuestionIds.length > 0
      || title.trim() !== ''
      || description.trim() !== ''
      || timed
      || defaultPointsInput.trim() !== ''
      || passPercent !== 60
      || shuffleQuestions
      || shuffleOptions
      || !showQuestionTags
      || gradingMode !== 'instant'
      || !provideAnalysis
    )
    : currentSnapshot !== initialSnapshot.current

  useLayoutEffect(() => {
    const before = dragRowTops.current
    dragRowTops.current = null
    if (!before) return
    arrangePanelRef.current?.querySelectorAll<HTMLElement>('[data-question-id]').forEach((row) => {
      const id = row.dataset.questionId
      const previousTop = id === undefined ? undefined : before.get(id)
      if (previousTop === undefined) return
      row.getAnimations().find((animation) => animation.id === 'question-reorder')?.cancel()
      const delta = previousTop - row.getBoundingClientRect().top
      if (Math.abs(delta) < 1) return
      const animation = row.animate([{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }], {
        duration: 120, easing: 'ease-out',
      })
      animation.id = 'question-reorder'
    })
  }, [sections])

  useBeforeUnload((event) => {
    if (!isDirty || savedRef.current) return
    event.preventDefault()
    event.returnValue = true
  })

  const blocker = useBlocker(({ nextLocation }) =>
    !savedRef.current && isDirty && nextLocation.pathname !== window.location.pathname,
  )

  useEffect(() => {
    savedRef.current = false
  }, [detail.key])

  useEffect(() => {
    if (tab === 'settings' && titleError) titleRef.current?.focus()
  }, [tab, titleError])

  // 统计指标
  const totalPoints = useMemo(
    () => flatQuestionIds.reduce((sum, id) => sum + (pointsMap[id] ?? defaultPoints), 0),
    [flatQuestionIds, pointsMap, defaultPoints],
  )
  const passPoints = passPercent > 0 ? Math.ceil((totalPoints * passPercent) / 100) : 0
  const estimatedMinutes = timed && Number.isInteger(Number(minutesInput)) && Number(minutesInput) > 0
    ? Number(minutesInput)
    : Math.max(5, Math.ceil(flatQuestionIds.length * 1.5))

  const subjectStats = useMemo(() => {
    const map = new Map<string, number>()
    for (const s of SUBJECT_LIST) map.set(s, 0)
    for (const id of flatQuestionIds) {
      const q = questionsById.get(id)
      if (q) map.set(q.subject, (map.get(q.subject) ?? 0) + 1)
    }
    return [...map.entries()].map(([name, count]) => ({
      name,
      count,
      pct: flatQuestionIds.length ? Math.round((count / flatQuestionIds.length) * 100) : 0,
    }))
  }, [flatQuestionIds, questionsById])

  const difficultyStats = useMemo(() => {
    const counts = { 简单: 0, 中等: 0, 较难: 0 }
    for (const id of flatQuestionIds) {
      const lvl = questionsById.get(id)?.level
      if (lvl === '简单' || lvl === '中等' || lvl === '较难') counts[lvl] += 1
    }
    return [
      { key: '简单', label: '简单', count: counts['简单'], barClass: styles.barFillMint },
      { key: '中等', label: '中等', count: counts['中等'], barClass: styles.barFillAmber },
      { key: '较难', label: '困难', count: counts['较难'], barClass: styles.barFillRed },
    ].map((item) => ({
      ...item,
      pct: flatQuestionIds.length ? Math.round((item.count / flatQuestionIds.length) * 100) : 0,
    }))
  }, [flatQuestionIds, questionsById])

  // Mutations
  const saveMutation = useMutation({
    mutationFn: () => {
      const mins = timed ? Number(minutesInput) : null
      if (!title.trim()) throw new Error('请填写试卷名称')
      if (flatQuestionIds.length === 0) throw new Error('请至少保留 1 道题目')
      if (defaultPointsInput.trim() !== '' && defaultPoints === 0) {
        throw new Error('默认每题分值必须为 1 至 100 的整数')
      }
      if (timed && (!Number.isInteger(mins) || mins! < 1 || mins! > 300)) {
        throw new Error('限时分钟数必须为 1 至 300 的整数')
      }
      if (isCreate) {
        return practicePapersApi.create({
          title: title.trim(),
          questionIds: flatQuestionIds,
          timeLimitMinutes: mins,
          settings: currentSettings,
        })
      }
      return practicePapersApi.update(detail.key, {
        title: title.trim(),
        questionIds: flatQuestionIds,
        timeLimitMinutes: mins,
        settings: currentSettings,
      })
    },
    onSuccess: () => {
      savedRef.current = true
      undoHistory.current = []
      undoBaseline.current = undoSnapshot
      setHasUndo(false)
      void client.invalidateQueries({ queryKey: practicePapersKey })
      void client.invalidateQueries({ queryKey: ['practice-paper-detail'] })
      toast(isCreate ? '试卷已创建' : '试卷已保存', 'ok')
      navigate(practiceMinePath)
    },
    onError: (err) => toast(err instanceof Error ? err.message : '保存失败', 'error'),
  })

  function savePaper() {
    if (!title.trim()) {
      setTitleError(true)
      setTab('settings')
      titleRef.current?.focus()
      return
    }
    if (flatQuestionIds.length === 0) {
      setTab('pick')
      toast('请至少选择 1 道题目', 'error')
      return
    }
    saveMutation.mutate()
  }

  function openPreview() {
    const preview = window.open('', '_blank')
    if (!preview) {
      toast('浏览器阻止了预览窗口，请允许弹出窗口后重试', 'error')
      return
    }
    const minutes = Number(minutesInput)
    preview.sessionStorage.setItem(previewStorageKey, JSON.stringify({
      key: 'mine-preview',
      title: (title.trim() || '未命名试卷') + '（预览）',
      count: flatQuestionIds.length,
      timeLimitMinutes: timed && Number.isInteger(minutes) && minutes >= 1 && minutes <= 300 ? minutes : null,
      editable: false,
      settings: currentSettings,
      questionIds: flatQuestionIds,
    } satisfies PracticePaperDetail))
    preview.opener = null
    preview.location.replace(practicePaperPreviewPath)
  }

  const deleteMutation = useMutation({
    mutationFn: () => practicePapersApi.remove(detail.key),
    onSuccess: () => {
      savedRef.current = true
      void client.invalidateQueries({ queryKey: practicePapersKey })
      toast('已删除试卷', 'ok')
      navigate(practiceMinePath)
    },
    onError: (err) => toast(err instanceof Error ? err.message : '删除失败', 'error'),
  })

  // 题目增删与编排操作
  function toggleQuestion(qid: string) {
    if (selectedSet.has(qid)) {
      removeQuestion(qid)
    } else {
      setSections((prev) => {
        if (prev.length === 0) return [{ id: 'sec-1', title: '第 1 部分', questionIds: [qid] }]
        const last = prev[prev.length - 1]
        return [...prev.slice(0, -1), { ...last, questionIds: [...last.questionIds, qid] }]
      })
    }
  }

  function removeQuestion(qid: string) {
    setSections((prev) => prev.map((s) => ({ ...s, questionIds: s.questionIds.filter((id) => id !== qid) })))
  }

  function moveQuestionInSection(secId: string, qIndex: number, delta: -1 | 1) {
    setSections((prev) => prev.map((s) => {
      if (s.id !== secId) return s
      const target = qIndex + delta
      if (target < 0 || target >= s.questionIds.length) return s
      const next = [...s.questionIds]
      ;[next[qIndex], next[target]] = [next[target], next[qIndex]]
      return { ...s, questionIds: next }
    }))
  }

  function replaceWithAnother(secId: string, oldId: string) {
    const oldQ = questionsById.get(oldId)
    const unselected = allCatalog.filter((q) => !selectedSet.has(q.id))
    const sameType = oldQ ? unselected.filter((q) => (q.type === '综合题') === (oldQ.type === '综合题')) : unselected
    const sameSubject = oldQ ? sameType.filter((q) => q.subject === oldQ.subject) : sameType
    const candidates = sameSubject.length > 0 ? sameSubject : sameType
    if (candidates.length === 0) {
      toast('题库中没有更多未选题目可替换')
      return
    }
    const picked = candidates[Math.floor(Math.random() * candidates.length)]
    setSections((prev) => prev.map((s) => (
      s.id === secId
        ? { ...s, questionIds: s.questionIds.map((id) => (id === oldId ? picked.id : id)) }
        : s
    )))
    setPointsMap((prev) => {
      if (prev[oldId] === undefined) return prev
      const next = { ...prev, [picked.id]: prev[oldId] }
      delete next[oldId]
      return next
    })
  }

  function addSection() {
    const id = `sec-${Date.now()}`
    setSections((prev) => [...prev, { id, title: `第 ${prev.length + 1} 部分`, questionIds: [] }])
  }

  function autoSection(field: 'subject' | 'type') {
    const labels = field === 'subject' ? SUBJECT_LIST : QUESTION_TYPES
    const grouped = new Map<string, string[]>()
    for (const id of flatQuestionIds) {
      const label = questionsById.get(id)?.[field] ?? '其他'
      const ids = grouped.get(label)
      if (ids) ids.push(id)
      else grouped.set(label, [id])
    }
    const next: PracticePaperSection[] = []
    for (const title of new Set([...labels, ...grouped.keys()])) {
      const ids = grouped.get(title)
      if (ids) next.push({ id: `sec-${next.length + 1}`, title, questionIds: ids })
    }
    if (!next.length) return
    setSections(next)
    setSectionBatchPoints({})
    toast(field === 'subject' ? '已按科目自动分节' : '已按题型自动分节', 'ok')
  }

  function removeSection(secId: string) {
    setSections((prev) => {
      if (prev.length <= 1) return prev
      const target = prev.find((s) => s.id === secId)
      const rest = prev.filter((s) => s.id !== secId)
      if (target && target.questionIds.length > 0) {
        rest[0] = { ...rest[0], questionIds: [...rest[0].questionIds, ...target.questionIds] }
      }
      return rest
    })
  }

  function sortQuestions(kind: SortKind) {
    const cmp = (aId: string, bId: string) => {
      const a = questionsById.get(aId)
      const b = questionsById.get(bId)
      if (kind === 'year') {
        const aCode = a && libraryQuestionCode(a)
        const bCode = b && libraryQuestionCode(b)
        if (aCode === undefined) return bCode === undefined ? 0 : 1
        if (bCode === undefined) return -1
        return Number(aCode) - Number(bCode)
      }
      if (!a || !b) return 0
      if (kind === 'subject') return a.subject.localeCompare(b.subject, 'zh-CN')
      return (LEVEL_RANK[a.level] ?? 9) - (LEVEL_RANK[b.level] ?? 9)
    }
    setSections((prev) => prev.map((sec) => {
      const ids = [...sec.questionIds]
      if (kind === 'shuffle') {
        for (let i = ids.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[ids[i], ids[j]] = [ids[j], ids[i]]
        }
      } else {
        ids.sort(cmp)
      }
      return { ...sec, questionIds: ids }
    }))
  }

  function clearPoints(section?: PracticePaperSection) {
    if (section) {
      setSectionBatchPoints((prev) => ({ ...prev, [section.id]: '' }))
      setSectionPoints(section.questionIds, 0)
      toast('已清除本节分值', 'ok')
      return
    }
    setBatchPoints('')
    setSectionBatchPoints({})
    setDefaultPointsInput('')
    setPointsMap({})
    toast('已清除全卷分值', 'ok')
  }

  function setSectionPoints(ids: string[], points: number) {
    setPointsMap((prev) => {
      const next = { ...prev }
      for (const id of ids) next[id] = points
      return next
    })
  }

  function applyUniformPoints(input: string, section?: PracticePaperSection) {
    if (!input.trim()) {
      clearPoints(section)
      return
    }
    const val = Number(input)
    if (!Number.isInteger(val) || val < 1 || val > 100) {
      toast('请输入 1 至 100 的整数分值', 'error')
      return
    }
    if (section) {
      setSectionPoints(section.questionIds, val)
    } else {
      setDefaultPointsInput(String(val))
      setPointsMap({})
      setSectionBatchPoints({})
    }
    toast(`已将${section ? '本节' : '全卷'}每题统一设为 ${val} 分`, 'ok')
  }

  function startQuestionDrag(event: PointerEvent<HTMLDivElement>, qid: string) {
    const panel = arrangePanelRef.current
    if (event.button !== 0 || drag.current || !panel) return
    event.preventDefault()
    const focused = document.activeElement
    if (focused instanceof HTMLElement && focused.matches('[data-paper-undo-input]')) focused.blur()
    panel.setPointerCapture(event.pointerId)
    drag.current = { qid, pointerId: event.pointerId, original: sections }
    setDraggedId(qid)
  }

  function moveDraggedQuestion(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current
    if (!active || event.pointerId !== active.pointerId) return
    const hit = document.elementFromPoint(event.clientX, event.clientY)
    const block = hit?.closest<HTMLElement>('[data-section-id]')
    const list = block?.querySelector<HTMLElement>('[data-question-list]')
    const targetSection = sections.find((section) => section.id === block?.dataset.sectionId)
    if (!targetSection || !list) return

    // Use layout positions so ongoing row animations do not shift the insertion threshold.
    const activeIndex = targetSection.questionIds.indexOf(active.qid)
    const destination = targetSection.questionIds.filter((id) => id !== active.qid)
    const listY = event.clientY - list.getBoundingClientRect().top
    const nextRow = hit?.closest('[data-section-drop]') ? undefined : Array.from(list.querySelectorAll<HTMLElement>('[data-question-id]')).find(
      (row, rowIndex) => {
        if (rowIndex === activeIndex) return false
        const threshold = activeIndex === -1 ? 0.5 : 0.5 + Math.sign(activeIndex - rowIndex) * 0.18
        return listY < row.offsetTop + row.offsetHeight * threshold
      },
    )
    const nextId = nextRow?.dataset.questionId
    const index = nextId === undefined ? destination.length : destination.indexOf(nextId)
    if (index < 0 || activeIndex === index) return

    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const before = new Map<string, number>()
      arrangePanelRef.current?.querySelectorAll<HTMLElement>('[data-question-id]').forEach((row) => {
        const id = row.dataset.questionId
        const rect = row.getBoundingClientRect()
        if (id !== undefined && rect.bottom > 0 && rect.top < window.innerHeight) {
          before.set(id, rect.top)
        }
      })
      dragRowTops.current = before
    }
    destination.splice(index, 0, active.qid)
    setSections(sections.map((section) => section === targetSection
      ? { ...section, questionIds: destination }
      : section.questionIds.includes(active.qid)
        ? { ...section, questionIds: section.questionIds.filter((id) => id !== active.qid) }
        : section))
  }

  function endQuestionDrag(event: PointerEvent<HTMLDivElement>, cancel = false) {
    if (drag.current?.pointerId !== event.pointerId) return
    if (cancel) setSections(drag.current.original)
    drag.current = null
    setDraggedId(null)
  }

  // 题库选题过滤
  const pickerSubjects = useMemo(
    () => ['全部', ...new Set(allCatalog.map((q) => q.subject))],
    [allCatalog],
  )
  const topicGroups = useMemo(
    () => buildOrderedTagGroups(allCatalog, pickerSubjects, pickSubject, (q) => q.topics ?? []),
    [allCatalog, pickerSubjects, pickSubject],
  )
  const years = useMemo(
    () => [...new Set(allCatalog.flatMap((q) => (q.year ? [q.year] : [])))].sort((a, b) => b - a),
    [allCatalog],
  )
  const pickerDifficulties = useMemo(
    () => [...new Set(allCatalog.map((q) => q.level))].sort((a, b) => (LEVEL_RANK[a] ?? 9) - (LEVEL_RANK[b] ?? 9)),
    [allCatalog],
  )
  const hasPickFilter = pickSubject !== '全部' || pickTopics.length > 0 || pickYears.length > 0
    || pickDifficulties.length > 0 || pickTypes.length > 0 || pickFavOnly || pickKeyword.trim() !== ''
  const filteredCatalog = useMemo(() => {
    const kw = pickKeyword.trim().toLowerCase()
    const matchCode = /^\d{7}$/.test(kw)
    return allCatalog.filter((q) => {
      if (pickFavOnly && !favorites.includes(q.id)) return false
      if (pickSubject !== '全部' && q.subject !== pickSubject) return false
      if (pickTopics.length > 0 && !pickTopics.some((t) => q.topics?.includes(t))) return false
      if (pickYears.length > 0 && (q.year === undefined || !pickYears.includes(q.year))) return false
      if (pickDifficulties.length > 0 && !pickDifficulties.includes(q.level)) return false
      const type = q.type === '综合题' ? '综合题' : '选择题'
      if (pickTypes.length > 0 && !pickTypes.includes(type)) return false
      if (matchCode) return libraryQuestionCode(q) === kw
      if (kw && ![q.stem, q.subject, ...(q.topics ?? []), q.ai].some((t) => t.toLowerCase().includes(kw))) return false
      return true
    })
  }, [allCatalog, pickSubject, pickTopics, pickYears, pickDifficulties, pickTypes, pickFavOnly, favorites, pickKeyword])

  const pickerPagination = useListPagination(
    filteredCatalog,
    JSON.stringify([pickSubject, pickTopics, pickYears, pickDifficulties, pickTypes, pickFavOnly, pickKeyword]),
  )

  function resetPickFilters() {
    setPickSubject('全部')
    setPickTopics([])
    setPickYears([])
    setPickDifficulties([])
    setPickTypes([])
    setPickFavOnly(false)
    setPickKeyword('')
  }
  const filteredIds = useMemo(() => filteredCatalog.map((q) => q.id), [filteredCatalog])
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedSet.has(id))

  function toggleAllFilteredQuestions() {
    if (allFilteredSelected) {
      const ids = new Set(filteredIds)
      setSections((prev) => prev.map((section) => ({
        ...section,
        questionIds: section.questionIds.filter((id) => !ids.has(id)),
      })))
      return
    }
    const toAdd = filteredIds.filter((id) => !selectedSet.has(id))
    setSections((prev) => {
      const last = prev.at(-1)
      if (!last) return [{ id: 'sec-1', title: '第 1 部分', questionIds: toAdd }]
      return [...prev.slice(0, -1), { ...last, questionIds: [...last.questionIds, ...toAdd] }]
    })
  }

  const busy = saveMutation.isPending || deleteMutation.isPending
  const undoAvailable = (hasUndo || undoBaseline.current !== undoSnapshot) && !busy && !draggedId

  useEffect(() => {
    if (!undoAvailable || deleteOpen || builderMode || blocker.state === 'blocked') return

    function onKeyDown(event: KeyboardEvent) {
      if (savedRef.current || drag.current || event.defaultPrevented || event.isComposing || event.repeat) return
      if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'z') return
      if (event.target instanceof Element && (event.target.closest(NATIVE_UNDO_TARGET)
        || event.target.closest('[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]'))) return
      event.preventDefault()
      undoLastEdit()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [blocker.state, builderMode, deleteOpen, undoAvailable, undoLastEdit])

  let globalSeq = 0

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ backgroundColor: 'var(--color-bg)' }}
      onBlurCapture={(event) => {
        if (event.target instanceof Element && event.target.matches('[data-paper-undo-input]')) recordUndoStep()
      }}>
      <div className="app-page-content" ref={contentRef}>
        <div className={styles.shell}>
          <header className="v3-page-head" data-reveal="off">
            <h1 className="flex min-w-0 items-center gap-2 v41-page-title">
              <PageTitleIcon route="/practice" />
              {isCreate ? '新建试卷' : '编辑试卷'}
            </h1>
            <div className={styles.topbarActions}>
              {isCreate && (
                <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || !allCatalog.length}
                  onClick={() => setBuilderMode('random')}>随机组卷</button>
              )}
              <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || flatQuestionIds.length === 0}
                onClick={openPreview}>预览</button>
              {!isCreate && (
                <button type="button" className={`bh-btn bh-btn-ghost ${styles.dangerBtn}`} aria-label="删除试卷" disabled={busy}
                  onClick={() => setDeleteOpen(true)}>删除</button>
              )}
              <button type="button" className="bh-btn bh-btn-grape" disabled={busy}
                aria-description={!saveMutation.isPending && isDirty ? '有未保存的修改' : undefined}
                onClick={savePaper}>
                {saveMutation.isPending ? '正在保存…' : '保存试卷'}
                {!saveMutation.isPending && isDirty && <span aria-hidden="true">*</span>}
              </button>
            </div>
          </header>

          <div className={styles.workspace}>
            <Tabs.Root className={styles.editorCol} value={tab}
              onValueChange={(value) => {
                const next = EDITOR_TABS.find((item) => item.value === value)
                if (next) setTab(next.value)
              }}>
              <div className={`${filterStyles.card} ${styles.editorCard}`}>
                <div className={filterStyles.cardHeader}>
                  {tab === 'pick' && (
                    <SegmentedSlider variant="gray" role="tablist" aria-label="题库来源">
                      {([['official', '官方题库'], ['mine', '我的题库']] as const).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          role="tab"
                          aria-selected={librarySource === value}
                          onClick={() => {
                            setLibrarySource(value)
                            setTab('pick')
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </SegmentedSlider>
                  )}
                  <SegmentedSlider variant="gray" className={styles.editorTabsSlider} role="tablist" aria-label="试卷编辑">
                    {EDITOR_TABS.map(({ value, label }) => {
                      const active = tab === value
                      return (
                        <button
                          key={value}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setTab(value)}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </SegmentedSlider>
                </div>

                {tab === 'pick' && (
                  librarySource === 'official' ? (
                    <LibraryFilterPanel
                      bare
                      subjects={pickerSubjects}
                      subject={pickSubject}
                      onSubjectChange={(next) => {
                        setPickSubject(next)
                        setPickTopics([])
                      }}
                      favoritesOnly={pickFavOnly}
                      onToggleFavorites={() => setPickFavOnly((v) => !v)}
                      difficulties={pickerDifficulties}
                      selectedDifficulties={pickDifficulties}
                      onToggleDifficulty={(level) => setPickDifficulties((items) => (
                        items.includes(level) ? items.filter((item) => item !== level) : [...items, level]
                      ))}
                      topicGroups={topicGroups}
                      selectedTopics={pickTopics}
                      onToggleTopic={(value) => setPickTopics((items) => (
                        items.includes(value) ? items.filter((item) => item !== value) : [...items, value]
                      ))}
                      years={years}
                      selectedYears={pickYears}
                      onToggleYear={(value) => setPickYears((items) => (
                        items.includes(value) ? items.filter((item) => item !== value) : [...items, value]
                      ))}
                      questionTypes={['选择题', '综合题']}
                      selectedTypes={pickTypes}
                      onToggleType={(value) => setPickTypes((items) => (
                        items.includes(value) ? items.filter((item) => item !== value) : [...items, value]
                      ))}
                      onApplyTags={({ topics, years: nextYears, types }) => {
                        setPickTopics(topics)
                        setPickYears(nextYears)
                        setPickTypes(types)
                      }}
                      keyword={pickKeyword}
                      onKeywordChange={setPickKeyword}
                      hasFilter={hasPickFilter}
                      onReset={resetPickFilters}
                      resultCount={filteredCatalog.length}
                      resultActions={(
                        <button
                          type="button"
                          className={`bh-btn bh-btn-ghost ${styles.selectAllBtn}`}
                          disabled={filteredIds.length === 0}
                          onClick={toggleAllFilteredQuestions}
                        >
                          {allFilteredSelected ? '取消全选' : '全选'}
                        </button>
                      )}
                    />
                  ) : (
                    <div ref={setCustomFilterSlot} style={{ display: 'contents' }} />
                  )
                )}

                <Tabs.Panel ref={arrangePanelRef} value="arrange" className={styles.panel} data-dragging={draggedId !== null || undefined}
                  onPointerMove={moveDraggedQuestion} onPointerUp={endQuestionDrag}
                  onPointerCancel={(event) => endQuestionDrag(event, true)}
                  onLostPointerCapture={(event) => endQuestionDrag(event, true)}>
                <section className={styles.toolsGroup} aria-labelledby="paper-arrange-tools">
                  <header className={styles.toolsHeader}>
                    <h2 className={styles.toolsHeading} id="paper-arrange-tools">批量编排</h2>
                    <div className={styles.arrangeToolGroup}>
                      <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton}`} title="撤销操作（Ctrl+Z）"
                        aria-keyshortcuts="Control+Z" disabled={!undoAvailable} onClick={undoLastEdit}>撤销操作</button>
                      <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton}`} onClick={addSection}><Icon name="plus" />新建分节</button>
                    </div>
                  </header>
                  <div className={styles.arrangeTools}>
                    <div className={styles.arrangeToolGroup} role="group" aria-label="分节和排序">
                      <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton}`} onClick={() => autoSection('subject')}>按科目分节</button>
                      <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton}`} onClick={() => autoSection('type')}>按题型分节</button>
                      <div className={styles.sortControl}>
                        <label className={styles.toolLabel} htmlFor="paper-arrange-sort">排序</label>
                        <DropdownSelect id="paper-arrange-sort" label="排序" value=""
                          items={[
                            { value: '', label: '选择排序…', disabled: true },
                            { value: 'subject', label: '按科目' },
                            { value: 'year', label: '按年份' },
                            { value: 'difficulty', label: '按难度' },
                            { value: 'shuffle', label: '随机打乱' },
                          ]}
                          onValueChange={(nextValue) => { if (nextValue) sortQuestions(nextValue as SortKind) }} />
                      </div>
                    </div>
                    <UniformPointsControls id="paper-arrange-points" label="统一每题分值" value={batchPoints}
                      onChange={setBatchPoints} onApply={() => applyUniformPoints(batchPoints)} onClear={() => clearPoints()} />
                  </div>
                </section>

                {flatQuestionIds.length === 0 && (
                  <div className="bh-empty">
                    试卷还没有题目
                    <button type="button" className="bh-btn bh-btn-grape" onClick={() => setTab('pick')}>从题库选题</button>
                  </div>
                )}

                {sections.map((sec, secIdx) => {
                  const secPoints = sec.questionIds.reduce((sum, id) => sum + (pointsMap[id] ?? defaultPoints), 0)
                  const batchValue = sectionBatchPoints[sec.id] ?? ''
                  return (
                    <div
                      key={sec.id}
                      className={styles.sectionBlock}
                      data-section-id={sec.id}
                    >
                      <div className={styles.sectionHead} data-reveal="item" data-section-drop="">
                        <input
                          className={'bs-text-input ' + (styles.sectionTitleInput)}
                          data-paper-undo-input=""
                          value={sec.title}
                          maxLength={60}
                          aria-label={`第 ${secIdx + 1} 分节标题`}
                          onChange={(e) => setSections((prev) => prev.map((s) => s.id === sec.id ? { ...s, title: e.target.value } : s))}
                        />
                        <span className={styles.sectionMeta}>{sec.questionIds.length} 题 · {secPoints} 分</span>
                        <div className={styles.sectionBtns} role="group" aria-label="分节顺序和删除">
                          <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton} ${styles.iconToolButton}`} title="上移分节" aria-label="上移分节" disabled={secIdx === 0}
                            onClick={() => setSections((prev) => {
                              const next = [...prev]
                              ;[next[secIdx - 1], next[secIdx]] = [next[secIdx], next[secIdx - 1]]
                              return next
                            })}><Icon name="chevronDown" className={styles.chevronUp} /></button>
                          <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton} ${styles.iconToolButton}`} title="下移分节" aria-label="下移分节" disabled={secIdx === sections.length - 1}
                            onClick={() => setSections((prev) => {
                              const next = [...prev]
                              ;[next[secIdx + 1], next[secIdx]] = [next[secIdx], next[secIdx + 1]]
                              return next
                            })}><Icon name="chevronDown" /></button>
                          {sections.length > 1 && (
                            <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton} ${styles.iconToolButton}`} title="删除分节" aria-label="删除分节" onClick={() => removeSection(sec.id)}><Icon name="trash" /></button>
                          )}
                        </div>
                        <div className={styles.sectionTools}>
                          <UniformPointsControls id={`paper-section-points-${secIdx}`} label={`第 ${secIdx + 1} 分节统一每题分值`}
                            value={batchValue} disabled={!sec.questionIds.length}
                            onChange={(value) => setSectionBatchPoints((prev) => ({ ...prev, [sec.id]: value }))}
                            onApply={() => applyUniformPoints(batchValue, sec)} onClear={() => clearPoints(sec)} />
                        </div>
                      </div>

                      <div className={styles.qList} data-reveal="off" data-question-list="">
                        {sec.questionIds.map((qid, qIdx) => {
                          const q = questionsById.get(qid)
                          globalSeq += 1
                          const code = q ? libraryQuestionCode(q) : qid
                          const pts = pointsMap[qid] ?? defaultPoints
                          return (
                            <div
                              key={qid}
                              className={`${styles.qRow}${draggedId === qid ? ` ${styles.qRowDragging}` : ''}`}
                              data-question-id={qid}
                            >
                              <div className={styles.qDragHandle} title="拖拽调整顺序"
                                onPointerDown={(event) => startQuestionDrag(event, qid)}>
                                <span>⋮⋮</span>
                                <span className={styles.qSeq}>{globalSeq}</span>
                              </div>
                              <div className={styles.qMain}>
                                <QuestionMarkdown text={q?.stem ?? qid} singleLine />
                                <div className={styles.qTags}>
                                  {code && <span className={tagChipStyles.chip}>{code}</span>}
                                  {q && <span className={tagChipStyles.chip} data-tone="blue">{q.subject}</span>}
                                  {q && q.level !== '未标注' && (
                                    <span className={tagChipStyles.chip} data-tone={q.level === '较难' ? 'red' : q.level === '中等' ? 'amber' : undefined}>
                                      {levelLabel(q.level)}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className={styles.qActions}>
                                <label className={styles.inlineControl}>
                                  <input
                                    className={'bs-text-input ' + (styles.ptsInput)}
                                    data-paper-undo-input=""
                                    type="number"
                                    min={0}
                                    max={100}
                                    aria-label={`第 ${globalSeq} 题分值`}
                                    placeholder="分"
                                    value={pts > 0 ? pts : ''}
                                    onChange={(e) => {
                                      const raw = e.target.value.trim()
                                      setPointsMap((prev) => {
                                        const v = Math.max(0, Math.min(100, Math.trunc(Number(raw))))
                                        return { ...prev, [qid]: v }
                                      })
                                    }}
                                  />
                                  分
                                </label>
                                <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton}`} disabled={qIdx === 0}
                                  onClick={() => moveQuestionInSection(sec.id, qIdx, -1)}>↑</button>
                                <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton}`} disabled={qIdx === sec.questionIds.length - 1}
                                  onClick={() => moveQuestionInSection(sec.id, qIdx, 1)}>↓</button>
                                <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton}`} onClick={() => replaceWithAnother(sec.id, qid)}>换一题</button>
                                <button type="button" className={`bh-btn bh-btn-ghost ${styles.toolButton}`} onClick={() => removeQuestion(qid)}>移除</button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </Tabs.Panel>

              <Tabs.Panel value="settings" className={styles.panel}>
                <div className={styles.settingsGrid} data-reveal="split">
                  <fieldset className={styles.settingGroup}>
                    <legend>试卷信息</legend>
                    <div className="bh-field">
                      <label htmlFor="edit-paper-title">试卷名称 <span className={styles.fieldError} aria-hidden="true">*</span></label>
                      <input ref={titleRef} id="edit-paper-title" className="bh-input" maxLength={100} required data-paper-undo-input=""
                        aria-invalid={titleError || undefined} aria-describedby={titleError ? 'edit-paper-title-error' : undefined}
                        placeholder="输入试卷名称…" value={title}
                        onChange={(e) => {
                          setTitle(e.target.value)
                          if (e.target.value.trim()) setTitleError(false)
                        }} />
                      {titleError && <span id="edit-paper-title-error" className={styles.fieldError} role="alert">请填写试卷名称</span>}
                    </div>
                    <div className="bh-field">
                      <label htmlFor="edit-paper-desc">试卷说明</label>
                      <textarea id="edit-paper-desc" className="bh-input" rows={3} maxLength={500} data-paper-undo-input=""
                        placeholder="写给自己的考试说明或复习目标（选填，最多 500 字）"
                        value={description} onChange={(e) => setDescription(e.target.value)} />
                    </div>
                  </fieldset>
                  <fieldset className={styles.settingGroup}>
                    <legend>评分规则</legend>
                    <div className={styles.fieldGrid2}>
                      <div className="bh-field">
                        <label htmlFor="edit-default-pts">默认每题分值</label>
                        <input id="edit-default-pts" className="bh-input" type="number" min={1} max={100} data-paper-undo-input=""
                          placeholder="留空则不设默认分值"
                          value={defaultPointsInput} onChange={(e) => {
                            setDefaultPointsInput(e.target.value)
                            setBatchPoints(e.target.value)
                          }} />
                      </div>
                      <div className="bh-field">
                        <label htmlFor="edit-pass-pct">及格线百分比（{passPercent}% · {passPoints} 分）</label>
                        <input id="edit-pass-pct" className="bh-input" type="number" min={0} max={100} data-paper-undo-input=""
                          value={passPercent} onChange={(e) => setPassPercent(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
                      </div>
                    </div>

                    <div className={styles.modeCards}>
                      <button type="button" className={styles.modeCard} aria-pressed={gradingMode === 'instant'}
                        onClick={() => setGradingMode('instant')}>
                        <b>刷题模式</b>
                        <span>答题后立即显示对错</span>
                      </button>
                      <button type="button" className={styles.modeCard} aria-pressed={gradingMode === 'after_submit'}
                        onClick={() => setGradingMode('after_submit')}>
                        <b>模考模式</b>
                        <span>交卷前可改答案，按最后一次选择计分</span>
                      </button>
                    </div>
                  </fieldset>
                  <fieldset className={styles.settingGroup}>
                    <legend>练习规则</legend>
                    <div className={styles.switchList}>
                      <label className={styles.switchRow}>
                        <div>
                          <b>整卷限时</b>
                          <span>开启后倒计时结束将提醒并支持自动交卷</span>
                        </div>
                        <input type="checkbox" role="switch" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
                      </label>
                      {timed && (
                        <div className="bh-field">
                          <label htmlFor="edit-paper-minutes">限时分钟数（1–300）</label>
                          <input id="edit-paper-minutes" className="bh-input" type="number" min={1} max={300} data-paper-undo-input=""
                            value={minutesInput} onChange={(e) => setMinutesInput(e.target.value)} />
                        </div>
                      )}
                    </div>

                    <div className={styles.switchList}>
                      <label className={styles.switchRow}>
                        <div>
                          <b>题目乱序</b>
                          <span>每次开始练习时随机打乱本卷题目顺序</span>
                        </div>
                        <input type="checkbox" role="switch" checked={shuffleQuestions}
                          onChange={(e) => setShuffleQuestions(e.target.checked)} />
                      </label>
                      <label className={styles.switchRow}>
                        <div>
                          <b>选项乱序</b>
                          <span>随机打乱每道选择题 A/B/C/D 选项顺序，防止位置记忆</span>
                        </div>
                        <input type="checkbox" role="switch" checked={shuffleOptions}
                          onChange={(e) => setShuffleOptions(e.target.checked)} />
                      </label>
                      <label className={styles.switchRow}>
                        <div>
                          <b>隐藏题目标签</b>
                          <span>开启后，答题时隐藏题型、难度、科目和年份标签</span>
                        </div>
                        <input type="checkbox" role="switch" checked={!showQuestionTags}
                          onChange={(e) => setShowQuestionTags(!e.target.checked)} />
                      </label>
                      <label className={styles.switchRow}>
                        <b>是否提供解析</b>
                        <input type="checkbox" role="switch" checked={provideAnalysis}
                          onChange={(event) => setProvideAnalysis(event.target.checked)} />
                      </label>
                    </div>
                  </fieldset>
                </div>
              </Tabs.Panel>
              </div>

              <Tabs.Panel value="pick" className={styles.pickListPanel}>
                {librarySource === 'mine' ? (
                  <CustomQuestionLibrary filterSlot={customFilterSlot} />
                ) : pickerPagination.items.length === 0 ? (
                  <div className={`bh-empty ${styles.pickEmptyCard}`} data-reveal="item">
                    <b>没有匹配的题目</b>
                    换个关键词或科目试试
                    {hasPickFilter && (
                      <button type="button" className="bh-btn bh-btn-ghost" onClick={resetPickFilters}>重置筛选</button>
                    )}
                  </div>
                ) : (
                  <div ref={pickerResultsRef} className={libStyles.listCard}>
                    <div className="bh-lib-list">
                      {pickerPagination.items.map((q: Question) => {
                        const code = libraryQuestionCode(q)
                        const subjectTags = new Set(
                          [q.subject, ...(q.topics ?? [])].filter((tag) => tag && tag !== '综合应用题'),
                        )
                        const levelTone = q.level === '较难' ? 'red' : q.level === '中等' ? 'amber' : undefined
                        const checked = selectedSet.has(q.id)
                        return (
                          <label key={q.id} className={`bh-lib-item ${styles.pickerLibItem}${checked ? ` ${styles.pickerLibItemOn}` : ''}`}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleQuestion(q.id)}
                            />
                            {code && <span className={`bh-lib-no ${libStyles.questionCode}`}>{code}</span>}
                            <span className="bh-lib-main min-w-0 overflow-hidden">
                              <QuestionMarkdown className="bh-lib-stem" text={q.stem} singleLine />
                              <span className={libStyles.questionTags}>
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
                          </label>
                        )
                      })}
                    </div>
                    <Pagination
                      variant="library"
                      sticky
                      page={pickerPagination.page}
                      pageCount={pickerPagination.pageCount}
                      label="选题分页"
                      onChange={(page) => {
                        if (page === pickerPagination.page) return
                        pickerPagination.setPage(page)
                        window.scrollTo({ top: 0 })
                      }}
                    />
                  </div>
                )}
              </Tabs.Panel>
            </Tabs.Root>

            <aside className={styles.statCard} aria-label="试卷蓝图" data-reveal="off">
              <div className={styles.blueprintRingWrap}>
                <div
                  className={styles.blueprintRing}
                  style={{
                    background: `conic-gradient(var(--grape) ${Math.min(100, Math.round((flatQuestionIds.length / BLUEPRINT_TARGET_COUNT) * 100)) * 3.6}deg, var(--cream) 0)`,
                  }}
                >
                  <div className={styles.blueprintRingInner}>{flatQuestionIds.length}</div>
                </div>
                <div className={styles.blueprintHeadText}>
                  <h2>试卷蓝图</h2>
                  <p>满分 {totalPoints} 分 · 预计 {flatQuestionIds.length || timed ? `${estimatedMinutes} 分钟` : '—'}</p>
                </div>
              </div>

              <div className={styles.barGroup}>
                <div className={styles.statLabel}>科目占比</div>
                {subjectStats.map((s) => (
                  <div key={s.name} className={styles.barItem}>
                    <div className={styles.barHead}><span>{s.name}</span><span>{s.count} 题 · {s.pct}%</span></div>
                    <div className={styles.barTrack}><div className={styles.barFill} style={{ width: `${s.pct}%` }} /></div>
                  </div>
                ))}
              </div>

              {flatQuestionIds.length > 0 && (
                <div className={styles.barGroup}>
                  <div className={styles.statLabel}>难度分布</div>
                  {difficultyStats.map((d) => (
                    <div key={d.key} className={styles.barItem}>
                      <div className={styles.barHead}><span>{d.label}</span><span>{d.count} 题 · {d.pct}%</span></div>
                      <div className={styles.barTrack}><div className={`${styles.barFill} ${d.barClass}`} style={{ width: `${d.pct}%` }} /></div>
                    </div>
                  ))}
                </div>
              )}

              <dl className={styles.ruleSummary}>
                <div><dt>及格线</dt><dd>{passPercent ? `${passPoints} 分（${passPercent}%）` : '未设置'}</dd></div>
                <div><dt>{timed ? '整卷限时' : '预计耗时'}</dt><dd>{flatQuestionIds.length || timed ? `${estimatedMinutes} 分钟` : '—'}</dd></div>
                <div><dt>判分时机</dt><dd>{gradingMode === 'after_submit' ? '交卷后判分' : '即时判分'}</dd></div>
                <div><dt>乱序</dt><dd>{shuffleQuestions ? '题目乱序' : '固定题序'} · {shuffleOptions ? '选项乱序' : '固定选项'}</dd></div>
                <div><dt>题目标签</dt><dd>{showQuestionTags ? '显示' : '隐藏'}</dd></div>
              </dl>
            </aside>
          </div>
        </div>
      </div>

      <Modal open={deleteOpen} compact title="删除试卷？" onClose={() => !deleteMutation.isPending && setDeleteOpen(false)} footer={
        <>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={deleteMutation.isPending}
            onClick={() => setDeleteOpen(false)}>取消</button>
          <button type="button" className={`bh-btn bh-btn-ghost ${styles.dangerBtn}`} disabled={deleteMutation.isPending}
            onClick={() => deleteMutation.mutate()}>
            {deleteMutation.isPending ? '正在删除…' : '确认删除'}
          </button>
        </>
      }>
        <p>删除后「{title || detail.title}」将从我的试卷中移除，无法恢复。</p>
      </Modal>

      {builderMode && (
        <PracticePaperBuilder
          mode={builderMode}
          selectedIds={flatQuestionIds}
          filteredIds={filteredCatalog.map((q) => q.id)}
          catalogIds={allCatalog.map((q) => q.id)}
          onClose={() => {
            savedRef.current = false
            setBuilderMode(null)
          }}
          onSaved={() => { savedRef.current = true }}
        />
      )}

      {blocker.state === 'blocked' && (
        <Modal open compact title="放弃未保存的修改？" onClose={blocker.reset} footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={blocker.reset}>继续编辑</button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={blocker.proceed}>放弃并离开</button>
          </>
        }>
          <p>当前试卷修改尚未保存，离开后将丢失本次更改。</p>
        </Modal>
      )}
    </main>
  )
}
