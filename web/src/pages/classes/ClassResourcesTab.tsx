import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { customQuestionApi, initialCustomQuestionFilters } from '../../api/customQuestions'
import { diaryApi } from '../../api/diary'
import { mindMapApi } from '../../api/mindmap'
import { studyApi, type ClassResource, type ResourceKind } from '../../api/study'
import { DropdownSelect } from '../../components/DropdownSelect'
import { Modal } from '../../components/Modal'
import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'
import { studyDate } from './PaperWorkspace'
import styles from './Study.module.css'

const kindLabel: Record<ResourceKind, string> = { note: '笔记', mindmap: '思维导图', question: '自建题' }

export function ClassResourcesTab({ classId, manager }: { classId: number; manager: boolean }) {
  const userId = useAuth((s) => s.user?.id)
  const client = useQueryClient()
  const [filter, setFilter] = useState<'' | ResourceKind>('')
  const [shareOpen, setShareOpen] = useState(false)
  const [shareKind, setShareKind] = useState<ResourceKind>('note')
  const [sourceId, setSourceId] = useState('')
  const [previewId, setPreviewId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  const list = useQuery({
    queryKey: ['study', userId, 'resources', classId, filter],
    queryFn: () => studyApi.resources(classId, filter),
  })
  const detail = useQuery({
    queryKey: ['study', userId, 'resource', classId, previewId],
    queryFn: () => studyApi.readResource(classId, previewId!),
    enabled: previewId !== null,
  })
  const myNotes = useQuery({
    queryKey: ['diary-share-list', userId],
    queryFn: () => diaryApi.list('active'),
    enabled: shareOpen && shareKind === 'note',
  })
  const myMaps = useQuery({
    queryKey: ['mindmap-share-list', userId],
    queryFn: () => mindMapApi.list({ scope: 'mine' }),
    enabled: shareOpen && shareKind === 'mindmap',
  })
  const myQuestions = useQuery({
    queryKey: ['custom-q-share-list', userId],
    queryFn: () => customQuestionApi.list(initialCustomQuestionFilters, 1),
    enabled: shareOpen && shareKind === 'question',
  })

  const candidateOptions = shareKind === 'note'
    ? (myNotes.data && 'items' in myNotes.data ? myNotes.data.items : []).map((n) => ({ value: String(n.id), label: n.title || '无标题笔记' }))
    : shareKind === 'mindmap'
      ? (myMaps.data && 'items' in myMaps.data ? myMaps.data.items : []).map((m) => ({ value: String(m.id), label: m.title }))
      : (myQuestions.data?.items ?? []).map((q) => ({ value: String(q.id), label: q.stem.slice(0, 36) }))

  async function submitShare() {
    const id = Number(sourceId)
    if (busy || !id) return
    setBusy(true)
    try {
      await studyApi.shareResource(classId, shareKind, id)
      toast('已共享到班级', 'ok')
      setShareOpen(false)
      setSourceId('')
      void client.invalidateQueries({ queryKey: ['study', userId, 'resources', classId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '共享失败', 'error')
    } finally { setBusy(false) }
  }

  async function copyItem(item: ClassResource) {
    if (busy) return
    setBusy(true)
    try {
      await studyApi.copyResource(classId, item.id)
      toast(`已复制到我的${kindLabel[item.kind]}`, 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '复制失败', 'error')
    } finally { setBusy(false) }
  }

  async function removeItem(item: ClassResource) {
    if (busy || !window.confirm('确定移除这个共享资源？')) return
    setBusy(true)
    try {
      await studyApi.deleteResource(classId, item.id)
      toast('已移除', 'ok')
      void client.invalidateQueries({ queryKey: ['study', userId, 'resources', classId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '移除失败', 'error')
    } finally { setBusy(false) }
  }

  return (
    <section className={`v3-card ${styles.card}`}>
      <div className={styles.sectionHead}>
        <h2>班级共享资源</h2>
        <button type="button" className="bh-btn bh-btn-grape" onClick={() => { setSourceId(''); setShareOpen(true) }}>共享我的资源</button>
      </div>
      <div className={styles.toolbar}>
        <SegmentedSlider variant="gray">
          {([['', '全部'], ['note', '笔记'], ['mindmap', '思维导图'], ['question', '自建题']] as const).map(([val, label]) => (
            <button key={val} type="button" aria-pressed={filter === val} onClick={() => setFilter(val)}>{label}</button>
          ))}
        </SegmentedSlider>
      </div>
      {list.isError && <p className={styles.error} role="alert">{list.error.message}</p>}
      {list.data?.length === 0 && <div className={styles.empty}>还没有共享资源</div>}
      <div className={styles.resourceGrid}>
        {list.data?.map((item) => (
          <article key={item.id} className={styles.subCard}>
            <div className={styles.sectionHead}>
              <span className={styles.badge}>{kindLabel[item.kind]}</span>
              <span className={styles.smallMeta}>{item.sharerName} · {studyDate(item.createdAt)}</span>
            </div>
            <h3>{item.title}</h3>
            {item.summary && <p className={styles.metaText} style={{ margin: 0 }}>{item.summary}</p>}
            <div className={styles.actions}>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPreviewId(item.id)}>预览</button>
              <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void copyItem(item)}>复制到我的空间</button>
              {(manager || item.sharedBy === userId) && (
                <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => void removeItem(item)}>移除</button>
              )}
            </div>
          </article>
        ))}
      </div>

      <Modal open={shareOpen} title="共享我的资源到班级" onClose={() => { if (!busy) setShareOpen(false) }}
        footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setShareOpen(false)}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy || !sourceId} onClick={() => void submitShare()}>确认共享</button>
        </>}>
        <div className={styles.stackTight}>
          <div className={styles.field}>资源类型
            <SegmentedSlider variant="gray">
              {([['note', '笔记'], ['mindmap', '思维导图'], ['question', '自建题']] as const).map(([val, label]) => (
                <button key={val} type="button" aria-pressed={shareKind === val} onClick={() => { setShareKind(val); setSourceId('') }}>{label}</button>
              ))}
            </SegmentedSlider>
          </div>
          <div className={styles.field}>选择资源
            {candidateOptions.length > 0 ? (
              <DropdownSelect label="选择资源" value={sourceId} items={[{ value: '', label: '请选择一项' }, ...candidateOptions]} onValueChange={setSourceId} />
            ) : (
              <p className={styles.smallMeta}>你还没有可共享的{kindLabel[shareKind]}。</p>
            )}
          </div>
        </div>
      </Modal>

      <Modal open={previewId !== null} title={detail.data?.title ?? '资源预览'} onClose={() => setPreviewId(null)}
        footer={<>
          {detail.data && (
            <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void copyItem(detail.data!)}>复制到我的空间</button>
          )}
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setPreviewId(null)}>关闭</button>
        </>}>
        {detail.isError && <p className={styles.error}>{detail.error.message}</p>}
        {detail.data?.kind === 'note' && (
          <QuestionMarkdown text={String(detail.data.snapshot?.body ?? '')} />
        )}
        {detail.data?.kind === 'question' && (
          <div className={styles.stackTight}>
            <QuestionMarkdown text={String(detail.data.snapshot?.stem ?? '')} />
            {Boolean(detail.data.snapshot?.analysis) && (
              <div className={styles.analysisBox}>
                <strong>解析</strong>
                <QuestionMarkdown text={String(detail.data.snapshot?.analysis ?? '')} />
              </div>
            )}
          </div>
        )}
        {detail.data?.kind === 'mindmap' && (
          <div className={styles.stackTight}>
            <p className={styles.metaText}>科目：{String(detail.data.snapshot?.subject ?? '未分类')} {String(detail.data.snapshot?.chapter ?? '')}</p>
            <p className={styles.smallMeta}>点击「复制到我的空间」后即可在思维导图编辑器中完整查看和修改。</p>
          </div>
        )}
      </Modal>
    </section>
  )
}
