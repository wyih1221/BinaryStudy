import { useEffect, useMemo, useRef, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { toast } from '../../lib/toast'
import { renderDiary } from '../diary/diaryMarkdown'
import diaryStyles from '../diary/DiaryPage.module.css'
import { fixResidualCjkBold, preprocessAssistantMarkdown } from './assistantMarkdown'
import type { NoteEdit, TitleRenameAction, TitleRenamePlan } from './assistantApi'
import styles from './AssistantPage.module.css'

const noteFields = { date: '日期', time: '时刻', title: '标题', body: '正文', tags: '标签', mood: '心情', paper: '纸色' }
const paperNames: Record<string, string> = { cream: '米白', blue: '浅蓝', rose: '浅粉', mint: '浅绿' }
const editStatusLabels: Record<NoteEdit['status'], string> = {
  pending: '待确认',
  applied: '已应用',
  cancelled: '已取消',
}

function noteValue(field: keyof typeof noteFields, value: string) {
  if (!value) return '（空）'
  return field === 'paper' ? paperNames[value] ?? value : value
}

let mermaidInitialized = false
let mermaidCounter = 0

function enhanceCodeBlocks(html: string): string {
  return html.replace(
    /<pre\b([^>]*\bdata-language="([^"]*)"[^>]*)>([\s\S]*?)<\/pre>/g,
    (_full, attrs: string, lang: string, inner: string) => {
      const label = lang || '纯文本'
      const isMermaid = label.toLowerCase() === 'mermaid'
      if (isMermaid) {
        return (
          `<div class="${styles.codeCard}" data-mermaid-block="true" data-view="diagram" data-wrap="false">` +
          `<div class="${styles.codeHeader}">` +
          `<span class="${styles.codeLang}">Mermaid 图表</span>` +
          `<div class="${styles.codeActions}">` +
          `<button type="button" class="${styles.codeActionBtn}" data-code-action="toggle-diagram">查看源码</button>` +
          `<button type="button" class="${styles.codeActionBtn}" data-code-action="copy">复制代码</button>` +
          `</div></div>` +
          `<div class="${styles.mermaidCanvas}">正在渲染图表…</div>` +
          `<pre${attrs}>${inner}</pre>` +
          `</div>`
        )
      }
      return (
        `<div class="${styles.codeCard}" data-wrap="false">` +
        `<div class="${styles.codeHeader}">` +
        `<span class="${styles.codeLang}">${label}</span>` +
        `<div class="${styles.codeActions}">` +
        `<button type="button" class="${styles.codeActionBtn}" data-code-action="wrap" aria-pressed="false">自动换行</button>` +
        `<button type="button" class="${styles.codeActionBtn}" data-code-action="copy">复制代码</button>` +
        `</div></div>` +
        `<pre${attrs}>${inner}</pre>` +
        `</div>`
      )
    },
  )
}

