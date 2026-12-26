import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router-dom'
import { Modal } from '../components/Modal'
import { useAuth } from '../stores/auth'
import { ApiError } from '../api/http'

type Draft = { parts: string[]; base: string[] | null }
type PendingAnswer = Draft & {
  key: string
  save: (parts: string[], base: string[]) => Promise<string[]>
}

const memoryDrafts = new Map<string, Draft>()

function isParts(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((part) => typeof part === 'string')
}

function readDraft(key: string) {
  if (memoryDrafts.has(key)) return memoryDrafts.get(key)
  try {
    const raw = sessionStorage.getItem(key)
    if (raw === null) return
    const value: unknown = JSON.parse(raw)
    if (isParts(value)) return { parts: value, base: null }
    if (value && typeof value === 'object' && 'parts' in value && isParts(value.parts) &&
      'base' in value && (value.base === null || isParts(value.base))) return { parts: value.parts, base: value.base }
  } catch {
    // Storage may be disabled. The navigation guard still protects the in-memory draft.
  }
}

function storeDraft(key: string, draft?: Draft) {
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify({ parts: draft.parts, base: draft.base }))
    else sessionStorage.removeItem(key)
    memoryDrafts.delete(key)
  } catch {
    if (draft) memoryDrafts.set(key, draft)
    else memoryDrafts.delete(key)
  }
}

export function UnsubmittedAnswer({ scope, number, saved }: { scope: string; number: number; saved?: string[] }) {
  const userId = useAuth((state) => state.user?.id)
  const draft = userId && readDraft(`bs.answer.${userId}.${scope}`)?.parts
  if (!draft || draft.every((value, index) => value.trim() === (saved?.[index]?.trim() ?? ''))) return null
  return <div className="bh-field">
    <p role="alert">第 {number} 题最后一次修改未能确认保存，成绩按已提交的答案计算。可复制下方草稿。</p>
    <textarea className="bh-input" aria-label="未提交的答案" rows={3} readOnly value={draft.join('\n')} />
  </div>
}

export function useAnswerDraft(scope: string | undefined, saved: string[], deadline: number | null | undefined, save: PendingAnswer['save']) {
  const userId = useAuth((state) => state.user?.id)
  const key = userId && scope ? `bs.answer.${userId}.${scope}` : undefined
  const [parts, setParts] = useState<string[]>()
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<string[]>()
  const base = useRef(saved)
  const expires = useRef(deadline)
  const pending = useRef<PendingAnswer>()
  const running = useRef<Promise<void>>()
  const timer = useRef<number>()
  const saveRef = useRef(save)
  useLayoutEffect(() => {
    saveRef.current = save
    expires.current = deadline
    if (!pending.current && !parts) base.current = saved
  }, [save, deadline, saved, parts])

  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    if (running.current) return running.current
    if (!pending.current) return Promise.resolve()
    if (pending.current.base !== null) setError('')
    const drain = async () => {
      while (pending.current) {
        const item = pending.current
        if (expires.current != null && Date.now() >= expires.current) throw new Error('本次作答已到时')
        if (item.base === null) throw new Error('请先选择保留哪份答案')
        let confirmed: string[]
        try {
          confirmed = await item.save(item.parts, item.base)
        } catch (failure) {
          if (pending.current?.key !== item.key) return
          if (failure instanceof ApiError && failure.code === 40912 && isParts(failure.data)) {
            pending.current.base = null
            storeDraft(item.key, pending.current)
            setConflict(failure.data)
          } else if (pending.current !== item) {
            // Only a newer edit earns another attempt. Never spin on the failed value.
            continue
          }
          throw failure
        }
        if (pending.current?.key !== item.key) return
        base.current = confirmed
        if (pending.current !== item) {
          pending.current.base = confirmed
          storeDraft(item.key, pending.current)
          continue
        }
        storeDraft(item.key)
        pending.current = undefined
        setDirty(false)
      }
    }
    const task = drain().catch((failure: unknown) => {
      setError(failure instanceof Error ? failure.message : '保存失败，请重试')
      throw failure
    }).finally(() => { if (running.current === task) running.current = undefined })
    running.current = task
    return task
  }, [])

  // The error is already visible in the form. An expired attempt still needs a settlement request.
  const trySave = useCallback(() => flush().catch(() => undefined), [flush])
  const markSubmitted = useCallback(() => {
    window.clearTimeout(timer.current)
    pending.current = undefined
    setConflict(undefined)
    setDirty(false)
  }, [])

  const change = useCallback((next: string[], immediate = false, origin = pending.current ? pending.current.base : base.current) => {
    if (!key) return
    pending.current = { key, parts: next, base: origin, save: saveRef.current }
    setParts(next)
    setDirty(true)
    storeDraft(key, pending.current)
    if (origin === null) return
    setError('')
    // Bound the wait even during uninterrupted typing. Edits during a write are coalesced by drain.
    if (immediate) void trySave()
    else if (timer.current === undefined && !running.current) {
      timer.current = window.setTimeout(trySave, 600)
    }
  }, [key, trySave])

  useLayoutEffect(() => {
    setParts(undefined)
    setDirty(false)
    setError('')
    setConflict(undefined)
    base.current = saved
    const restored = key && readDraft(key)
    if (restored) {
      if (JSON.stringify(restored.parts) === JSON.stringify(saved)) storeDraft(key)
      else if (JSON.stringify(restored.base) !== JSON.stringify(saved)) {
        change(restored.parts, false, null)
        setConflict(saved)
        setError('草稿与服务器答案不一致，请选择保留哪份答案')
      } else change(restored.parts)
    }
    return () => {
      window.clearTimeout(timer.current)
      timer.current = undefined
      pending.current = undefined
      running.current = undefined
    }
  }, [key, change])

  useBeforeUnload((event) => {
    if (!pending.current) return
    event.preventDefault()
    event.returnValue = true
  })
  const blocker = useBlocker(() => Boolean(pending.current))
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (!dirty) blocker.proceed()
    else if (!error) void trySave()
  }, [blocker, dirty, error, trySave])

  const leaveDialog = blocker.state === 'blocked' && error && (
    <Modal open title="答案尚未保存" onClose={blocker.reset} footer={<>
      <button type="button" className="bh-btn bh-btn-ghost" onClick={blocker.proceed}>仍要离开</button>
      <button type="button" className="bh-btn bh-btn-grape" onClick={blocker.reset}>继续作答</button>
    </>}>
      <p role="alert">{error}。现在离开可能丢失最新输入。</p>
    </Modal>
  )
  function resolveConflict(local: boolean) {
    if (!conflict || !parts) return
    setConflict(undefined)
    change(local ? parts : conflict.length ? conflict : parts.map(() => ''), true, conflict)
  }
  const conflictPanel = conflict && <div className="bh-field">
    <label>服务器答案<textarea className="bh-input" rows={3} readOnly value={conflict.join('\n')} placeholder="未作答" /></label>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end' }}>
      <button type="button" className="bh-btn bh-btn-ghost" onClick={() => resolveConflict(false)}>使用服务器答案</button>
      <button type="button" className="bh-btn bh-btn-grape" onClick={() => resolveConflict(true)}>保留本地答案</button>
    </div>
  </div>
  return { parts, dirty, error, change, flush, trySave, markSubmitted, leaveDialog, conflictPanel }
}
