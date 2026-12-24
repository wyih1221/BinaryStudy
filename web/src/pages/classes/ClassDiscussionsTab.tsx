import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { studyApi } from '../../api/study'
import { DropdownSelect } from '../../components/DropdownSelect'
import { Modal } from '../../components/Modal'
import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'
import { studyDate } from './PaperWorkspace'
import styles from './Study.module.css'

export function ClassDiscussionsTab({ classId, manager }: { classId: number; manager: boolean }) {
  const userId = useAuth((s) => s.user?.id)
  const client = useQueryClient()
  const [params] = useSearchParams()
  const initialPaperId = Number(params.get('paperId')) || 0
  const initialQNo = params.get('questionNo') ?? ''

  const [paperFilter, setPaperFilter] = useState(initialPaperId ? String(initialPaperId) : '')
  const [page, setPage] = useState(1)
  const [activeId, setActiveId] = useState<number | null>(null)
  const [createOpen, setCreateOpen] = useState(Boolean(initialPaperId && initialQNo))
  const [title, setTitle] = useState(initialQNo ? `第 ${initialQNo} 题答疑` : '')
  const [content, setContent] = useState('')
  const [newPaperId, setNewPaperId] = useState(initialPaperId ? String(initialPaperId) : '')
  const [newQNo, setNewQNo] = useState(initialQNo)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)

  const papers = useQuery({
    queryKey: ['study', userId, 'papers', classId, 1, '', ''],
    queryFn: () => studyApi.papers(classId, 1, '', ''),
  })
  const list = useQuery({
    queryKey: ['study', userId, 'discussions', classId, page, paperFilter],
    queryFn: () => studyApi.discussions(classId, page, paperFilter ? Number(paperFilter) : undefined),
  })
  const detail = useQuery({
    queryKey: ['study', userId, 'discussion', classId, activeId],
    queryFn: () => studyApi.discussionDetail(classId, activeId!),
    enabled: activeId !== null,
  })

  const paperOptions = [
    { value: '', label: '全部话题' },
    ...(papers.data?.items ?? []).map((p) => ({ value: String(p.id), label: p.title })),
  ]

  async function submitTopic() {
    if (busy || !title.trim() || !content.trim()) return
    setBusy(true)
    try {
      const res = await studyApi.createDiscussion(classId, {
        title: title.trim(),
        content: content.trim(),
        paperId: newPaperId ? Number(newPaperId) : null,
        questionNo: newQNo ? Number(newQNo) : null,
      })
      toast('已发起答疑', 'ok')
      setCreateOpen(false)
      setTitle('')
      setContent('')
      setActiveId(res.id)
      void client.invalidateQueries({ queryKey: ['study', userId, 'discussions', classId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '发起失败', 'error')
    } finally { setBusy(false) }
  }

  async function submitReply() {
    if (busy || !activeId || !reply.trim()) return
    setBusy(true)
    try {
      await studyApi.createComment(classId, activeId, reply.trim())
      setReply('')
      void client.invalidateQueries({ queryKey: ['study', userId, 'discussion', classId, activeId] })
      void client.invalidateQueries({ queryKey: ['study', userId, 'discussions', classId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '回复失败', 'error')
    } finally { setBusy(false) }
  }

  async function patchTopic(patch: { pinned?: boolean; resolved?: boolean }) {
    if (busy || !activeId) return
    setBusy(true)
    try {
      await studyApi.updateDiscussion(classId, activeId, patch)
      void client.invalidateQueries({ queryKey: ['study', userId, 'discussion', classId, activeId] })
      void client.invalidateQueries({ queryKey: ['study', userId, 'discussions', classId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败', 'error')
    } finally { setBusy(false) }
  }

  async function toggleFeature(commentId: number, current: boolean) {
    if (busy || !activeId) return
    setBusy(true)
    try {
      await studyApi.featureComment(classId, activeId, commentId, !current)
      void client.invalidateQueries({ queryKey: ['study', userId, 'discussion', classId, activeId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败', 'error')
    } finally { setBusy(false) }
  }

  async function removeTopic(id: number) {
    if (busy || !window.confirm('确定删除这条答疑？')) return
    setBusy(true)
    try {
      await studyApi.deleteDiscussion(classId, id)
      toast('已删除', 'ok')
      setActiveId(null)
      void client.invalidateQueries({ queryKey: ['study', userId, 'discussions', classId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败', 'error')
    } finally { setBusy(false) }
  }

  return (
    <section className={`v3-card ${styles.card}`}>
      <div className={styles.sectionHead}>
        <h2>班级答疑区</h2>
        <button type="button" className="bh-btn bh-btn-grape" onClick={() => setCreateOpen(true)}>发起答疑</button>
      </div>
      <div className={styles.toolbar}>
        <div className={styles.toolbarLeft}>
          <DropdownSelect label="按任务筛选" value={paperFilter} items={paperOptions} onValueChange={(v) => { setPaperFilter(v); setPage(1) }} />
        </div>
        {activeId !== null && (
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setActiveId(null)}>返回列表</button>
        )}
      </div>

      {activeId !== null ? (
        <div className={styles.stack}>
          {detail.isError && <p className={styles.error}>{detail.error.message}</p>}
          {detail.data && (
            <>
              <article className={styles.subCard}>
                <div className={styles.sectionHead}>
                  <div className={styles.badges}>
                    {detail.data.pinned && <span className={styles.badge}>置顶</span>}
                    {detail.data.resolved && <span className={`${styles.badge} ${styles.badgeOk}`}>已解决</span>}
                    {detail.data.paperTitle && <span className={`${styles.badge} ${styles.badgeNeutral}`}>{detail.data.paperTitle}{detail.data.questionNo ? ` · 第 ${detail.data.questionNo} 题` : ''}</span>}
                  </div>
                  <div className={styles.actions}>
                    {manager && (
                      <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void patchTopic({ pinned: !detail.data!.pinned })}>
                        {detail.data.pinned ? '取消置顶' : '置顶'}
                      </button>
                    )}
                    {(manager || detail.data.authorId === userId) && (
                      <>
                        <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void patchTopic({ resolved: !detail.data!.resolved })}>
                          {detail.data.resolved ? '标为未解决' : '标为已解决'}
                        </button>
                        <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void removeTopic(detail.data!.id)}>删除</button>
                      </>
                    )}
                  </div>
                </div>
                <h3>{detail.data.title}</h3>
                <QuestionMarkdown text={detail.data.content} />
                <span className={styles.smallMeta}>{detail.data.authorName} · {studyDate(detail.data.createdAt)}</span>
              </article>

              <div className={styles.stackTight}>
                <h3>全部回复（{detail.data.comments.length}）</h3>
                {detail.data.comments.length === 0 && <div className={styles.empty}>还没有回复，来说说你的思路</div>}
                {detail.data.comments.map((cm) => (
                  <div key={cm.id} className={`${styles.commentCard} ${cm.isFeatured ? styles.commentFeatured : ''}`}>
                    <div className={styles.sectionHead}>
                      <div className={styles.badges}>
                        <span className={styles.smallMeta}><strong>{cm.authorName}</strong> · {studyDate(cm.createdAt)}</span>
                        {cm.isFeatured && <span className={styles.badge}>精华解答</span>}
                      </div>
                      {manager && (
                        <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void toggleFeature(cm.id, cm.isFeatured)}>
                          {cm.isFeatured ? '取消精华' : '设为精华'}
                        </button>
                      )}
                    </div>
                    <QuestionMarkdown text={cm.content} />
                  </div>
                ))}
              </div>

              <div className={styles.subCard}>
                <label className={styles.field}>发表回复（支持 Markdown / LaTeX）
                  <textarea className="bh-input" maxLength={3000} rows={3} value={reply} onChange={(e) => setReply(e.target.value)} />
                </label>
                <div className={styles.actions}>
                  <button type="button" className="bh-btn bh-btn-grape" disabled={busy || !reply.trim()} onClick={() => void submitReply()}>发布回复</button>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className={styles.stackTight}>
          {list.isError && <p className={styles.error}>{list.error.message}</p>}
          {list.data?.items.length === 0 && <div className={styles.empty}>还没有答疑话题</div>}
          {list.data?.items.map((item) => (
            <div key={item.id} className={styles.row}>
              <div className={styles.rowMain}>
                <div className={styles.badges}>
                  {item.pinned && <span className={styles.badge}>置顶</span>}
                  {item.resolved && <span className={`${styles.badge} ${styles.badgeOk}`}>已解决</span>}
                  <span className={styles.rowTitle}>{item.title}</span>
                </div>
                <span className={styles.smallMeta}>
                  {item.authorName} · {item.commentCount} 条回复
                  {item.paperTitle ? ` · ${item.paperTitle}${item.questionNo ? ` #${item.questionNo}` : ''}` : ''}
                </span>
              </div>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setActiveId(item.id)}>查看</button>
            </div>
          ))}
          {(page > 1 || list.data?.hasMore) && (
            <div className={styles.actions}>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
              <span className={styles.smallMeta}>第 {page} 页</span>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={!list.data?.hasMore} onClick={() => setPage(page + 1)}>下一页</button>
            </div>
          )}
        </div>
      )}

      <Modal open={createOpen} title="发起答疑" onClose={() => { if (!busy) setCreateOpen(false) }}
        footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setCreateOpen(false)}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy || !title.trim() || !content.trim()} onClick={() => void submitTopic()}>发布</button>
        </>}>
        <div className={styles.stackTight}>
          <label className={styles.field}>标题
            <input className="bh-input" maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className={styles.grid2}>
            <div className={styles.field}>关联任务（可选）
              <DropdownSelect label="关联任务" value={newPaperId} items={[{ value: '', label: '不关联' }, ...(papers.data?.items ?? []).map((p) => ({ value: String(p.id), label: p.title }))]} onValueChange={setNewPaperId} />
            </div>
            <label className={styles.field}>关联题号（可选）
              <input className="bh-input" type="number" min={1} max={200} value={newQNo} onChange={(e) => setNewQNo(e.target.value)} />
            </label>
          </div>
          <label className={styles.field}>问题描述（支持 Markdown / LaTeX）
            <textarea className="bh-input" maxLength={5000} rows={5} value={content} onChange={(e) => setContent(e.target.value)} />
          </label>
        </div>
      </Modal>
    </section>
  )
}
