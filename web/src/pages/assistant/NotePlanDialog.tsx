import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { photoUrl } from '../../api/diary'
import { notesDraftsPath } from '../../lib/studyRoutes'
import { readUnclaimedDrafts, type Draft } from '../diary/diaryStore'
import { photoSrc } from '../diary/photoDb'
import { targets, executePlan, type NotePlan, type Target } from './notePlan'
import styles from './AssistantPage.module.css'

const scopes = { active: '我的笔记', deleted: '最近删除', draft: '本机草稿' }
const actions = { list: '查看', create: '新建', edit: '修改', delete: '删除', restore: '恢复', purge: '永久删除', publish: '发布草稿' }
const photos = { add: '插入图片', replace: '替换图片', remove: '移除图片', style: '调整图片样式', crop: '裁剪图片',
  flip_horizontal: '水平翻转', flip_vertical: '垂直翻转' }
const fields = { after_text: '插入位置（此文本后）', title: '标题', body: '替换全文', append: '追加正文', date: '日期', time: '时刻', mood: '心情',
  tags: '替换标签', add_tags: '添加标签', remove_tags: '移除标签', paper: '纸色', width: '宽度（%）', ratio: '高宽比',
  shape: '形状', radius: '圆角', borderWidth: '边框宽度', borderColor: '边框颜色', crop: '裁剪范围（%）' }