export function MarkdownReply({ content, streaming }: { content: string; streaming?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const html = useMemo(() => {
    const prepared = preprocessAssistantMarkdown(content, streaming)
    const rendered = fixResidualCjkBold(renderDiary(prepared))
    return enhanceCodeBlocks(rendered)
  }, [content, streaming])

  useEffect(() => {
    const root = rootRef.current
    if (!root || streaming) return
    const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-mermaid-block="true"]'))
    if (blocks.length === 0) return

    let cancelled = false
    void (async () => {
      try {
        const { default: mermaid } = await import('mermaid')
        if (cancelled) return
        if (!mermaidInitialized) {
          mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default' })
          mermaidInitialized = true
        }
        for (const block of blocks) {
          if (cancelled) return
          const canvas = block.querySelector<HTMLElement>(`.${styles.mermaidCanvas}`)
          const code = block.querySelector('pre code')?.textContent?.trim() ?? ''
          if (!canvas || !code) continue
          try {
            const id = `bh-mermaid-${++mermaidCounter}`
            const { svg } = await mermaid.render(id, code)
            if (cancelled) return
            canvas.innerHTML = svg
            block.dataset.view = 'diagram'
          } catch {
            if (cancelled) return
            block.dataset.view = 'source'
            const toggleBtn = block.querySelector<HTMLButtonElement>('button[data-code-action="toggle-diagram"]')
            if (toggleBtn) toggleBtn.textContent = '查看图表'
            canvas.textContent = '图表语法解析失败，已切换为源码视图。'
          }
        }
      } catch {
        for (const block of blocks) {
          block.dataset.view = 'source'
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [html, streaming])

  async function handleCodeAction(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null
    const button = target?.closest<HTMLButtonElement>('button[data-code-action]')
    if (!button) return
    const card = button.closest<HTMLElement>(`.${styles.codeCard}`)
    if (!card) return
    const action = button.dataset.codeAction
    if (action === 'toggle-diagram') {
      const nextView = card.dataset.view === 'source' ? 'diagram' : 'source'
      card.dataset.view = nextView
      button.textContent = nextView === 'source' ? '查看图表' : '查看源码'
      return
    }
    if (action === 'wrap') {
      const nextWrap = card.dataset.wrap !== 'true'
      card.dataset.wrap = nextWrap ? 'true' : 'false'
      button.setAttribute('aria-pressed', nextWrap ? 'true' : 'false')
      button.textContent = nextWrap ? '取消换行' : '自动换行'
      return
    }
    if (action === 'copy') {
      const codeEl = card.querySelector('pre code')
      const text = codeEl?.textContent?.replace(/\n$/, '') ?? ''
      try {
        await navigator.clipboard.writeText(text)
        button.textContent = '已复制'
        window.setTimeout(() => {
          button.textContent = '复制代码'
        }, 1800)
        toast('已复制代码', 'ok')
      } catch {
        toast('复制失败，请手动选中复制', 'error')
      }
    }
  }

  return (
    <div
      ref={rootRef}
      className={`${diaryStyles.md} ${styles.markdown}`}
      data-streaming={streaming ? 'true' : undefined}
      onClick={(e) => void handleCodeAction(e)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

export function NoteEditCard({
  noteEdit,
  disabled,
  onAction,
}: {
  noteEdit: NoteEdit
  disabled: boolean
  onAction: (action: 'confirm' | 'cancel') => void
}) {
  return (
    <div className={styles.editCard} aria-label="笔记修改预览">
      <div className={styles.editHeader}>
        <span className={styles.editTitle}>笔记修改预览</span>
        <span className={styles.statusBadge} data-status={noteEdit.status}>
          {editStatusLabels[noteEdit.status]}
        </span>
      </div>
      <ul className={styles.editChanges} aria-label="笔记修改内容">
        {noteEdit.changes.map((change) => {
          const { field } = change
          if (field === 'body') {
            return (
              <li key={field}>
                <details className={styles.editBodyDetails}>
                  <summary>查看正文修改对比</summary>
                  <div className={styles.editBodyCompare}>
                    <div className={styles.editBodyPane}>
                      <span className={styles.editBodyLabel}>修改前</span>
                      {noteValue(field, change.before)}
                    </div>
                    <div className={styles.editBodyPane}>
                      <span className={styles.editBodyLabel}>修改后</span>
                      {noteValue(field, change.after)}
                    </div>
                  </div>
                </details>
              </li>
            )
          }
          const before = field === 'tags' ? change.before.join('、') : change.before
          const after = field === 'tags' ? change.after.join('、') : change.after
          return (
            <li key={field}>
              <strong>{noteFields[field]}：</strong>
              {noteValue(field, before)} → {noteValue(field, after)}
            </li>
          )
        })}
      </ul>
      {noteEdit.status === 'pending' && (
        <div className={styles.editActions}>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={() => onAction('cancel')}>
            取消
          </button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={disabled} onClick={() => onAction('confirm')}>
            确认修改
          </button>
        </div>
      )}
    </div>
  )
}

export function TitleRenameCard({ plan, disabled, onAction }: {
  plan: TitleRenamePlan
  disabled: boolean
  onAction: (action: TitleRenameAction, revision: number) => void
}) {
  const dispatch = (action: TitleRenameAction) => onAction(action, plan.revision)
  const retry = plan.retry
  const canApplyRetry = retry?.some(item => !item.status)
  const canFinishRetry = canApplyRetry || retry?.some(item => item.status === 'skipped')
  const hasFailures = plan.items.some(item => item.status === 'failed')
  return (
    <section className={styles.editCard} aria-label="批量改名">
      <div className={styles.editHeader}>
        <span className={styles.editTitle}>{plan.status === 'pending' ? '批量改名预览' : '批量改名结果'}</span>
        <span className={styles.statusBadge} data-status={plan.status}>
          {plan.status === 'applied' ? '已核对' : editStatusLabels[plan.status]}
        </span>
      </div>
      <ul className={styles.editChanges} aria-label="标题改动明细">
        {plan.items.map(item => (
          <li key={`${item.kind}-${item.id}`}>
            <strong>{item.kind === 'note' ? '笔记' : '思维导图'}</strong> {item.before}
            {item.before !== item.after && <> → {item.after}</>}
            {item.status === 'succeeded' && (
              <> · <Link to={item.kind === 'note' ? `/notes/${item.id}` : `/mind-map/${item.id}`}>成功，打开核对</Link></>
            )}
            {item.status === 'failed' && <> · 失败，{item.reason}</>}
            {item.status === 'skipped' && <> · {item.reason}</>}
          </li>
        ))}
      </ul>
      {plan.status === 'pending' && (
        <div className={styles.editActions}>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={() => dispatch('cancel')}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={disabled} onClick={() => dispatch('confirm')}>确认批量改名</button>
        </div>
      )}
      {plan.status === 'applied' && hasFailures && !retry && (
        <div className={styles.editActions}>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={() => dispatch('retry')}>
            重新预览失败项
          </button>
        </div>
      )}
      {retry && (
        <section aria-label="失败项重新预览">
          <p className={styles.editTitle}>失败项重新预览</p>
          <ul className={styles.editChanges}>
            {retry.map(item => (
              <li key={`${item.kind}-${item.id}`}>
                <strong>{item.kind === 'note' ? '笔记' : '思维导图'}</strong> {item.before}
                {!item.status && <> → {item.after}</>}
                {item.reason && <> · {item.reason}</>}
              </li>
            ))}
          </ul>
          <div className={styles.editActions}>
            <button type="button" className="bh-btn bh-btn-ghost" disabled={disabled} onClick={() => dispatch('cancel')}>
              取消重试
            </button>
            {canFinishRetry && (
              <button type="button" className="bh-btn bh-btn-grape" disabled={disabled} onClick={() => dispatch('confirm')}>
                {canApplyRetry ? '确认重试失败项' : '保存核对结果'}
              </button>
            )}
          </div>
        </section>
      )}
    </section>
  )
}

export function NoteLinkCard({ noteId, noteTitle }: { noteId: number; noteTitle?: string }) {
  return (
    <div className={styles.noteLinkWrap}>
      <Link to={`/notes/${noteId}`} className={styles.noteCard}>
        <span className={styles.noteCardIcon} aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
            <polyline points="14 2 14 8 20 8" />
          </svg>
        </span>
        <span className={styles.noteCardText}>
          <span className={styles.noteCardLabel}>关联学习笔记</span>
          <span className={styles.noteCardTitle}>{noteTitle || '查看笔记'}</span>
        </span>
        <svg className={styles.noteCardArrow} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12h14" />
          <path d="m12 5 7 7-7 7" />
        </svg>
      </Link>
    </div>
  )
}
