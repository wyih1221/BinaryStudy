import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { USE_MOCK } from '../../api/http'
import { practicePapersApi } from '../../api/practicePapers'
import type { PracticeAttempt, PracticeWrittenAnswer as SavedAnswer, PracticeWrittenGrade } from '../../api/practicePapers'
import type { Question } from '../../data/types'
import { useAuth } from '../../stores/auth'
import { loadPracticeSnapshot } from '../../stores/practice'
import styles from './PracticeWrittenAnswer.module.css'

type GradeRequest = { grade: PracticeWrittenGrade } | { error: string } | { pending: true }

export function useWrittenGrades(attempt: PracticeAttempt | undefined, questions: Question[], currentId?: string) {
  const [requests, setRequests] = useState<Record<string, GradeRequest>>({})
  const [retryId, setRetryId] = useState<string>()
  const running = useRef<string | undefined>(undefined)
  const changed = useRef(false)
  const mounted = useRef(true)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const client = useQueryClient()
  const userId = useAuth((state) => state.user?.id)
  const id = attempt?.id
  const written = attempt?.written

  const refresh = useCallback(() => {
    if (USE_MOCK || !userId || userId !== useAuth.getState().user?.id) return
    changed.current = false
    setRefreshFailed(false)
    void client.invalidateQueries({ queryKey: ['question-history', userId] })
    void loadPracticeSnapshot().catch(() => setRefreshFailed(true))
  }, [client, userId])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (changed.current && !running.current) refresh()
    }
  }, [refresh])

  useEffect(() => {
    if (!id || !attempt?.submitted || !written || running.current) return
    const waiting = questions.filter((question) =>
      question.writtenGradeable && written[question.id] && !written[question.id].grade && !requests[question.id])
    const next = waiting.find((question) => question.id === (retryId ?? currentId)) ?? waiting[0]
    if (!next) {
      if (changed.current) refresh()
      return
    }
    const key = next.id
    running.current = key
    setRequests((current) => ({ ...current, [key]: { pending: true } }))
    void practicePapersApi.gradeWritten(id, key).then(
      (grade) => {
        running.current = undefined
        setRequests((current) => ({ ...current, [key]: { grade } }))
        changed.current = true
        if (!mounted.current) refresh()
      },
      (error: unknown) => {
        running.current = undefined
        if (!mounted.current && changed.current) refresh()
        setRequests((current) => ({
          ...current, [key]: { error: error instanceof Error ? error.message : '判题失败，请重试' },
        }))
      },
    )
  }, [attempt?.submitted, currentId, id, questions, requests, retryId, written, refresh])

  return {
    requests,
    refreshFailed,
    refresh,
    retry(questionId: string) {
      setRetryId(questionId)
      setRequests((current) => {
        const next = { ...current }
        delete next[questionId]
        return next
      })
    },
  }
}

export function PracticeWrittenAnswer({ question, parts, saved, request, submitted, busy, onChange, onRetry, preview, provideAnalysis }: {
  question: Question
  parts?: string[]
  saved?: SavedAnswer
  request?: GradeRequest
  submitted: boolean
  busy: boolean
  preview?: boolean
  provideAnalysis: boolean
  onChange: (parts: string[]) => void
  onRetry: () => void
}) {
  const count = question.writtenParts
  if (!count) return null
  const values = parts ?? saved?.parts ?? Array.from({ length: count }, () => '')
  const grade = request && 'grade' in request ? request.grade : saved?.grade
  const error = request && 'error' in request ? request.error : undefined
  const previousScore = grade?.parts.reduce((sum, part) => sum + (part.score ?? 0), 0)
  const previousMax = grade?.parts.reduce((sum, part) => sum + (part.maxScore ?? 0), 0)

  if (!submitted) return (
    <div className={styles.parts}>
      {values.map((value, index) => {
        const id = `${question.id}-part-${index + 1}`
        return (
          <div className="bh-field" key={id}>
            <label htmlFor={id}>{count === 1 ? '作答' : `第 ${index + 1} 小问`}</label>
            <textarea id={id} className={`bh-input ${styles.input}`} rows={4}
              maxLength={4000} value={value} disabled={busy}
              onChange={(event) => onChange(values.map((part, i) => i === index ? event.target.value : part))} />
          </div>
        )
      })}
    </div>
  )

  return (
    <section className={`bh-q-result ${styles.parts}`} aria-label={preview ? '本题作答' : 'AI 判题结果'}>
      <div className="bh-q-result-head">
        <strong>{preview ? '本题作答' : 'AI 判题结果'}</strong>
        {grade?.score !== undefined && grade.maxScore !== undefined
          ? <strong>最终得分 {grade.score} / {grade.maxScore} 分{grade.scale === 'percentage' && '（百分制）'}</strong>
          : previousMax ? <strong>建议得分 {previousScore} / {previousMax} 分</strong> : null}
      </div>
      {!saved ? <p className="bh-hint">本题未作答</p>
        : preview ? null
          : !question.writtenGradeable ? <p className="bh-hint">{provideAnalysis ? '本题依赖关联题干，请对照答案解析自评。' : '本题依赖关联题干，暂不支持 AI 判题。'}</p>
          : error ? <div className={styles.parts}>
            <p role="alert">{error}</p>
            <div className={styles.actions}>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={onRetry}>重新判题</button>
              <Link className="bh-btn bh-btn-ghost" to="/settings#ai-models">AI 模型设置</Link>
            </div>
          </div> : grade ? <p className="bh-hint">{grade.model}</p>
            : <p className="bh-hint" role="status">{request ? 'AI 正在判题…' : '等待 AI 判题…'}</p>}
      {saved && values.map((value, index) => {
        const result = grade?.parts[index]
        return (
          <div className={styles.part} key={index}>
            <strong>{count === 1 ? '作答' : `第 ${index + 1} 小问`}</strong>
            {result?.maxScore && <span> · {result.score} / {result.maxScore} 分</span>}
            <p className={styles.response}>{value || '未作答'}</p>
            {value && result && <p className={styles.response}>{result.feedback}</p>}
          </div>
        )
      })}
    </section>
  )
}
