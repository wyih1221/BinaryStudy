import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { request, USE_MOCK } from '../../api/http'
import { Modal } from '../../components/Modal'
import { Pagination, useListPagination } from '../../components/Pagination'
import { toast } from '../../lib/toast'
import { changeEntry, editMarkdown, entries, savePayload, type Files } from './memoryLines'
import styles from './SettingsPage.module.css'

const path = '/api/assistant/files'
const names = { agents: 'AGENTS.md', memory: 'MEMORY.md' }

export function AssistantFiles({ owner }: { owner: string }) {
  const [field, setField] = useState<keyof typeof names>('agents')
  const [draft, setDraft] = useState<Files | null>(null)
  const [edit, setEdit] = useState<{ line: number; text: string }>()
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const localKey = 'assistant-files:' + owner
  const limit = field === 'agents' ? 32 : 128
  const bytes = draft ? new Blob([draft[field]]).size : 0
  const automatic = field === 'memory' && draft ? entries(draft) : []
  const page = useListPagination(automatic, field, 15)

  function replaceMarkdown(text: string) {
    setDraft(current => current && (field === 'memory' ? editMarkdown(current, text) : { ...current, agents: text }))
  }

  function changeMemory(line: number, correction?: string) {
    if (!draft) return
    try {
      setDraft(changeEntry(draft, line, correction))
      setEdit(undefined)
      toast(correction === undefined ? '已移除，请保存文件以生效' : '已转为手动记忆，请保存文件以生效', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '无法更新记忆', 'error')
    }
  }

  async function openFile(key: keyof typeof names) {
    setBusy(true)
    setEdit(undefined)
    try {
      setField(key)
      if (USE_MOCK) {
        const saved = localStorage.getItem(localKey)
        setDraft(saved === null ? { agents: '', memory: '', auto: true, revision: 0 } : JSON.parse(saved))
      } else {
        setDraft(await request<Files>('GET', path))
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : '读取失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!draft) return
    setBusy(true)
    try {
      if (USE_MOCK) localStorage.setItem(localKey, JSON.stringify(draft))
      else await request<Files>('PUT', path, savePayload(draft))
      setDraft(null)
      toast(names[field] + ' 已保存', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function importFile(file: File) {
    if (file.size > limit * 1024) return toast('文件超过容量上限', 'error')
    setBusy(true)
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      replaceMarkdown(text)
    } catch {
      toast('请导入 UTF-8 编码的 Markdown 文件', 'error')
    } finally {
      setBusy(false)
    }
  }

  function download() {
    if (!draft) return
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([draft[field]], { type: 'text/markdown;charset=utf-8' }))
    link.download = names[field]
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => openFile('agents')}>AGENTS.md · 自定义指令</button>
        <button className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => openFile('memory')}>MEMORY.md · 长期记忆</button>
      </div>
      <p className="bh-hint">{USE_MOCK ? '示例模式仅在本机保存，不参与模型对话。' : '文件内容会随对话发送给模型，请勿填写密码或密钥。'}</p>
      <details className="mt-3 text-[12px]">
        <summary className="cursor-pointer">上下文管理</summary>
        <p className="bh-hint">不限制历史消息条数。按 1M 窗口保守估算，约 80% 时自动将早期对话整理为摘要，近期原文保留约 50%。摘要会额外调用模型，历史记录仍可查看。</p>
      </details>
      {draft && (
        <Modal open wide disablePointerDismissal title={names[field]} onClose={() => { if (!busy) setDraft(null) }}
          footer={<>
            <button className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setDraft(null)}>取消</button>
            <button className="bh-btn bh-btn-grape" disabled={busy || !!edit || bytes > limit * 1024} onClick={save}>保存</button>
          </>}>
          <p className="bh-hint">{field === 'agents'
            ? '用 Markdown 写下回答风格、辅导方式或快捷指令。助手不会自动修改此文件。'
            : '关闭自动记录后仍会使用已有记忆。清空并保存可删除记忆，原对话不受影响。'}</p>
          {field === 'memory' && (
            <label className="my-2 flex items-center gap-2 text-[12px]">
              <input type="checkbox" disabled={busy} checked={draft.auto} onChange={e => setDraft({ ...draft, auto: e.target.checked })} />
              自动记录以“请记住”“我的目标是”“我偏好”等开头的简短陈述
            </label>
          )}
          {automatic.length > 0 && (
            <section className={styles.rows} aria-label="自动记录">
              <strong>自动记录 · {automatic.length} 条</strong>
              {page.items.map(entry => (
                <div key={entry.line + ':' + entry.text} className={styles.row} style={{ overflowWrap: 'anywhere' }}>
                  {edit?.line === entry.line ? <>
                    <label className="w-full">纠正记忆
                      <input className="bh-input w-full" value={edit.text} autoFocus
                        onChange={event => setEdit({ ...edit, text: event.target.value })} />
                    </label>
                    <p className="bh-hint">应用后转为手动记忆，不再由助手自动替换。</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setEdit(undefined)}>放弃纠正</button>
                      <button type="button" className="bh-btn bh-btn-grape" disabled={!edit.text.trim()} onClick={() => changeMemory(entry.line, edit.text)}>应用纠正</button>
                    </div>
                  </> : <>
                    <strong>{entry.text}</strong>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || !!edit} onClick={() => setEdit({ line: entry.line, text: entry.text })}>纠正</button>
                      <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || !!edit} onClick={() => changeMemory(entry.line)}>删除</button>
                    </div>
                  </>}
                  {entry.source ? (
                    <details className="w-full">
                      <summary className="cursor-pointer">查看来源 · {entry.source.title}</summary>
                      <p className="my-2 whitespace-pre-wrap">{entry.source.content}</p>
                      <Link className="bh-btn bh-btn-ghost" target="_blank" rel="noopener noreferrer"
                        to={'/assistant?conversation=' + entry.source.conversationId}>打开原对话 ↗</Link>
                    </details>
                  ) : <span className="bh-hint">暂无可核对的来源</span>}
                </div>
              ))}
              {!edit && <Pagination compact label="自动记录" page={page.page} pageCount={page.pageCount} onChange={page.setPage} />}
            </section>
          )}
          <textarea className="bh-input my-3 w-full" style={{ height: 'min(36vh, 360px)', resize: 'vertical' }}
            aria-label={names[field]} spellCheck={false} disabled={busy || !!edit}
            placeholder={field === 'agents' ? '# 学习偏好\n先给提示，再讲解思路。' : '# 学习目标\n本学期完成 408 第一轮复习。'}
            value={draft[field]} onChange={e => replaceMarkdown(e.target.value)} />
          <p className="bh-hint" role="status">{bytes} / {limit * 1024} 字节{bytes > limit * 1024 && ' · 超出容量，请精简后保存'}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input hidden type="file" ref={picker} accept=".md,.markdown,text/markdown" onChange={e => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void importFile(file)
            }} />
            <button className="bh-btn bh-btn-ghost" disabled={busy || !!edit} onClick={() => picker.current?.click()}>导入</button>
            <button className="bh-btn bh-btn-ghost" onClick={download}>导出</button>
            <button className="bh-btn bh-btn-ghost" disabled={busy || !!edit} onClick={() => replaceMarkdown('')}>恢复默认（清空）</button>
          </div>
        </Modal>
      )}
    </>
  )
}
