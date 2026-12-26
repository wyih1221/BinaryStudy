import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { libraryMinePath, libraryOfficialPath, mindMapMinePath, mindMapOfficialPath, notesDeletedPath, notesDraftsPath, practiceMinePath, practiceOfficialPath } from '../../lib/studyRoutes'
import { focusApi, type FocusRecord, type FocusStatus } from '../../api/focus'
import { ApiError } from '../../api/http'
import { getToken } from '../../lib/token'
import { mmss } from '../../lib/time'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'

const studyPageTitles: Record<string, string> = {
  [libraryOfficialPath]: '官方题库',
  [mindMapOfficialPath]: '官方导图',
  [practiceOfficialPath]: '官方试卷',
  [notesDraftsPath]: '草稿',
  [notesDeletedPath]: '最近删除',
  [libraryMinePath]: '我的题库',
  [mindMapMinePath]: '我的导图',
  [practiceMinePath]: '我的试卷',
}

type TimerMode = 'focus' | 'break'

interface PersistedTimer {
  mode: TimerMode
  focusMins: number
  breakMins: number
  label: string
  left: number
  running: boolean
  startedAt: string
  endAt: number | null
  defaults?: { focus: number; break: number }
}

function timerStorageKey(userId: number) {
  return `bh.focus.timer:${userId}`
}

function pendingKey(userId: number) {
  return `bh.focus.pending:${userId}:`
}

function sameRecord(a: FocusRecord, b: FocusRecord) {
  return a.label === b.label && a.plannedMinutes === b.plannedMinutes && a.actualSeconds === b.actualSeconds &&
    a.status === b.status && Date.parse(a.startedAt) === Date.parse(b.startedAt) && Date.parse(a.finishedAt) === Date.parse(b.finishedAt)
}

function describeRecord(record: FocusRecord) {
  return `「${record.label}」计划 ${record.plannedMinutes} 分钟，实际 ${record.actualSeconds} 秒，${record.status === 'completed' ? '完成' : '提前结束'}于 ${new Date(record.finishedAt).toLocaleString()}`
}

function pendingRecords(userId: number | undefined) {
  const records: FocusRecord[] = []
  if (userId == null) return records
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(pendingKey(userId))) continue
      const raw = localStorage.getItem(key)
      if (!raw) continue
      try {
        const record: FocusRecord = JSON.parse(raw)
        if (key === pendingKey(userId) + record.startedAt && Number.isFinite(Date.parse(record.finishedAt))) records.push(record)
      } catch {
        // A damaged entry must not hide the remaining unsent records.
      }
    }
  } catch {
    // Storage can be disabled. Current-session retries still work in memory.
  }
  return records
}

