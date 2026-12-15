import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { libraryMinePath, libraryOfficialPath, mindMapMinePath, mindMapOfficialPath, notesDeletedPath, notesDraftsPath, practiceMinePath, practiceOfficialPath } from '../../lib/studyRoutes'
import { focusApi, type FocusStatus } from '../../api/focus'
import { mmss } from '../../lib/time'
import { toast } from '../../lib/toast'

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

const DEFAULT_FOCUS_MINUTES = 25
const DEFAULT_BREAK_MINUTES = 5
export const MAX_FOCUS_MINUTES = 180
export const MAX_BREAK_MINUTES = 30

function useFocusTimerState(userId: number | undefined) {
  const { pathname } = useLocation()
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<TimerMode>('focus')
  const [focusMins, setFocusMins] = useState(DEFAULT_FOCUS_MINUTES)
  const [breakMins, setBreakMins] = useState(DEFAULT_BREAK_MINUTES)
  const [customFocus, setCustomFocus] = useState('')
  const [customBreak, setCustomBreak] = useState(String(DEFAULT_BREAK_MINUTES))
  const [label, setLabel] = useState('')
  const [left, setLeft] = useState(DEFAULT_FOCUS_MINUTES * 60)
  const [running, setRunning] = useState(false)
  const [saving, setSaving] = useState(false)
  const [recordVersion, setRecordVersion] = useState(0)
  const [startedAt, setStartedAt] = useState<string | null>(null)
  const timerActive = startedAt !== null
  const configurationLocked = timerActive || saving
  const minutes = mode === 'focus' ? focusMins : breakMins
  const totalSeconds = minutes * 60
  const endAtRef = useRef<number | null>(null)
  const baseTitleRef = useRef('')

  const saveFocusRecord = useCallback(async (actualSeconds: number, status: FocusStatus) => {
    setStartedAt(null)
    setSaving(true)
    try {
      await focusApi.create({ label: label.trim(), plannedMinutes: focusMins, actualSeconds, status, startedAt: startedAt ?? undefined })
      setRecordVersion((version) => version + 1)
      await queryClient.invalidateQueries({ queryKey: ['focus', userId] })
      toast(status === 'completed' ? '专注完成，已记入历史记录' : '已提前保存本次专注记录', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存专注记录失败', 'error')
    } finally {
      setSaving(false)
    }
  }, [focusMins, label, queryClient, startedAt, userId])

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
        void saveFocusRecord(totalSeconds, 'completed')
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
      await saveFocusRecord(elapsed, 'stopped')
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
