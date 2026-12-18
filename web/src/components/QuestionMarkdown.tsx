import { Marked } from 'marked'
import markedKatex from 'marked-katex-extension'
import 'katex/dist/katex.min.css'
import { ExamFigures } from './ExamFigures'
import styles from './QuestionMarkdown.module.css'

const apiBase = (import.meta.env.VITE_API_BASE as string | undefined) ?? ''

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const marked = new Marked({ gfm: true, breaks: true })
marked.use(markedKatex({ throwOnError: false, nonStandard: true }))
marked.use({
  renderer: {
    html(token) {
      return escapeHtml(token.raw)
    },
    image(token) {
      const text = escapeHtml(token.text)
      if (!/^\/api\/exam-assets\/exam-\d{4}-\d{2}\/[a-z\d.-]+\.(?:svg|png|jpg)$/i.test(token.href)) return text
      return `<img src="${escapeHtml(apiBase + token.href)}" alt="${text}" loading="lazy">`
    },
    link(token) {
      const text = this.parser.parseInline(token.tokens)
      if (!/^(?:https?:\/\/|#)/i.test(token.href)) return text
      return `<a href="${escapeHtml(token.href)}">${text}</a>`
    },
  },
})

interface Props {
  text: string
  figures?: string[]
  className?: string
  compact?: boolean
}

export function QuestionMarkdown({ text, figures, className, compact }: Props) {
  const html = marked.parse(text, { async: false })
  return (
    <div className={[styles.content, compact && styles.compact, className].filter(Boolean).join(' ')}>
      <div dangerouslySetInnerHTML={{ __html: html }} />
      <ExamFigures figures={figures} />
    </div>
  )
}
