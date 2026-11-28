import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useLocalList } from '../../lib/useLocalList'

interface DiaryEntry {
  title: string
  body: string
  at: number
}

export function DiaryPage() {
  const [entries, setEntries] = useLocalList<DiaryEntry>('bh.diary', [])
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')

  function save() {
    if (!title.trim() && !body.trim()) {
      toast('写点什么再保存吧', 'error')
      return
    }
    setEntries((prev) => [
      ...prev,
      { title: title.trim() || '无标题', body: body.trim(), at: Date.now() },
    ])
    setTitle('')
    setBody('')
    setOpen(false)
    toast('已保存', 'ok')
  }

  const sorted = [...entries].reverse()

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div className="px-6 py-8 md:px-10">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1
              className="flex items-center gap-2 text-2xl font-extrabold v41-page-title"
              style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
            >
              📓 手账
            </h1>
            <p className="mt-1.5 text-[13px]" style={{ color: 'var(--ink-soft)' }}>
              今天学了什么、踩了什么坑，写下来就忘不掉
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold text-white v41-btn-grape"
          >
            ✏️ 写日记
          </button>
        </div>

        {sorted.length ? (
          <div className="bh-diary-list">
            {sorted.map((d) => (
              <article key={d.at} className="bh-diary-item">
                <div className="bh-diary-head">
                  <b>{d.title}</b>
                  <em>{new Date(d.at).toLocaleDateString('zh-CN')}</em>
                </div>
                <p style={{ whiteSpace: 'pre-wrap' }}>{d.body}</p>
              </article>
            ))}
          </div>
        ) : (
          <div
            className="flex flex-col items-center justify-center rounded-2xl py-16"
            style={{ background: 'var(--card)', border: '2px solid var(--line)' }}
          >
            <span className="text-[34px]">📓</span>
            <p className="mt-3 text-[14px] font-bold" style={{ color: 'var(--ink)' }}>
              还没有日记
            </p>
            <p className="mt-1 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
              点右上角「写日记」，记下今天的一个收获
            </p>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="mt-5 rounded-full px-5 py-2 text-[13px] font-bold text-white v41-btn-grape"
            >
              写第一篇
            </button>
          </div>
        )}
      </div>

      <Modal
        open={open}
        title="写日记"
        onClose={() => setOpen(false)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setOpen(false)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={save}>
              保存
            </button>
          </>
        }
      >
        <div className="bh-field">
          <label htmlFor="diary-title">标题</label>
          <input
            id="diary-title"
            className="bh-input"
            placeholder="给今天起个标题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="bh-field">
          <label htmlFor="diary-body">内容</label>
          <textarea
            id="diary-body"
            className="bh-textarea"
            placeholder="今天学了什么？遇到了什么坑？"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
      </Modal>
    </main>
  )
}
