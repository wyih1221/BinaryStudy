import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { practicePapersApi } from '../../api/practicePapers'
import type { PracticePaper } from '../../api/practicePapers'
import { Modal } from '../../components/Modal'

interface Props {
  paper: PracticePaper
  availableCount: number
  onClose: () => void
  onSaved: (paper: PracticePaper) => void
}

export function PracticePaperEditor({ paper, availableCount, onClose, onSaved }: Props) {
  const [countInput, setCountInput] = useState(String(paper.count))
  const [timed, setTimed] = useState(paper.timeLimitMinutes !== null)
  const [minutesInput, setMinutesInput] = useState(paper.timeLimitMinutes === null ? '' : String(paper.timeLimitMinutes))
  const maxCount = Math.max(paper.count, availableCount)
  const count = Number(countInput)
  const minutes = Number(minutesInput)
  const invalidCount = !Number.isInteger(count) || count < 1 || count > maxCount
  const invalidMinutes = timed && (!Number.isInteger(minutes) || minutes < 1 || minutes > 300)
  const save = useMutation({
    mutationFn: () => practicePapersApi.update(paper.key, { count, timeLimitMinutes: timed ? minutes : null }),
    onSuccess: onSaved,
  })

  return (
    <Modal open title="编辑试卷" onClose={() => { if (!save.isPending) onClose() }} footer={
      <>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={save.isPending} onClick={onClose}>取消</button>
        <button type="submit" form="practice-paper-edit-form" className="bh-btn bh-btn-grape"
          disabled={save.isPending || invalidCount || invalidMinutes}>{save.isPending ? '正在保存…' : '保存试卷'}</button>
      </>
    }>
      <form id="practice-paper-edit-form" onSubmit={(event) => {
        event.preventDefault()
        if (!save.isPending && !invalidCount && !invalidMinutes) save.mutate()
      }}>
        <div className="bh-field">
          <label htmlFor="practice-edit-count">题目数量</label>
          <input className="bh-input" id="practice-edit-count" type="number" min={1} max={maxCount} required
            aria-describedby="practice-edit-count-hint" value={countInput} disabled={save.isPending}
            onChange={(event) => setCountInput(event.target.value)} />
          <p className="bh-hint" id="practice-edit-count-hint">请输入 1 至 {maxCount} 的整数。增加的题目从官方题库补入。</p>
        </div>
        <label className="mb-3 flex items-center gap-2">
          <input type="checkbox" role="switch" checked={timed} disabled={save.isPending}
            onChange={(event) => setTimed(event.target.checked)} />
          限时练习
        </label>
        {timed && <div className="bh-field">
          <label htmlFor="practice-edit-minutes">限时分钟数</label>
          <input className="bh-input" id="practice-edit-minutes" type="number" min={1} max={300} required
            aria-describedby="practice-edit-minutes-hint" value={minutesInput} disabled={save.isPending}
            onChange={(event) => setMinutesInput(event.target.value)} />
          <p className="bh-hint" id="practice-edit-minutes-hint">请输入 1 至 300 的整数，到时自动交卷。</p>
        </div>}
        {save.isError && <p className="bh-hint" role="alert">{save.error.message}</p>}
      </form>
    </Modal>
  )
}
