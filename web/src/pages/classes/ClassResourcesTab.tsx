import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { customQuestionApi, initialCustomQuestionFilters } from '../../api/customQuestions'
import { diaryApi, photoUrl } from '../../api/diary'
import { mindMapApi } from '../../api/mindmap'
import { studyApi, type ClassResource, type ResourceKind } from '../../api/study'
import { DropdownSelect } from '../../components/DropdownSelect'
import { Pagination } from '../../components/Pagination'
import { SearchInput } from '../../components/SearchInput'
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
  const [page, setPage] = useState(1)
  const [anchor, setAnchor] = useState(0)
  const listTop = useRef<HTMLElement>(null)
  const [keyword, setKeyword] = useState('')
  const [questionPage, setQuestionPage] = useState(1)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareKind, setShareKind] = useState<ResourceKind>('note')
  const [sourceId, setSourceId] = useState('')
  const [previewId, setPreviewId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  const list = useQuery({
    queryKey: ['study', userId, 'resources', classId, filter, page, anchor],
    queryFn: () => studyApi.resources(classId, filter, page, anchor),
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
    queryKey: ['custom-questions', userId, 'share', keyword, questionPage],
    queryFn: () => customQuestionApi.list({ ...initialCustomQuestionFilters, keyword }, questionPage),
    enabled: shareOpen && shareKind === 'question',
  })

  const candidates = shareKind === 'note' ? myNotes : shareKind === 'mindmap' ? myMaps : myQuestions
  const candidateOptions = shareKind === 'note'
    ? (myNotes.data && 'items' in myNotes.data ? myNotes.data.items : []).map((n) => ({ value: String(n.id), label: n.title || '无标题笔记' }))
    : shareKind === 'mindmap'
      ? (myMaps.data && 'items' in myMaps.data ? myMaps.data.items : []).map((m) => ({ value: String(m.id), label: m.title }))
      : (myQuestions.data?.items ?? []).map((q) => ({ value: String(q.id), label: q.stem.slice(0, 36) }))

  function changePage(next: number) {
    if (!list.data) return
    setAnchor(next === 1 ? 0 : list.data.anchor)
    setPage(next)
    listTop.current?.scrollIntoView({ block: 'start' })
  }

  function changeSearch(value: string) {
    setKeyword(value)
    setQuestionPage(1)
    setSourceId('')
  }

  async function submitShare() {
    const id = Number(sourceId)
    if (busy || !id) return
    setBusy(true)
    try {
      await studyApi.shareResource(classId, shareKind, id)
      toast('已共享到班级', 'ok')
      setShareOpen(false)
      setFilter('')
      setPage(1)
      setAnchor(0)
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
      if (item.kind === 'note') {
        void client.invalidateQueries({ queryKey: ['diary', userId] })
        void client.invalidateQueries({ queryKey: ['diary-share-list', userId] })
      }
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
      if (list.data?.items.length === 1 && page > 1) changePage(page - 1)
      void client.invalidateQueries({ queryKey: ['study', userId, 'resources', classId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '移除失败', 'error')
    } finally { setBusy(false) }
  }

  return (
    <section ref={listTop} className={`v3-card ${styles.card}`} style={{ scrollMarginTop: 80 }}>
      <div className={styles.sectionHead}>
        <h2>班级共享资源</h2>
        <button type="button" className="bh-btn bh-btn-grape" onClick={() => { changeSearch(''); setShareOpen(true) }}>共享我的资源</button>
      </div>
      <div className={styles.toolbar}>
        <SegmentedSlider variant="gray">
          {([['', '全部'], ['note', '笔记'], ['mindmap', '思维导图'], ['question', '自建题']] as const).map(([val, label]) => (
            <button key={val} type="button" aria-pressed={filter === val} onClick={() => { setFilter(val); setPage(1); setAnchor(0) }}>{label}</button>
          ))}
        </SegmentedSlider>
      </div>
      {list.isError && <p className={styles.error} role="alert">{list.error.message}</p>}
      {list.data?.items.length === 0 && <div className={styles.empty}>还没有共享资源</div>}
      <div className={styles.resourceGrid}>
        {list.data?.items.map((item) => (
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

      {list.data && <Pagination compact label="共享资源分页" page={page} pageCount={list.data.pageCount} onChange={changePage} />}

      <Modal open={shareOpen} title="共享我的资源到班级" onClose={() => { if (!busy) setShareOpen(false) }}
        footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setShareOpen(false)}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy || candidates.isError || !candidateOptions.some((item) => item.value === sourceId)} onClick={() => void submitShare()}>确认共享</button>
        </>}>
        <div className={styles.stackTight}>
          <div className={styles.field}>资源类型
            <SegmentedSlider variant="gray">
              {([['note', '笔记'], ['mindmap', '思维导图'], ['question', '自建题']] as const).map(([val, label]) => (
                <button key={val} type="button" aria-pressed={shareKind === val} onClick={() => { setShareKind(val); changeSearch('') }}>{label}</button>
              ))}
            </SegmentedSlider>
          </div>
          {shareKind === 'question' && (
            <SearchInput value={keyword} aria-label="搜索自建题" placeholder="搜索自建题" onChange={(e) => changeSearch(e.target.value)} onClear={() => changeSearch('')} />
          )}
          <div className={styles.field}>选择资源
            {candidates.isError ? (
              <p className={styles.error} role="alert">{candidates.error.message}</p>
            ) : candidates.isPending ? (
              <p className={styles.smallMeta}>正在加载{kindLabel[shareKind]}</p>
            ) : candidateOptions.length > 0 ? (
              <DropdownSelect label="选择资源" value={sourceId} items={[{ value: '', label: '请选择一项' }, ...candidateOptions]} onValueChange={setSourceId} />
            ) : (
              <p className={styles.smallMeta}>{keyword ? '没有匹配的自建题' : `你还没有可共享的${kindLabel[shareKind]}。`}</p>
            )}
          </div>
          {shareKind === 'question' && myQuestions.data && (
            <Pagination compact label="自建题选择分页" page={questionPage} pageCount={Math.ceil(myQuestions.data.total / 10)}
              onChange={(next) => { setSourceId(''); setQuestionPage(next) }} />
          )}
          {shareKind === 'note' && myNotes.data?.items.some((note) => String(note.id) === sourceId && note.photos.length > 0) && (
            <p className={styles.smallMeta}>确认共享后，班级成员可查看和复制笔记中的图片。</p>
          )}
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
          <div className={styles.stackTight}>
            <QuestionMarkdown text={String(detail.data.snapshot?.body ?? '')} />
            {detail.data.snapshot?.photos?.map((photo) => (
              <img key={photo.id} src={photoUrl(photo.id)} alt={photo.name} loading="lazy" style={{ maxWidth: '100%' }} />
            ))}
          </div>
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