export function NotePlanDialog({ plan, owner, autoExecute, attach, close, report }: {
  report?: (status: 'success' | 'partial' | 'failed') => void
  plan: NotePlan; owner: number; autoExecute: boolean; attach: (draft: Draft) => void; close: () => void
}) {
  const client = useQueryClient()
  const [rows, setRows] = useState<Target[]>()
  const [selected, setSelected] = useState<number[]>([])
  const [indices, setIndices] = useState<Record<number, number>>({})
  const [files, setFiles] = useState<File[]>([])
  const [results, setResults] = useState<Record<number, { error?: string; href?: string }>>({})
  const [busy, setBusy] = useState(false)
  const confirming = useRef(false)
  const previewOwner = useRef(owner).current
  const [error, setError] = useState('')
  const create = plan.action === 'create'
  const list = plan.action === 'list'
  const destructive = plan.action === 'purge' || (plan.action === 'delete' && plan.scope === 'draft')
  const fileNeeded = plan.photo === 'add' || plan.photo === 'replace'
  const executeOnFileSelection = autoExecute && fileNeeded
  const pickPhoto = plan.photo && plan.photo !== 'add'
  const available = rows?.flatMap((row, i) => !results[i] && (!pickPhoto || row.photos.length) ? [i] : [])
  const label = plan.photo ? (create ? '新建并' : '') + photos[plan.photo] : actions[plan.action]
  const unclaimedCount = plan.scope === 'draft' ? readUnclaimedDrafts().length : 0

  useEffect(() => {
    let active = true
    targets(plan).then(items => {
      if (!active) return
      setRows(items)
      if (items.length === 1 && !list && (!pickPhoto || items[0].photos.length)) setSelected([0])
    }, failure => {
      if (active) setError(failure instanceof Error ? failure.message : '读取失败')
    })
    return () => { active = false }
  }, [plan, list, pickPhoto])

  async function confirm(selection = selected, pickedFiles = files) {
    if (!rows || confirming.current || owner !== previewOwner) return
    confirming.current = true
    setBusy(true)
    let failures = 0
    for (const i of selection) {
      try {
        const href = await executePlan(rows[i], plan, pickedFiles, indices[i] ?? (plan.photo_index ?? 1) - 1, previewOwner)
        setResults(prev => ({ ...prev, [i]: { href } }))
      } catch (failure) {
        failures++
        const reason = failure instanceof Error ? failure.message : '操作失败'
        setResults(prev => ({ ...prev, [i]: { error: reason } }))
      }
      setSelected(prev => prev.filter(id => id !== i))
    }
    void client.invalidateQueries({ queryKey: ['diary', owner] })
    report?.(failures === 0 ? 'success' : failures === selection.length ? 'failed' : 'partial')
    confirming.current = false
    setBusy(false)
  }

  return (
    <Modal open wide disablePointerDismissal title={scopes[plan.scope] + ' · ' + label}
      onClose={() => { if (!busy) close() }}
      footer={<>
        <button className="bh-btn bh-btn-ghost" disabled={busy} onClick={close}>关闭</button>
        {!list && !executeOnFileSelection && <button className="bh-btn bh-btn-grape"
          disabled={busy || owner !== previewOwner || !selected.length || (fileNeeded && !files.length) ||
            Boolean(pickPhoto && selected.some(i => !rows?.[i].photos[indices[i] ?? (plan.photo_index ?? 1) - 1]))}
          onClick={() => void confirm()}>
          {busy ? '处理中…' : '确认' + label + (create ? '' : '（' + selected.length + '）')}
        </button>}
      </>}>
      {destructive && <p role="alert" style={{ color: 'var(--err)' }}>删除后无法恢复，请核对勾选内容。</p>}
      {plan.action === 'delete' && plan.scope === 'active' && <p className="bh-hint">选中的笔记将移到最近删除。</p>}
      {plan.scope === 'draft' && <p className="bh-hint">与笔记页共用本机草稿。发布后会清除对应草稿，有原笔记的草稿将覆盖原文。</p>}
      {plan.scope === 'draft' && unclaimedCount > 0 && <p className="bh-hint">本机另有 {unclaimedCount} 篇待认领旧草稿，请先前往<Link className="underline" to={notesDraftsPath} onClick={close}>笔记草稿箱</Link>确认归属。</p>}
      {plan.scope !== 'draft' && !plan.ids.length && rows && !create && <p className="bh-hint">在该分组最近 1000 篇内匹配，共 {rows.length} 篇。</p>}
      {['create', 'edit', 'publish'].includes(plan.action) && Object.entries(fields).map(([key, title]) => {
        const value = plan[key as keyof typeof fields]
        if (value === undefined) return null
        return <p key={key} className="my-2 whitespace-pre-wrap break-words text-[13px]"><strong>{title}　</strong>
          {value === '' || (Array.isArray(value) && !value.length) ? '清空' : Array.isArray(value) ? value.join('、') : value}</p>
      })}
      {fileNeeded && <label className="bh-field">{executeOnFileSelection ? '选择图片后上传' : '选择图片（确认后上传）'}
        <input className="bh-input" type="file" accept="image/*" multiple={plan.photo === 'add'}
          disabled={busy || (executeOnFileSelection && !available?.length)}
          onChange={e => {
            const pickedFiles = Array.from(e.target.files ?? [])
            if (!executeOnFileSelection) {
              setFiles(pickedFiles)
            } else if (pickedFiles.length && available?.length) {
              void confirm(available, pickedFiles)
            }
          }} />
      </label>}
      {error ? <p role="alert">{error}</p> : !rows ? <p role="status">正在读取…</p> : !rows.length && <p>没有匹配的内容。</p>}
      {!list && !executeOnFileSelection && available && available.length > 1 && (
        <label className="my-3 flex items-center gap-2 text-[13px]">
          <input type="checkbox" disabled={busy} checked={selected.length === available.length}
            onChange={e => setSelected(e.target.checked ? available : [])} />全选匹配项
        </label>
      )}
      {rows?.map((item, i) => {
        const result = results[i]
        const title = item.title.trim() || '无标题'
        const href = 'savedAt' in item ? '/notes/drafts/' + encodeURIComponent(item.id)
          : (item.deletedAt ? '/notes/deleted/' : '/notes/') + item.id
        return (
          <div key={item.id} className={styles.editCard} style={{ marginTop: 10 }}>
            {!create && <div className="flex items-center gap-2 text-[13px]">
              {!list && !executeOnFileSelection && !result && <input type="checkbox" aria-label={'选择' + title} disabled={busy || !available?.includes(i)}
                checked={selected.includes(i)} onChange={e => setSelected(e.target.checked ? [...selected, i] : selected.filter(id => id !== i))} />}
              <span className="min-w-0 break-words font-bold">{title}</span>
              <span className="shrink-0">{item.date} {item.time}</span>
              {!busy && !result && <Link className="shrink-0 underline" to={href}>打开</Link>}
            </div>}
            {list && 'savedAt' in item && <button className="bh-btn bh-btn-ghost" onClick={() => attach(item)}>附到下一条提问</button>}
            {!create && <details className="mt-1 text-[12px]"><summary>查看原文</summary>
              <p className="whitespace-pre-wrap break-words">{item.body}</p></details>}
            {list && item.photos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {item.photos.map(photo => <img key={photo.id} loading="lazy" className="h-16 w-20 object-contain"
                  alt={photo.name} src={'savedAt' in item ? photoSrc(photo) : photoUrl(photo.id)} />)}
              </div>
            )}
            {pickPhoto && !result && (!item.photos.length ? <p className="bh-hint">没有图片</p> :
              <div className="mt-2 flex flex-wrap gap-2">{item.photos.map((photo, j) => (
                <label key={photo.id} className="flex items-center gap-1 text-[12px]">
                  <input type="radio" name={'photo-' + i} disabled={busy}
                    checked={(indices[i] ?? (plan.photo_index ?? 1) - 1) === j}
                    onChange={() => setIndices({ ...indices, [i]: j })} />
                  第 {j+1} 张
                  <img className="h-12 w-16 object-contain" alt={photo.name} src={'savedAt' in item ? photoSrc(photo) : photoUrl(photo.id)} />
                </label>
              ))}</div>)}
            {result && <p role="status" className="bh-hint">{result.error ? '未完成 · ' + result.error : '已完成'}
              {result.href && <Link className="ml-2 underline" to={result.href}>查看结果</Link>}</p>}
          </div>
        )
      })}
    </Modal>
  )
}
