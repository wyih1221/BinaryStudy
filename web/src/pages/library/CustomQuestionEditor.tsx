import { useState } from 'react'
import type { FormEvent } from 'react'
import type { CustomQuestionInput, CustomQuestionType } from '../../api/customQuestions'
import { customQuestionTypes, customSubjects } from '../../api/customQuestions'
import { Modal } from '../../components/Modal'
import styles from './CustomQuestions.module.css'

export const blankCustomQuestion: CustomQuestionInput = {
  type: 'choice', subject: '数据结构', chapter: '', difficulty: 3, stem: '', topics: [],
  options: [{ key: 'A', text: '' }, { key: 'B', text: '' }],
  answer: 'A', analysis: '', referenceAnswer: '', scorePoints: [], source: '',
}

interface Props {
  initial: CustomQuestionInput
  title: string
  onClose: () => void
  onSave: (question: CustomQuestionInput) => Promise<void>
}

export function CustomQuestionEditor({ initial, title, onClose, onSave }: Props) {
  const [draft, setDraft] = useState(initial)
  const [topics, setTopics] = useState(initial.topics.join('、'))
  const [points, setPoints] = useState(initial.scorePoints?.join('\n') ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const options = draft.options ?? []
  const set = <K extends keyof CustomQuestionInput>(key: K, value: CustomQuestionInput[K]) =>
    setDraft((old) => ({ ...old, [key]: value }))

  function changeType(type: CustomQuestionType) {
    setDraft((old) => ({
      ...old, type,
      options: type === 'choice' ? blankCustomQuestion.options : [],
      answer: type === 'choice' ? 'A' : type === 'judge' ? 'true' : '',
    }))
  }

  function removeOption(index: number) {
    const selected = options.findIndex((item) => item.key === draft.answer)
    const renumbered = options.filter((_, i) => i !== index)
      .map((item, i) => ({ ...item, key: 'ABCDEF'[i] }))
    const answer = selected === index ? 'A' : 'ABCDEF'[selected > index ? selected - 1 : selected]
    setDraft((old) => ({ ...old, options: renumbered, answer }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const tags = [...new Map(topics.split(/[,，、；;\n]+/).map((value) => value.trim())
      .filter(Boolean).map((value) => [value.toLowerCase(), value])).values()]
    const scorePoints = points.split('\n').map((point) => point.trim()).filter(Boolean)
    if (!tags.length || !draft.stem.trim() || (draft.type === 'comprehensive' && !scorePoints.length)) {
      setError('请填写题干、知识点，以及综合题的评分点。')
      return
    }
    setBusy(true)
    setError('')
    try { await onSave({ ...draft, topics: tags, scorePoints }) }
    catch (error) {
      setError(error instanceof Error ? error.message : '保存失败，请重试')
      setBusy(false)
    }
  }

  return (
    <Modal open wide disablePointerDismissal title={title} onClose={() => { if (!busy) onClose() }}
      footer={<>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={onClose}>取消</button>
        <button type="submit" form="custom-question-form" className="bh-btn bh-btn-grape" disabled={busy}>
          {busy ? '保存中…' : '保存题目'}
        </button>
      </>}>
      <form id="custom-question-form" className={styles.editor} onSubmit={submit}>
        <div className={styles.pair}>
          <label className={styles.field}>题型
            <select className="bh-input" value={draft.type} onChange={(e) => changeType(e.target.value as CustomQuestionType)}>
              {Object.entries(customQuestionTypes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          <label className={styles.field}>科目
            <select className="bh-input" value={draft.subject} onChange={(e) => set('subject', e.target.value)}>
              {customSubjects.map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label className={styles.field}>章节
            <input className="bh-input" maxLength={100} value={draft.chapter} onChange={(e) => set('chapter', e.target.value)} />
          </label>
          <label className={styles.field}>难度
            <select className="bh-input" value={draft.difficulty} onChange={(e) => set('difficulty', Number(e.target.value))}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} 级</option>)}
            </select>
          </label>
        </div>
        <label className={styles.field}>题干
          <textarea className="bh-input" required maxLength={8000} rows={3} value={draft.stem}
            onChange={(e) => set('stem', e.target.value)} />
        </label>
        <label className={styles.field}>知识点
          <input className="bh-input" required placeholder="例如 栈、括号匹配" value={topics} onChange={(e) => setTopics(e.target.value)} />
        </label>
        {draft.type === 'choice' && (
          <fieldset className={styles.optionGroup}>
            <legend>选项与正确答案</legend>
            {options.map((option, index) => (
              <div className={styles.option} key={option.key}>
                <input type="radio" name="correct-option" aria-label={option.key + ' 为正确答案'}
                  checked={draft.answer === option.key} onChange={() => set('answer', option.key)} />
                <label htmlFor={'custom-option-' + option.key}>{option.key}</label>
                <input id={'custom-option-' + option.key} className="bh-input" required maxLength={1000}
                  placeholder={option.key + ' 项内容'} value={option.text}
                  onChange={(e) => set('options', options.map((item, i) => i === index ? { ...item, text: e.target.value } : item))} />
                {options.length > 2 && <button type="button" className={styles.removeOption}
                  aria-label={'移除选项 ' + option.key} onClick={() => removeOption(index)}>×</button>}
              </div>
            ))}
            {options.length < 6 && <button type="button" className="bh-btn bh-btn-ghost"
              onClick={() => set('options', [...options, { key: 'ABCDEF'[options.length], text: '' }])}>添加选项</button>}
          </fieldset>
        )}
        {draft.type === 'judge' && (
          <label className={styles.field}>正确答案
            <select className="bh-input" value={draft.answer} onChange={(e) => set('answer', e.target.value)}>
              <option value="true">正确</option><option value="false">错误</option>
            </select>
          </label>
        )}
        {draft.type === 'comprehensive' && <>
          <label className={styles.field}>参考答案
            <textarea className="bh-input" required rows={3} maxLength={8000} value={draft.referenceAnswer ?? ''}
              onChange={(e) => set('referenceAnswer', e.target.value)} />
          </label>
          <label className={styles.field}>评分点
            <textarea className="bh-input" required rows={3} placeholder="每行一个评分点" value={points}
              onChange={(e) => setPoints(e.target.value)} />
          </label>
        </>}
        <label className={styles.field}>解析
          <textarea className="bh-input" rows={2} maxLength={8000} value={draft.analysis}
            onChange={(e) => set('analysis', e.target.value)} />
        </label>
        <label className={styles.field}>来源
          <input className="bh-input" maxLength={500} value={draft.source ?? ''} onChange={(e) => set('source', e.target.value)} />
        </label>
        {error && <p className={styles.error} role="alert">{error}</p>}
      </form>
    </Modal>
  )
}
