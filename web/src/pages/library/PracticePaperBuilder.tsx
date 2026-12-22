import { DropdownSelect } from '../../components/DropdownSelect'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { practiceAttemptUrl, practicePapersApi, practicePapersKey } from '../../api/practicePapers'
import type { PracticePaper, PracticePaperDetail } from '../../api/practicePapers'
import { practiceMinePath } from '../../lib/studyRoutes'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'

export const practicePaperModes = {
  manual: '手动选题组卷',
  filtered: '按筛选结果组卷',
  random: '随机组卷',
}
export type PracticePaperMode = keyof typeof practicePaperModes

interface Props {
  mode: PracticePaperMode
  selectedIds: string[]
  filteredIds: string[]
  catalogIds: string[]
  editingPaper?: PracticePaperDetail
  onClose: () => void
  onSaved: () => void
}

export function PracticePaperBuilder({ mode, selectedIds, filteredIds, catalogIds, editingPaper, onClose, onSaved }: Props) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const [title, setTitle] = useState(editingPaper ? editingPaper.title : practicePaperModes[mode])
  const [timed, setTimed] = useState(editingPaper ? editingPaper.timeLimitMinutes !== null : false)
  const [minutesInput, setMinutesInput] = useState(editingPaper?.timeLimitMinutes != null ? String(editingPaper.timeLimitMinutes) : '')
  const [scope, setScope] = useState('filtered')
  const [count, setCount] = useState(Math.max(1, Math.min(12, filteredIds.length)))
  const [saved, setSaved] = useState<PracticePaper | null>(null)
  const [pending, setPending] = useState(false)
  const ids = mode === 'manual' ? selectedIds : scope === 'all' ? catalogIds : filteredIds
  const random = mode === 'random'
  const minutes = Number(minutesInput)
  const invalidCount = random && (!Number.isInteger(count) || count < 1 || count > ids.length)
  const invalidMinutes = Boolean(editingPaper) && timed && (!Number.isInteger(minutes) || minutes < 1 || minutes > 300)

  async function submit() {
    if (pending || invalidCount || invalidMinutes || !ids.length || !title.trim()) return
    setPending(true)
    try {
      if (editingPaper) {
        await practicePapersApi.update(editingPaper.key, {
          title: title.trim(),
          questionIds: ids,
          timeLimitMinutes: timed ? minutes : null,
        })
        onSaved()
        void client.invalidateQueries({ queryKey: practicePapersKey })
        void client.invalidateQueries({ queryKey: ['practice-paper-detail'] })
        toast('试卷已更新', 'ok')
        navigate(practiceMinePath)
        return
      }
      const paper = await practicePapersApi.create({ title: title.trim(), questionIds: ids, randomCount: random ? count : undefined })
      setSaved(paper)
      onSaved()
      void client.invalidateQueries({ queryKey: practicePapersKey })
    } catch (error) {
      toast(error instanceof Error ? error.message : '试卷保存失败', 'error')
    } finally {
      setPending(false)
    }
  }

  async function start() {
    if (!saved || pending) return
    setPending(true)
    try {
      const { id } = await practicePapersApi.start(saved.key)
      void client.invalidateQueries({ queryKey: practicePapersKey })
      navigate(practiceAttemptUrl(id))
    } catch (error) {
      toast(error instanceof Error ? error.message : '练习开启失败', 'error')
    } finally {
      setPending(false)
    }
  }

  return (
    <Modal open title={saved ? '试卷已保存' : editingPaper ? '编辑试卷' : practicePaperModes[mode]} onClose={() => !pending && onClose()} footer={
      saved ? <>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={pending}
          onClick={() => navigate(practiceMinePath)}>我的试卷</button>
        <button type="button" className="bh-btn bh-btn-grape" disabled={pending}
          onClick={() => void start()}>{pending ? '正在开启…' : '开始练习'}</button>
      </> : <>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={pending} onClick={onClose}>取消</button>
        <button type="submit" form="practice-paper-form" className="bh-btn bh-btn-grape"
          disabled={pending || invalidCount || invalidMinutes || !ids.length || !title.trim()}>{pending ? '正在保存…' : '保存试卷'}</button>
      </>
    }>
      {saved ? <p>{saved.title} · {saved.count} 题</p> : (
        <form id="practice-paper-form" onSubmit={(event) => { event.preventDefault(); void submit() }}>
          <div className="bh-field">
            <label htmlFor="practice-paper-title">试卷名称</label>
            <input className="bh-input" id="practice-paper-title" value={title} maxLength={100} required
              onChange={(event) => setTitle(event.target.value)} />
          </div>
          {editingPaper && (
            <>
              <label className="mb-3 flex items-center gap-2">
                <input type="checkbox" role="switch" checked={timed} disabled={pending}
                  onChange={(event) => setTimed(event.target.checked)} />
                限时练习
              </label>
              {timed && (
                <div className="bh-field">
                  <label htmlFor="practice-edit-minutes">限时分钟数</label>
                  <input className="bh-input" id="practice-edit-minutes" type="number" min={1} max={300} required
                    value={minutesInput} disabled={pending}
                    onChange={(event) => setMinutesInput(event.target.value)} />
                  <p className="bh-hint">请输入 1 至 300 的整数，到时自动交卷。</p>
                </div>
              )}
            </>
          )}
          {random && <>
            <div className="bh-field">
              <label htmlFor="practice-paper-scope">抽题范围</label>
              <DropdownSelect id="practice-paper-scope" label="抽题范围" className="w-full" value={scope}
                items={[{ value: "filtered", label: `当前筛选结果（${filteredIds.length} 题）` }, { value: "all", label: `全部官方题目（${catalogIds.length} 题）` }]}
                onValueChange={(nextValue) => setScope(nextValue)} />
            </div>
            <div className="bh-field">
              <label htmlFor="practice-paper-count">抽题数量</label>
              <input type="number" className="bh-input" id="practice-paper-count" min={1} max={ids.length} value={count || ''}
                required onChange={(event) => setCount(Number(event.target.value))} />
              {invalidCount && ids.length > 0 && <p className="bh-hint">请输入 1 至 {ids.length} 的整数。</p>}
            </div>
          </>}
          <p className="bh-hint" role="status">
            {random ? `范围内有 ${ids.length} 题` : mode === 'filtered' ? `包含全部分页，共 ${ids.length} 题` : `已选 ${ids.length} 题`}
          </p>
        </form>
      )}
    </Modal>
  )
}
