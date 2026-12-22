import { DropdownSelect } from '../../components/DropdownSelect'
import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { usePracticeStore } from '../../stores/practice'
import type { Question } from '../../data/types'
import styles from './QuestionPaper.module.css'

export function QuestionPaper({ onClose }: { onClose: () => void }) {
  const questions = usePracticeStore((state) => state.questions)
  const subjects = ['全部', ...new Set(questions.map((question) => question.subject))]
  const [subject, setSubject] = useState('全部')
  const [count, setCount] = useState(5)
  const [paper, setPaper] = useState<Question[]>([])
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [submitted, setSubmitted] = useState(false)

  const available = questions.filter((question) => question.options.length > 0 &&
    (subject === '全部' || question.subject === subject))
  const size = Math.min(count, available.length)
  const correct = paper.filter((question) => answers[question.id] === question.answer).length

  function generate() {
    const shuffled = [...available]
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    setPaper(shuffled.slice(0, size))
  }

  return (
    <Modal open disablePointerDismissal={paper.length > 0 && !submitted} title={paper.length ? '组卷自测' : '组卷'} onClose={onClose} footer={
      <>
        <button type="button" className="bh-btn bh-btn-ghost" onClick={onClose}>{submitted ? '完成' : '关闭'}</button>
        {!paper.length && <button type="button" className="bh-btn bh-btn-grape" disabled={!size} onClick={generate}>生成试卷</button>}
        {paper.length > 0 && !submitted && <button type="button" className="bh-btn bh-btn-grape" onClick={() => setSubmitted(true)}>交卷</button>}
      </>
    }>
      {paper.length ? (
        <div className={styles.paper}>
          <p role="status">{submitted ? `答对 ${correct} / ${paper.length} 题` : `已答 ${Object.keys(answers).length} / ${paper.length} 题`}</p>
          {paper.map((question, index) => (
            <fieldset key={question.id} className={styles.question} disabled={submitted}>
              <legend>{index + 1}. {question.stem}</legend>
              {question.options.map((option) => (
                <label key={option.key}>
                  <input type="radio" name={question.id} checked={answers[question.id] === option.key} onChange={() => setAnswers((previous) => ({ ...previous, [question.id]: option.key }))} />
                  <span>{option.key}. {option.text}</span>
                </label>
              ))}
              {submitted && <p>正确答案：{question.answer}{answers[question.id] ? '' : '（未作答）'}</p>}
            </fieldset>
          ))}
        </div>
      ) : (
        <>
          <div className="bh-field">
            <label htmlFor="paper-subject">科目</label>
            <DropdownSelect id="paper-subject" label="科目" className="w-full" value={subject}
              items={subjects.map((item) => ({ value: item, label: `${item}` }))}
              onValueChange={(nextValue) => setSubject(nextValue)} />
          </div>
          <div className="bh-field">
            <label htmlFor="paper-size">题量</label>
            <DropdownSelect id="paper-size" label="题量" className="w-full" value={size} disabled={!available.length}
              items={available.length ? available.map((_, index) => ({ value: index + 1, label: `${index + 1} 道` })) : [{ value: 0, label: '暂无可组卷的题目' }]}
              onValueChange={(nextValue) => setCount(nextValue)} />
          </div>
          <p className="bh-hint">从官方题库随机抽题，交卷后查看成绩和正确答案。</p>
        </>
      )}
    </Modal>
  )
}
