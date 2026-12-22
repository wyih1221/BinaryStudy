import { useEffect, useMemo, useRef, useState } from 'react'
import { Tabs } from '@base-ui/react/tabs'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useBeforeUnload, useBlocker, useNavigate, useParams } from 'react-router-dom'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { levelLabel } from '../../components/LevelTag'
import { Modal } from '../../components/Modal'
import { Pagination, useListPagination } from '../../components/Pagination'
import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import tagChipStyles from '../../components/TagChip.module.css'
import type { Question } from '../../data/types'
import { libraryMinePath, libraryQuestionCode, practiceMinePath, practicePaperEditPath } from '../../lib/studyRoutes'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'
import { usePracticeStore } from '../../stores/practice'
import { practicePapersApi, practicePapersKey } from '../../api/practicePapers'
import type { GradingMode, PracticePaperDetail, PracticePaperSection, PracticePaperSettings } from '../../api/practicePapers'
import { CustomQuestionLibrary } from '../library/CustomQuestionLibrary'
import { LibraryFilterPanel } from '../library/LibraryFilterPanel'
import filterStyles from '../library/LibraryFilterPanel.module.css'
import { buildOrderedTagGroups } from '../library/libraryTagOrder'
import { PracticePaperBuilder } from '../library/PracticePaperBuilder'
import libStyles from '../library/PracticePaperBuilder.module.css'
import { PracticePaperPreviewModal } from './PracticePaperPreviewModal'
import styles from './PracticePaperEditPage.module.css'

type EditorTab = 'arrange' | 'pick' | 'settings'
type SortKind = 'subject' | 'year' | 'difficulty' | 'shuffle'

const LEVEL_RANK: Record<string, number> = { '简单': 1, '中等': 2, '较难': 3, '未标注': 4 }
const SUBJECT_LIST = ['数据结构', '计算机组成原理', '操作系统', '计算机网络']
const BLUEPRINT_TARGET_COUNT = 40
const EDITOR_TABS = [
  { value: 'pick', label: '选题' },
  { value: 'arrange', label: '编排' },
  { value: 'settings', label: '设置' },
] as const

