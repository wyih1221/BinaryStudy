import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router-dom'
import { Modal } from '../components/Modal'
import { useAuth } from '../stores/auth'

type PendingAnswer = {
  key: string
  parts: string[]
  save: (parts: string[]) => Promise<void>
}

const memoryDrafts = new Map<string, string[]>()

function readDraft(key: string) {
  if (memoryDrafts.has(key)) return memoryDrafts.get(key)
  try {
    const raw = sessionStorage.getItem(key)
    if (raw === null) return
    const value: unknown = JSON.parse(raw)
    if (Array.isArray(value) && value.every((part) => typeof part === 'string')) return value as string[]
  } catch {
    // Storage may be disabled. The navigation guard still protects the in-memory draft.
  }
}

function storeDraft(key: string, parts?: string[]) {
  try {
    if (parts) sessionStorage.setItem(key, JSON.stringify(parts))
    else sessionStorage.removeItem(key)
    memoryDrafts.delete(key)
  } catch {
    if (parts) memoryDrafts.set(key, parts)
    else memoryDrafts.delete(key)
  }
}

export function UnsubmittedAnswer({ scope, number, saved }: { scope: string; number: number; saved?: string[] }) {
  const userId = useAuth((state) => state.user?.id)
  const draft = userId && readDraft(`bs.answer.${userId}.${scope}`)
  if (!draft || draft.every((value, index) => value.trim() === (saved?.[index]?.trim() ?? ''))) return null
  return <div className="bh-field">
    <p role="alert">第 {number} 题最后一次修改未能确认保存，成绩按已提交的答案计算。可复制下方草稿。</p>
    <textarea className="bh-input" aria-label="未提交的答案" rows={3} readOnly value={draft.join('\n')} />
  </div>
}

export function useAnswerDraft(scope: string | undefined, save: PendingAnswer['save']) {
  const userId = useAuth((state) => state.user?.id)
  const key = userId && scope ? `bs.answer.${userId}.${scope}` : undefined
  const [parts, setParts] = useState<string[]>()
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<PendingAnswer>()
  const running = useRef<Promise<void>>()
  const timer = useRef<number>()
  const saveRef = useRef(save)
  useLayoutEffect(() => { saveRef.current = save }, [save])

  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    if (running.current) return running.current
    if (!pending.current) return Promise.resolve()
    setError('')
    const drain = async () => {
      while (pending.current) {
        const item = pending.current
        await item.save(item.parts)
        if (pending.current !== item) continue
        storeDraft(item.key)
        pending.current = undefined
        setDirty(false)
      }
    }
    running.current = drain().catch((failure: unknown) => {
      setError(failure instanceof Error ? failure.message : '保存失败，请重试')
      throw failure
    }).finally(() => { running.current = undefined })
    return running.current
  }, [])

  // The error is already visible in the form. An expired attempt still needs a settlement request.
  const trySave = useCallback(() => flush().catch(() => undefined), [flush])
  const markSubmitted = useCallback(() => {
    window.clearTimeout(timer.current)
    pending.current = undefined
    setDirty(false)
  }, [])

  const change = useCallback((next: string[], immediate = false) => {
    if (!key) return
    pending.current = { key, parts: next, save: saveRef.current }
    setParts(next)
    setDirty(true)
    setError('')
    storeDraft(key, next)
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
    const restored = key && readDraft(key)
    if (restored) change(restored)
    return () => {
      window.clearTimeout(timer.current)
      timer.current = undefined
      pending.current = undefined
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
  return { parts, dirty, error, change, flush, trySave, markSubmitted, leaveDialog }
}