function readPersistedTimer(userId: number | undefined): PersistedTimer | null {
  if (userId == null) return null
  try {
    const raw = localStorage.getItem(timerStorageKey(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PersistedTimer>
    if (
      (parsed.mode !== 'focus' && parsed.mode !== 'break') ||
      typeof parsed.focusMins !== 'number' ||
      typeof parsed.breakMins !== 'number' ||
      typeof parsed.left !== 'number' ||
      typeof parsed.running !== 'boolean' ||
      typeof parsed.startedAt !== 'string'
    ) {
      return null
    }
    return {
      mode: parsed.mode,
      focusMins: parsed.focusMins,
      breakMins: parsed.breakMins,
      label: typeof parsed.label === 'string' ? parsed.label : '',
      left: parsed.left,
      running: parsed.running,
      startedAt: parsed.startedAt,
      endAt: typeof parsed.endAt === 'number' ? parsed.endAt : null,
      defaults: typeof parsed.defaults?.focus === 'number' && typeof parsed.defaults.break === 'number'
        ? parsed.defaults
        : undefined,
    }
  } catch {
    return null
  }
}

function writePersistedTimer(userId: number | undefined, data: PersistedTimer | null) {
  if (userId == null) return
  try {
    if (data) localStorage.setItem(timerStorageKey(userId), JSON.stringify(data))
    else localStorage.removeItem(timerStorageKey(userId))
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}

export const DEFAULT_FOCUS_MINUTES = 25
export const DEFAULT_BREAK_MINUTES = 5
export const MAX_FOCUS_MINUTES = 180
export const MAX_BREAK_MINUTES = 30

function useFocusTimerState(userId: number | undefined) {
  const { pathname } = useLocation()
  const queryClient = useQueryClient()
  const defaultFocus = useAuth((state) => state.user?.settings?.focusMinutes ?? DEFAULT_FOCUS_MINUTES)
  const defaultBreak = useAuth((state) => state.user?.settings?.breakMinutes ?? DEFAULT_BREAK_MINUTES)
  const restoredRef = useRef<PersistedTimer | null | undefined>(undefined)
  if (restoredRef.current === undefined) {
    restoredRef.current = readPersistedTimer(userId)
  }
  const restored = restoredRef.current
  const appliedDefaults = useRef(restored?.defaults ?? { focus: defaultFocus, break: defaultBreak })
  const restoredTotal = restored ? (restored.mode === 'focus' ? restored.focusMins : restored.breakMins) * 60 : defaultFocus * 60
  const restoredEndAt = restored?.running && restored.endAt != null ? restored.endAt : null
  const restoredLeft = restored
    ? restoredEndAt != null
      ? Math.max(0, Math.ceil((restoredEndAt - Date.now()) / 1000))
      : Math.max(1, Math.min(restoredTotal, Math.floor(restored.left)))
    : defaultFocus * 60

  const [mode, setMode] = useState<TimerMode>(restored?.mode ?? 'focus')
  const [focusMins, setFocusMins] = useState(restored?.focusMins ?? defaultFocus)
  const [breakMins, setBreakMins] = useState(restored?.breakMins ?? defaultBreak)
  const [customFocus, setCustomFocus] = useState('')
  const [customBreak, setCustomBreak] = useState(String(restored?.breakMins ?? defaultBreak))
  const [label, setLabel] = useState(restored?.label ?? '')
  const [left, setLeft] = useState(restoredLeft)
  const [running, setRunning] = useState(restoredEndAt != null)
  const [saving, setSaving] = useState(false)
  const [pending, setPending] = useState(() => pendingRecords(userId))
  const [recordVersion, setRecordVersion] = useState(0)
  const [startedAt, setStartedAt] = useState<string | null>(restored?.startedAt ?? null)
  const timerActive = startedAt !== null
  const configurationLocked = timerActive || saving
  const minutes = mode === 'focus' ? focusMins : breakMins
  const totalSeconds = minutes * 60
  const endAtRef = useRef<number | null>(restoredEndAt)
  const baseTitleRef = useRef('')

  useEffect(() => {
    if (configurationLocked) return
    const previous = appliedDefaults.current
    if (previous.focus !== defaultFocus) {
      setFocusMins(defaultFocus)
      setCustomFocus('')
      if (mode === 'focus') setLeft(defaultFocus * 60)
    }
    if (previous.break !== defaultBreak) {
      setBreakMins(defaultBreak)
      setCustomBreak(String(defaultBreak))
      if (mode === 'break') setLeft(defaultBreak * 60)
    }
    appliedDefaults.current = { focus: defaultFocus, break: defaultBreak }
  }, [configurationLocked, defaultFocus, defaultBreak, mode])

  useEffect(() => {
    if (userId == null) return
    if (startedAt === null) {
      writePersistedTimer(userId, null)
      return
    }
    writePersistedTimer(userId, {
      mode,
      focusMins,
      breakMins,
      label,
      left,
      running,
      startedAt,
      endAt: endAtRef.current,
      defaults: appliedDefaults.current,
    })
  }, [userId, mode, focusMins, breakMins, label, left, running, startedAt])

  const sendRecords = useCallback(async (records: FocusRecord[]) => {
    if (userId == null) return
    setSaving(true)
    let saved = 0
    let conflicts = 0
    try {
      for (const record of records) {
        const session = useAuth.getState()
        if (session.user?.id !== userId || session.token !== getToken()) return
        const { session: stored } = await focusApi.create(record).catch((error: unknown) => {
          if (error instanceof ApiError && error.code === 40905) return error.data as { session: FocusRecord }
          throw error
        })
        if (useAuth.getState().user?.id !== userId || session.token !== getToken()) return
        if (!sameRecord(stored, record)) {
          conflicts++
          if (Date.parse(stored.startedAt) !== Date.parse(record.startedAt)) throw new Error('专注记录开始时间不匹配')
          if (!window.confirm(`同一次专注有两份记录。\n服务器：${describeRecord(stored)}\n本地：${describeRecord(record)}\n确定采用服务器记录并移除本地待同步项？取消将保留本地记录。`)) continue
        } else {
          saved++
        }
        setPending((current) => current.filter((item) => !sameRecord(item, record)))
        try {
          const key = pendingKey(userId) + record.startedAt
          const raw = localStorage.getItem(key)
          if (raw && sameRecord(JSON.parse(raw), record)) localStorage.removeItem(key)
        } catch {
          // Replaying the same timer is idempotent.
        }
      }
      if (!conflicts) toast(records.length > 1 ? '专注记录已同步' : records[0].status === 'completed' ? '专注完成，已记入历史记录' : '已提前保存本次专注记录', 'ok')
    } catch (error) {
      toast(`${error instanceof Error ? error.message : '专注记录保存失败'}，可在专注页重试`, 'error')
    } finally {
      if (saved > 0 || conflicts > 0) {
        setRecordVersion((version) => version + 1)
        void queryClient.invalidateQueries({ queryKey: ['focus', userId] })
      }
      setSaving(false)
    }
  }, [queryClient, userId])

  const saveFocusRecord = useCallback(async (actualSeconds: number, status: FocusStatus, finishedAt: number) => {
    if (userId == null || !startedAt) return
    const record: FocusRecord = {
      label: label.trim(), plannedMinutes: focusMins, actualSeconds, status, startedAt,
      finishedAt: new Date(finishedAt).toISOString(),
    }
    // Persist before clearing the timer, including while a save is still in flight.
    try {
      localStorage.setItem(pendingKey(userId) + startedAt, JSON.stringify(record))
    } catch {
      toast('无法写入本地存储，请在离开前确认记录已保存', 'error')
    }
    setPending((current) => [...current, record])
    setStartedAt(null)
    await sendRecords([record])
  }, [focusMins, label, sendRecords, startedAt, userId])

  useEffect(() => {
    const baseTitle = document.title
    baseTitleRef.current = baseTitle
    return () => { document.title = baseTitle }
  }, [])

  const pageTitle = studyPageTitles[pathname.replace(/\/$/, '')]
  useEffect(() => {
    document.title = running
      ? `${mmss(left)} · ${mode === 'focus' ? '专注中' : '休息中'} - 二进制书房`
      : pageTitle ? `${pageTitle} - ${baseTitleRef.current}` : baseTitleRef.current
  }, [left, mode, running, pageTitle])

  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => {
      const endAt = endAtRef.current
      if (endAt === null) return
      const remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000))
      setLeft(remaining)
      if (remaining > 0) return

      endAtRef.current = null
      setRunning(false)
      if (mode === 'focus') {
        void saveFocusRecord(totalSeconds, 'completed', endAt)
      } else {
        setStartedAt(null)
        toast('休息结束，准备开始下一轮专注吧', 'ok')
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [mode, running, saveFocusRecord, totalSeconds])

  useEffect(() => {
    if (running || left !== 0) return
    const timer = window.setTimeout(() => setLeft(totalSeconds), 1200)
    return () => window.clearTimeout(timer)
  }, [left, running, totalSeconds])

  function clearTimer(seconds: number) {
    endAtRef.current = null
    setStartedAt(null)
    setRunning(false)
    setLeft(seconds)
  }

  function switchMode(next: TimerMode) {
    if (configurationLocked) {
      if (timerActive && next !== mode) toast('请先结束本轮计时，再切换模式')
      return
    }
    setMode(next)
    clearTimer((next === 'focus' ? focusMins : breakMins) * 60)
  }

  function pickPreset(next: number) {
    if (configurationLocked) {
      if (timerActive) toast('请先结束本轮计时，再修改时长')
      return
    }
    setMode('focus')
    setFocusMins(next)
    setCustomFocus('')
    clearTimer(next * 60)
  }

  function applyCustom(raw: string) {
    if (configurationLocked) return
    const isFocus = mode === 'focus'
    const maxMinutes = isFocus ? MAX_FOCUS_MINUTES : MAX_BREAK_MINUTES
    const parsed = Number(raw)
    const setCustom = isFocus ? setCustomFocus : setCustomBreak
    setCustom(parsed > maxMinutes ? String(maxMinutes) : raw)
    if (!Number.isFinite(parsed) || parsed < 1) return
    const clamped = Math.min(maxMinutes, Math.floor(parsed))
    const setMinutes = isFocus ? setFocusMins : setBreakMins
    setMinutes(clamped)
    clearTimer(clamped * 60)
  }

  function toggle() {
    const endAt = endAtRef.current
    if (endAt !== null) {
      const remaining = Math.ceil((endAt - Date.now()) / 1000)
      if (remaining <= 0) return
      setLeft(remaining)
      endAtRef.current = null
      setRunning(false)
      toast('已暂停')
      return
    }
    const nextLeft = left <= 0 ? totalSeconds : left
    if (startedAt === null) setStartedAt(new Date().toISOString())
    endAtRef.current = Date.now() + nextLeft * 1000
    setLeft(nextLeft)
    setRunning(true)
    toast(`开始${mode === 'focus' ? '专注' : '休息'} ${minutes} 分钟`)
  }

  async function endTimer() {
    if (!timerActive || saving) return
    const endAt = endAtRef.current
    const currentLeft = endAt === null ? left : Math.ceil((endAt - Date.now()) / 1000)
    if (currentLeft <= 0) return

    const elapsed = totalSeconds - currentLeft
    clearTimer(totalSeconds)
    if (mode === 'focus' && elapsed >= 60) {
      await saveFocusRecord(elapsed, 'stopped', Date.now())
    } else {
      toast(mode === 'focus' ? '专注已结束，满 1 分钟才会记入历史' : '休息已结束')
    }
  }

  function startSession(opts?: { mode?: TimerMode; minutes?: number; label?: string }) {
    if (timerActive || saving) {
      toast('请先结束当前计时，再开始新的专注或休息')
      return false
    }
    const nextMode = opts?.mode ?? 'focus'
    const maxMins = nextMode === 'focus' ? MAX_FOCUS_MINUTES : MAX_BREAK_MINUTES
    const defaultMins = nextMode === 'focus' ? focusMins : breakMins
    const nextMins = opts?.minutes != null && Number.isFinite(opts.minutes)
      ? Math.max(1, Math.min(maxMins, Math.floor(opts.minutes)))
      : defaultMins
    const nextSeconds = nextMins * 60
    setMode(nextMode)
    if (nextMode === 'focus') {
      setFocusMins(nextMins)
      setCustomFocus('')
    } else {
      setBreakMins(nextMins)
      setCustomBreak(String(nextMins))
    }
    if (opts?.label !== undefined) {
      setLabel(opts.label.trim().slice(0, 60))
    }
    setStartedAt(new Date().toISOString())
    endAtRef.current = Date.now() + nextSeconds * 1000
    setLeft(nextSeconds)
    setRunning(true)
    toast(`开始${nextMode === 'focus' ? '专注' : '休息'} ${nextMins} 分钟`)
    return true
  }

  function pauseTimer() {
    const endAt = endAtRef.current
    if (endAt === null) {
      toast('当前没有正在运行的计时器')
      return false
    }
    const remaining = Math.ceil((endAt - Date.now()) / 1000)
    if (remaining <= 0) return false
    setLeft(remaining)
    endAtRef.current = null
    setRunning(false)
    toast('已暂停')
    return true
  }

  function resumeTimer() {
    if (endAtRef.current !== null) {
      toast('计时器已经在运行中')
      return false
    }
    if (!timerActive) {
      toast('当前没有已暂停的计时器')
      return false
    }
    const nextLeft = left <= 0 ? totalSeconds : left
    endAtRef.current = Date.now() + nextLeft * 1000
    setLeft(nextLeft)
    setRunning(true)
    toast(`继续${mode === 'focus' ? '专注' : '休息'}`)
    return true
  }

  return {
    mode, minutes, custom: mode === 'focus' ? customFocus : customBreak, label, setLabel, left,
    totalSeconds, running, timerActive, configurationLocked, saving, recordVersion,
    pendingCount: pending.length,
    retryRecords: () => { if (!configurationLocked && pending.length) void sendRecords(pending) },
    switchMode, pickPreset, applyCustom, toggle, endTimer, startSession, pauseTimer, resumeTimer,
  }
}

const FocusTimerContext = createContext<ReturnType<typeof useFocusTimerState> | null>(null)

export function FocusTimerProvider({ children, userId }: { children: ReactNode; userId: number | undefined }) {
  const timer = useFocusTimerState(userId)
  return <FocusTimerContext.Provider value={timer}>{children}</FocusTimerContext.Provider>
}

export function useFocusTimer() {
  const timer = useContext(FocusTimerContext)
  if (!timer) throw new Error('FocusTimerProvider is required')
  return timer
}