const EMPTY_PAPER_DETAIL: PracticePaperDetail = {
  key: '',
  title: '自定义试卷',
  count: 0,
  timeLimitMinutes: null,
  editable: true,
  settings: null,
  questionIds: [],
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

export function PracticePaperEditPage() {
  const { paperKey } = useParams()
  const isCreate = !paperKey
  const userId = useAuth((state) => state.user?.id)
  const query = useQuery({
    queryKey: ['practice-paper-detail', userId, paperKey],
    queryFn: () => practicePapersApi.getPaper(paperKey!),
    enabled: !isCreate,
    refetchOnMount: 'always',
  })

  if (isCreate) {
    return <PaperEditorWorkbench key="create" mode="create" detail={EMPTY_PAPER_DETAIL} />
  }

  if (query.isError || (query.data && !query.data.editable)) {
    const message = query.isError
      ? query.error.message
      : '此试卷已有练习记录，无法直接编辑，可返回「我的试卷」复制为新卷后编辑。'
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
  const choiceCatalog = useMemo(() => allCatalog.filter((q) => q.type !== '综合题'), [allCatalog])
  const questionsById = useMemo(() => new Map(choiceCatalog.map((q) => [q.id, q])), [choiceCatalog])

  const [tab, setTab] = useState<EditorTab>(isCreate ? 'pick' : 'arrange')
  const [librarySource, setLibrarySource] = useState<'official' | 'mine'>('official')
  const [customFilterSlot, setCustomFilterSlot] = useState<HTMLDivElement | null>(null)
  const [builderMode, setBuilderMode] = useState<'filtered' | 'random' | null>(null)
  const [title, setTitle] = useState(detail.title)
  const [description, setDescription] = useState(detail.settings?.description ?? '')
  const [tags, setTags] = useState<string[]>(detail.settings?.tags ?? [])
  const [tagDraft, setTagDraft] = useState('')
  const [timed, setTimed] = useState(detail.timeLimitMinutes !== null)
  const [minutesInput, setMinutesInput] = useState(detail.timeLimitMinutes !== null ? String(detail.timeLimitMinutes) : '60')
  const [defaultPoints, setDefaultPoints] = useState(detail.settings?.defaultPoints && detail.settings.defaultPoints > 0 ? detail.settings.defaultPoints : 2)
  const [pointsMap, setPointsMap] = useState<Record<string, number>>(detail.settings?.points ?? {})
  const [passPercent, setPassPercent] = useState(detail.settings?.passPercent ?? 60)
  const [shuffleQuestions, setShuffleQuestions] = useState(Boolean(detail.settings?.shuffleQuestions))
  const [shuffleOptions, setShuffleOptions] = useState(Boolean(detail.settings?.shuffleOptions))
  const [gradingMode, setGradingMode] = useState<GradingMode>(detail.settings?.gradingMode ?? 'instant')
  const [sections, setSections] = useState<PracticePaperSection[]>(() => buildInitialSections(detail))

  // UI 辅助状态
  const [batchPoints, setBatchPoints] = useState(String(defaultPoints))
  const [showFillBar, setShowFillBar] = useState(false)
  const [fillCount, setFillCount] = useState(5)
  const [fillSubject, setFillSubject] = useState('全部')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [dragInfo, setDragInfo] = useState<{ secId: string; qid: string } | null>(null)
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

  const initialSnapshot = useMemo(() => JSON.stringify({
    title: detail.title,
    timeLimitMinutes: detail.timeLimitMinutes,
    questionIds: detail.questionIds,
    settings: detail.settings ?? null,
  }), [detail])

  const currentSettings: PracticePaperSettings = useMemo(() => {
    const cleanPoints: Record<string, number> = {}
    for (const id of flatQuestionIds) {
      const p = pointsMap[id]
      if (p !== undefined && p !== defaultPoints) cleanPoints[id] = p
    }
    return {
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      passPercent,
      defaultPoints,
      ...(Object.keys(cleanPoints).length > 0 ? { points: cleanPoints } : {}),
      sections,
      shuffleQuestions,
      shuffleOptions,
      gradingMode,
    }
  }, [description, tags, passPercent, defaultPoints, pointsMap, flatQuestionIds, sections, shuffleQuestions, shuffleOptions, gradingMode])

  const currentSnapshot = useMemo(() => JSON.stringify({
    title: title.trim(),
    timeLimitMinutes: timed ? Number(minutesInput) : null,
    questionIds: flatQuestionIds,
    settings: currentSettings,
  }), [title, timed, minutesInput, flatQuestionIds, currentSettings])

  const savedRef = useRef(false)
  const isDirty = isCreate
    ? (
      flatQuestionIds.length > 0
      || title.trim() !== detail.title
      || description.trim() !== ''
      || tags.length > 0
      || timed
      || defaultPoints !== 2
      || passPercent !== 60
      || shuffleQuestions
      || shuffleOptions
      || gradingMode !== 'instant'
    )
    : currentSnapshot !== initialSnapshot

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
      void client.invalidateQueries({ queryKey: practicePapersKey })
      void client.invalidateQueries({ queryKey: ['practice-paper-detail'] })
      toast(isCreate ? '试卷已创建' : '试卷已保存', 'ok')
      navigate(practiceMinePath)
    },
    onError: (err) => toast(err instanceof Error ? err.message : '保存失败', 'error'),
  })

  const duplicateMutation = useMutation({
    mutationFn: () => practicePapersApi.duplicate(detail.key),
    onSuccess: (copy) => {
      savedRef.current = true
      void client.invalidateQueries({ queryKey: practicePapersKey })
      toast(`已复制为「${copy.title}」`, 'ok')
      navigate(practicePaperEditPath(copy.key))
    },
    onError: (err) => toast(err instanceof Error ? err.message : '复制失败', 'error'),
  })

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
    const pool = choiceCatalog.filter((q) => !selectedSet.has(q.id) && (!oldQ || q.subject === oldQ.subject))
    const fallback = choiceCatalog.filter((q) => !selectedSet.has(q.id))
    const candidates = pool.length > 0 ? pool : fallback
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

  function randomFill() {
    const count = Math.max(1, Math.min(40, fillCount))
    const pool = choiceCatalog.filter((q) => !selectedSet.has(q.id) && (fillSubject === '全部' || q.subject === fillSubject))
    if (pool.length === 0) {
      toast('当前范围内没有可补入的未选题目')
      return
    }
    const shuffled = [...pool]
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    const addIds = shuffled.slice(0, count).map((q) => q.id)
    setSections((prev) => {
      if (prev.length === 0) return [{ id: 'sec-1', title: '第 1 部分', questionIds: addIds }]
      const last = prev[prev.length - 1]
      return [...prev.slice(0, -1), { ...last, questionIds: [...last.questionIds, ...addIds] }]
    })
    setShowFillBar(false)
    toast(`已随机补入 ${addIds.length} 道题`, 'ok')
  }

  function addSection() {
    const id = `sec-${Date.now()}`
    setSections((prev) => [...prev, { id, title: `第 ${prev.length + 1} 部分`, questionIds: [] }])
  }

  function autoSectionBySubject() {
    const grouped = new Map<string, string[]>()
    for (const id of flatQuestionIds) {
      const subj = questionsById.get(id)?.subject ?? '其他'
      grouped.set(subj, [...(grouped.get(subj) ?? []), id])
    }
    const next: PracticePaperSection[] = []
    for (const subj of [...SUBJECT_LIST, ...grouped.keys()]) {
      const ids = grouped.get(subj)
      if (!ids || ids.length === 0 || next.some((s) => s.title === subj)) continue
      next.push({ id: `sec-${next.length + 1}`, title: subj, questionIds: ids })
    }
    if (next.length > 0) setSections(next)
    toast('已按科目自动分节', 'ok')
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
      if (!a || !b) return 0
      if (kind === 'subject') return a.subject.localeCompare(b.subject, 'zh-CN')
      if (kind === 'year') return (a.year ?? 0) - (b.year ?? 0) || (a.number ?? 0) - (b.number ?? 0)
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

  function applyUniformPoints() {
    const val = Number(batchPoints)
    if (!Number.isInteger(val) || val < 1 || val > 100) {
      toast('请输入 1 至 100 的整数分值', 'error')
      return
    }
    setDefaultPoints(val)
    setPointsMap({})
    toast(`已将全卷每题统一设为 ${val} 分`, 'ok')
  }

  function handleDropOnQuestion(targetSecId: string, targetQid: string) {
    if (!dragInfo || dragInfo.qid === targetQid) return
    setSections((prev) => {
      const withoutSource = prev.map((sec) => ({
        ...sec,
        questionIds: sec.questionIds.filter((id) => id !== dragInfo.qid),
      }))
      return withoutSource.map((sec) => {
        if (sec.id !== targetSecId) return sec
        const idx = sec.questionIds.indexOf(targetQid)
        const next = [...sec.questionIds]
        next.splice(idx === -1 ? next.length : idx, 0, dragInfo.qid)
        return { ...sec, questionIds: next }
      })
    })
    setDragInfo(null)
  }

  function handleDropOnSection(targetSecId: string) {
    if (!dragInfo) return
    setSections((prev) => {
      const withoutSource = prev.map((sec) => ({
        ...sec,
        questionIds: sec.questionIds.filter((id) => id !== dragInfo.qid),
      }))
      return withoutSource.map((sec) => (
        sec.id === targetSecId
          ? { ...sec, questionIds: [...sec.questionIds, dragInfo.qid] }
          : sec
      ))
    })
    setDragInfo(null)
  }

  // 题库选题过滤
  const pickerSubjects = useMemo(
    () => ['全部', ...new Set(choiceCatalog.map((q) => q.subject))],
    [choiceCatalog],
  )
  const topicGroups = useMemo(
    () => buildOrderedTagGroups(choiceCatalog, pickerSubjects, pickSubject, (q) => q.topics ?? []),
    [choiceCatalog, pickerSubjects, pickSubject],
  )
  const years = useMemo(
    () => [...new Set(choiceCatalog.flatMap((q) => (q.year ? [q.year] : [])))].sort((a, b) => b - a),
    [choiceCatalog],
  )
  const pickerDifficulties = useMemo(
    () => [...new Set(choiceCatalog.map((q) => q.level))].sort((a, b) => (LEVEL_RANK[a] ?? 9) - (LEVEL_RANK[b] ?? 9)),
    [choiceCatalog],
  )
  const hasPickFilter = pickSubject !== '全部' || pickTopics.length > 0 || pickYears.length > 0
    || pickDifficulties.length > 0 || pickTypes.length > 0 || pickFavOnly || pickKeyword.trim() !== ''
  const filteredCatalog = useMemo(() => {
    const kw = pickKeyword.trim().toLowerCase()
    const matchCode = /^\d{7}$/.test(kw)
    return choiceCatalog.filter((q) => {
      if (pickFavOnly && !favorites.includes(q.id)) return false
      if (pickSubject !== '全部' && q.subject !== pickSubject) return false
      if (pickTopics.length > 0 && !pickTopics.some((t) => q.topics?.includes(t))) return false
      if (pickYears.length > 0 && (q.year === undefined || !pickYears.includes(q.year))) return false
      if (pickDifficulties.length > 0 && !pickDifficulties.includes(q.level)) return false
      if (pickTypes.length > 0 && !pickTypes.includes('选择题')) return false
      if (matchCode) return libraryQuestionCode(q) === kw
      if (kw && ![q.stem, q.subject, ...(q.topics ?? []), q.ai].some((t) => t.toLowerCase().includes(kw))) return false
      return true
    })
  }, [choiceCatalog, pickSubject, pickTopics, pickYears, pickDifficulties, pickTypes, pickFavOnly, favorites, pickKeyword])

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

  const busy = saveMutation.isPending || duplicateMutation.isPending || deleteMutation.isPending

  let globalSeq = 0

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ backgroundColor: 'var(--color-bg)' }}>
      <div className="app-page-content">
        <div className={styles.shell}>
          <header className="v3-page-head">
            <h1 className="flex min-w-0 items-center gap-2 v41-page-title">
              <PageTitleIcon route="/practice" />
              {isCreate ? '新建试卷' : '编辑试卷'}
            </h1>
            <div className={styles.topbarActions}>
              {isDirty && <span className={styles.draftStatus}>未保存</span>}
              {isCreate && (
                <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || !choiceCatalog.length}
                  onClick={() => setBuilderMode('random')}>随机组卷</button>
              )}
              <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || flatQuestionIds.length === 0}
                onClick={() => setPreviewOpen(true)}>预览</button>
              {!isCreate && (
                <>
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={busy}
                    onClick={() => duplicateMutation.mutate()}>复制为新卷</button>
                  <button type="button" className={`bh-btn bh-btn-ghost ${styles.dangerBtn}`} disabled={busy}
                    onClick={() => setDeleteOpen(true)}>删除</button>
                </>
              )}
              <button type="button" className="bh-btn bh-btn-grape" disabled={busy || flatQuestionIds.length === 0 || !title.trim()}
                onClick={() => saveMutation.mutate()}>
                {saveMutation.isPending ? '正在保存…' : '保存试卷'}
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
                  <SegmentedSlider variant="gray" role="tablist" aria-label="试卷编辑">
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
                          {value === 'arrange' && flatQuestionIds.length > 0 && (
                            <span className={styles.tabCount}>{flatQuestionIds.length}</span>
                          )}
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
                      questionTypes={['选择题']}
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

                <Tabs.Panel value="arrange" className={styles.panel}>
                <div className={styles.arrangeTools}>
                  <button type="button" className="bh-btn bh-btn-ghost" onClick={addSection}>新建分节</button>
                  <button type="button" className="bh-btn bh-btn-ghost" aria-expanded={showFillBar}
                    onClick={() => setShowFillBar((v) => !v)}>随机补题</button>
                </div>
                <details className={styles.toolsDetails}>
                  <summary>批量编排</summary>
                  <div className={styles.arrangeTools}>
                    <button type="button" className="bh-btn bh-btn-ghost" onClick={autoSectionBySubject}>按科目分节</button>
                    <label className={styles.inlineControl}>
                      排序
                      <select aria-label="一键排序" defaultValue="" onChange={(e) => {
                        if (e.target.value) sortQuestions(e.target.value as SortKind)
                        e.target.value = ''
                      }}>
                        <option value="" disabled>选择排序…</option>
                        <option value="subject">按科目</option>
                        <option value="year">按年份</option>
                        <option value="difficulty">按难度</option>
                        <option value="shuffle">随机打乱</option>
                      </select>
                    </label>
                    <span className={styles.inlineControl}>
                      统一设分
                      <input className={styles.batchPointsInput} type="number" min={1} max={100}
                        aria-label="统一每题分值" value={batchPoints} onChange={(e) => setBatchPoints(e.target.value)} />
                      <button type="button" className={styles.miniBtn} onClick={applyUniformPoints}>应用</button>
                    </span>
                  </div>
                </details>

                {showFillBar && (
                  <div className={styles.fillBar}>
                    <span>从</span>
                    <select aria-label="补题科目" value={fillSubject} onChange={(e) => setFillSubject(e.target.value)}>
                      <option value="全部">全部科目</option>
                      {SUBJECT_LIST.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <span>随机补入</span>
                    <input type="number" min={1} max={40} style={{ width: 64 }} aria-label="补题数量"
                      value={fillCount} onChange={(e) => setFillCount(Number(e.target.value))} />
                    <span>道未选题目</span>
                    <button type="button" className="bh-btn bh-btn-grape" onClick={randomFill}>确认补入</button>
                    <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setShowFillBar(false)}>收起</button>
                  </div>
                )}

                {flatQuestionIds.length === 0 && (
                  <div className="bh-empty">
                    试卷还没有题目
                    <button type="button" className="bh-btn bh-btn-grape" onClick={() => setTab('pick')}>从题库选题</button>
                  </div>
                )}

                {sections.map((sec, secIdx) => {
                  const secPoints = sec.questionIds.reduce((sum, id) => sum + (pointsMap[id] ?? defaultPoints), 0)
                  return (
                    <div
                      key={sec.id}
                      className={styles.sectionBlock}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => handleDropOnSection(sec.id)}
                    >
                      <div className={styles.sectionHead}>
                        <input
                          className={styles.sectionTitleInput}
                          value={sec.title}
                          maxLength={60}
                          aria-label={`第 ${secIdx + 1} 分节标题`}
                          onChange={(e) => setSections((prev) => prev.map((s) => s.id === sec.id ? { ...s, title: e.target.value } : s))}
                        />
                        <span className={styles.sectionMeta}>{sec.questionIds.length} 题 · {secPoints} 分</span>
                        <div className={styles.sectionBtns}>
                          <button type="button" className={styles.miniBtn} disabled={secIdx === 0}
                            onClick={() => setSections((prev) => {
                              const next = [...prev]
                              ;[next[secIdx - 1], next[secIdx]] = [next[secIdx], next[secIdx - 1]]
                              return next
                            })}>上移</button>
                          <button type="button" className={styles.miniBtn} disabled={secIdx === sections.length - 1}
                            onClick={() => setSections((prev) => {
                              const next = [...prev]
                              ;[next[secIdx + 1], next[secIdx]] = [next[secIdx], next[secIdx + 1]]
                              return next
                            })}>下移</button>
                          {sections.length > 1 && (
                            <button type="button" className={styles.miniBtn} onClick={() => removeSection(sec.id)}>删节</button>
                          )}
                        </div>
                      </div>

                      <div className={styles.qList}>
                        {sec.questionIds.map((qid, qIdx) => {
                          const q = questionsById.get(qid)
                          globalSeq += 1
                          const code = q ? libraryQuestionCode(q) : qid
                          const pts = pointsMap[qid] ?? defaultPoints
                          return (
                            <div
                              key={qid}
                              className={`${styles.qRow}${dragInfo?.qid === qid ? ` ${styles.qRowDragging}` : ''}`}
                              draggable
                              onDragStart={() => setDragInfo({ secId: sec.id, qid })}
                              onDragEnd={() => setDragInfo(null)}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => {
                                e.stopPropagation()
                                handleDropOnQuestion(sec.id, qid)
                              }}
                            >
                              <div className={styles.qDragHandle} title="拖拽调整顺序">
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
                                    className={styles.ptsInput}
                                    type="number"
                                    min={1}
                                    max={100}
                                    aria-label={`第 ${globalSeq} 题分值`}
                                    value={pts}
                                    onChange={(e) => {
                                      const v = Math.max(1, Math.min(100, Number(e.target.value) || 1))
                                      setPointsMap((prev) => ({ ...prev, [qid]: v }))
                                    }}
                                  />
                                  分
                                </label>
                                <button type="button" className={styles.miniBtn} disabled={qIdx === 0}
                                  onClick={() => moveQuestionInSection(sec.id, qIdx, -1)}>↑</button>
                                <button type="button" className={styles.miniBtn} disabled={qIdx === sec.questionIds.length - 1}
                                  onClick={() => moveQuestionInSection(sec.id, qIdx, 1)}>↓</button>
                                <button type="button" className={styles.miniBtn} onClick={() => replaceWithAnother(sec.id, qid)}>换一题</button>
                                <button type="button" className={styles.miniBtn} onClick={() => removeQuestion(qid)}>移除</button>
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
                <div className={styles.settingsGrid}>
                  <fieldset className={styles.settingGroup}>
                    <legend>试卷信息</legend>
                    <div className="bh-field">
                      <label htmlFor="edit-paper-title">试卷名称</label>
                      <input id="edit-paper-title" className="bh-input" maxLength={100}
                        placeholder="输入试卷名称…" value={title}
                        onChange={(e) => setTitle(e.target.value)} />
                    </div>
                    <div className="bh-field">
                      <label htmlFor="edit-paper-desc">试卷说明 / 备注</label>
                      <textarea id="edit-paper-desc" className="bh-input" rows={3} maxLength={500}
                        placeholder="写给自己的考试说明或复习目标（选填，最多 500 字）"
                        value={description} onChange={(e) => setDescription(e.target.value)} />
                    </div>

                    <div className="bh-field">
                      <label htmlFor="edit-paper-tag">试卷标签（最多 10 个，回车添加）</label>
                      <div className={styles.tagEditor}>
                        {tags.map((t) => (
                          <button key={t} type="button" className={styles.tagChipBtn}
                            onClick={() => setTags((prev) => prev.filter((item) => item !== t))}>
                            {t} ×
                          </button>
                        ))}
                        <input
                          id="edit-paper-tag"
                          className={styles.tagInputInline}
                          maxLength={24}
                          placeholder={tags.length >= 10 ? '已达上限' : '输入标签后按回车'}
                          disabled={tags.length >= 10}
                          value={tagDraft}
                          onChange={(e) => setTagDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              const next = tagDraft.trim()
                              if (next && !tags.includes(next) && tags.length < 10) {
                                setTags((prev) => [...prev, next])
                                setTagDraft('')
                              }
                            }
                          }}
                        />
                      </div>
                    </div>
                  </fieldset>
                  <fieldset className={styles.settingGroup}>
                    <legend>评分规则</legend>
                    <div className={styles.fieldGrid2}>
                      <div className="bh-field">
                        <label htmlFor="edit-default-pts">默认每题分值</label>
                        <input id="edit-default-pts" className="bh-input" type="number" min={1} max={100}
                          value={defaultPoints} onChange={(e) => setDefaultPoints(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} />
                      </div>
                      <div className="bh-field">
                        <label htmlFor="edit-pass-pct">及格线百分比（{passPercent}% · {passPoints} 分）</label>
                        <input id="edit-pass-pct" className="bh-input" type="number" min={0} max={100}
                          value={passPercent} onChange={(e) => setPassPercent(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
                      </div>
                    </div>

                    <div className={styles.modeCards}>
                      <button type="button" className={styles.modeCard} aria-pressed={gradingMode === 'instant'}
                        onClick={() => setGradingMode('instant')}>
                        <b>刷题模式</b>
                        <span>答题后立即显示对错和解析</span>
                      </button>
                      <button type="button" className={styles.modeCard} aria-pressed={gradingMode === 'after_submit'}
                        onClick={() => setGradingMode('after_submit')}>
                        <b>模考模式</b>
                        <span>交卷后显示总分和解析</span>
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
                          <input id="edit-paper-minutes" className="bh-input" type="number" min={1} max={300}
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
                    </div>
                  </fieldset>
                </div>
              </Tabs.Panel>
              </div>

              <Tabs.Panel value="pick" className={styles.pickListPanel}>
                {librarySource === 'mine' ? (
                  <CustomQuestionLibrary filterSlot={customFilterSlot} />
                ) : pickerPagination.items.length === 0 ? (
                  <div className={`bh-empty ${styles.pickEmptyCard}`}>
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
                              className={styles.pickerCheckbox}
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
                                <span className={tagChipStyles.chip} data-tone="orange">选择题</span>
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

            <aside className={styles.statCard} aria-label="试卷蓝图">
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
              </dl>
              <Link className={styles.relatedLink} to={libraryMinePath}>前往自建题库 ↗</Link>
            </aside>
          </div>
        </div>
      </div>

      <PracticePaperPreviewModal
        open={previewOpen}
        title={title}
        description={description}
        totalPoints={totalPoints}
        passPoints={passPoints}
        timeLimitMinutes={timed ? Number(minutesInput) || null : null}
        sections={sections}
        questionsById={questionsById}
        pointsMap={pointsMap}
        defaultPoints={defaultPoints}
        onClose={() => setPreviewOpen(false)}
      />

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
          catalogIds={choiceCatalog.map((q) => q.id)}
          onClose={() => setBuilderMode(null)}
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
