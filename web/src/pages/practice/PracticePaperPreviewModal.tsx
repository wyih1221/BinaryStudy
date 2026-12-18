import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import type { Question } from '../../data/types'
import type { PracticePaperSection } from '../../api/practicePapers'
import styles from './PracticePaperEditPage.module.css'

interface Props {
  open: boolean
  title: string
  description?: string
  totalPoints: number
  passPoints: number
  timeLimitMinutes: number | null
  sections: PracticePaperSection[]
  questionsById: Map<string, Question>
  pointsMap: Record<string, number>
  defaultPoints: number
  onClose: () => void
}

export function PracticePaperPreviewModal({
  open,
  title,
  description,
  totalPoints,
  passPoints,
  timeLimitMinutes,
  sections,
  questionsById,
  pointsMap,
  defaultPoints,
  onClose,
}: Props) {
  const [showAnswers, setShowAnswers] = useState(false)
  let seq = 0

  return (
    <Modal
      open={open}
      title="试卷预览"
      onClose={onClose}
      footer={
        <>
          <label className={styles.previewToggle}>
            <input
              type="checkbox"
              checked={showAnswers}
              onChange={(event) => setShowAnswers(event.target.checked)}
            />
            显示答案与解析
          </label>
          <button type="button" className="bh-btn bh-btn-ghost" onClick={onClose}>关闭</button>
          <button type="button" className="bh-btn bh-btn-grape" onClick={() => window.print()}>
            打印 / 导出 PDF
          </button>
        </>
      }
    >
      <div className={styles.previewDoc}>
        <header className={styles.previewHeader}>
          <h3>{title || '未命名试卷'}</h3>
          <p className={styles.previewMeta}>
            总分 {totalPoints} 分
            {passPoints > 0 && ` · 及格线 ${passPoints} 分`}
            {timeLimitMinutes !== null && ` · 限时 ${timeLimitMinutes} 分钟`}
          </p>
          {description && <p className={styles.previewDesc}>{description}</p>}
        </header>

        {sections.map((section) => {
          const items = section.questionIds
            .map((id) => questionsById.get(id))
            .filter((q): q is Question => Boolean(q))
          if (items.length === 0) return null
          return (
            <section key={section.id} className={styles.previewSection}>
              {sections.length > 1 && <h4 className={styles.previewSectionTitle}>{section.title}（{items.length} 题）</h4>}
              {items.map((q) => {
                seq += 1
                const pts = pointsMap[q.id] ?? defaultPoints
                return (
                  <article key={q.id} className={styles.previewQuestion}>
                    <div className={styles.previewQHead}>
                      <b>第 {seq} 题</b>
                      <span>{pts} 分 · {q.subject}</span>
                    </div>
                    <QuestionMarkdown text={q.stem} figures={q.figures} />
                    <ul className={styles.previewOpts}>
                      {q.options.map((opt) => (
                        <li key={opt.key} className={showAnswers && opt.key === q.answer ? styles.previewOptRight : undefined}>
                          <span className={styles.previewOptKey}>{opt.key}.</span>
                          <QuestionMarkdown text={opt.text} figures={opt.figures} />
                        </li>
                      ))}
                    </ul>
                    {showAnswers && (
                      <div className={styles.previewAnswer}>
                        <b>参考答案：{q.answer}</b>
                        {q.ai && <QuestionMarkdown text={q.ai} />}
                      </div>
                    )}
                  </article>
                )
              })}
            </section>
          )
        })}
      </div>
    </Modal>
  )
}
