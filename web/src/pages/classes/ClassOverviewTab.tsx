import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { studyApi, type Announcement, type CheckinTask } from '../../api/study'
import { DropdownSelect } from '../../components/DropdownSelect'
import { Pagination } from '../../components/Pagination'
import { Modal } from '../../components/Modal'
import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { toast } from '../../lib/toast'
import { classPaperPath, classSectionPath } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'
import { studyDate } from './PaperWorkspace'
import styles from './Study.module.css'

const subjectOptions = [
  { value: '', label: '不限科目' },
  { value: '数据结构', label: '数据结构' },
  { value: '计算机组成原理', label: '计算机组成原理' },
  { value: '操作系统', label: '操作系统' },
  { value: '计算机网络', label: '计算机网络' },
]

export function ClassOverviewTab({ classId, manager }: { classId: number; manager: boolean }) {
  const userId = useAuth((s) => s.user?.id)
  const client = useQueryClient()
  const announcements = useQuery({
    queryKey: ['study', userId, 'announcements', classId],
    queryFn: () => studyApi.announcements(classId),
  })
  const [checkinPage, setCheckinPage] = useState(1)
  const checkinTop = useRef<HTMLElement>(null)
  const checkins = useQuery({
    queryKey: ['study', userId, 'checkins', classId, checkinPage],
    queryFn: () => studyApi.checkins(classId, checkinPage),
  })
  const openPapers = useQuery({
    queryKey: ['study', userId, 'papers', classId, 1, '', 'open'],
    queryFn: () => studyApi.papers(classId, 1, '', 'open'),
  })

  const [annModal, setAnnModal] = useState(false)
  const [editingAnn, setEditingAnn] = useState<Announcement | null>(null)
  const [annTitle, setAnnTitle] = useState('')
  const [annContent, setAnnContent] = useState('')
  const [annPinned, setAnnPinned] = useState(false)

  const [checkinModal, setCheckinModal] = useState(false)
  const [cTitle, setCTitle] = useState('')
  const [cDesc, setCDesc] = useState('')
  const [cSubject, setCSubject] = useState('')
  const [cTarget, setCTarget] = useState('10')

  const [noteTask, setNoteTask] = useState<CheckinTask | null>(null)
  const [checkinNote, setCheckinNote] = useState('')
  const [membersTask, setMembersTask] = useState<CheckinTask | null>(null)
  const [busy, setBusy] = useState(false)

  const checkinMembers = useQuery({
    queryKey: ['study', userId, 'checkin-members', classId, membersTask?.id],
    queryFn: () => studyApi.checkinMembers(classId, membersTask!.id),
    enabled: membersTask !== null,
  })

  function openNewAnn() {
    setEditingAnn(null)
    setAnnTitle('')
    setAnnContent('')
    setAnnPinned(false)
    setAnnModal(true)
  }

  function openEditAnn(ann: Announcement) {
    setEditingAnn(ann)
    setAnnTitle(ann.title)
    setAnnContent(ann.content)
    setAnnPinned(ann.pinned)
    setAnnModal(true)
  }

  async function saveAnn() {
    if (busy) return
    setBusy(true)
    try {
      if (editingAnn) {
        await studyApi.updateAnnouncement(classId, editingAnn.id, { title: annTitle, content: annContent, pinned: annPinned })
        toast('公告已更新', 'ok')
      } else {
        await studyApi.createAnnouncement(classId, { title: annTitle, content: annContent, pinned: annPinned })
        toast('公告已发布', 'ok')
      }
      setAnnModal(false)
      void client.invalidateQueries({ queryKey: ['study', userId, 'announcements', classId] })
      void client.invalidateQueries({ queryKey: ['study', userId, 'class-notices'] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败', 'error')
    } finally { setBusy(false) }
  }

  async function removeAnn(id: number) {
    if (busy || !window.confirm('确定删除这条公告？')) return
    setBusy(true)
    try {
      await studyApi.deleteAnnouncement(classId, id)
      toast('已删除公告', 'ok')
      void client.invalidateQueries({ queryKey: ['study', userId, 'announcements', classId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败', 'error')
    } finally { setBusy(false) }
  }

  async function saveCheckin() {
    if (busy) return
    setBusy(true)
    try {
      await studyApi.createCheckin(classId, {
        title: cTitle,
        description: cDesc,
        subject: cSubject,
        targetCount: Math.max(1, Number(cTarget) || 1),
      })
      toast('打卡任务已创建', 'ok')
      setCheckinModal(false)
      setCTitle('')
      setCDesc('')
      setCSubject('')
      setCTarget('10')
      setCheckinPage(1)
      void client.invalidateQueries({ queryKey: ['study', userId, 'checkins', classId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '创建失败', 'error')
    } finally { setBusy(false) }
  }

  async function doCheckin() {
    if (busy || !noteTask) return
    setBusy(true)
    try {
      await studyApi.completeCheckin(classId, noteTask.id, checkinNote)
      toast('今日打卡成功', 'ok')
      void client.invalidateQueries({ queryKey: ['study', userId, 'checkin-members', classId, noteTask.id] })
      setNoteTask(null)
      setCheckinNote('')
      void client.invalidateQueries({ queryKey: ['study', userId, 'checkins', classId] })
    } catch (error) {
      void client.invalidateQueries({ queryKey: ['study', userId, 'checkins', classId] })
      toast(error instanceof Error ? error.message : '打卡失败', 'error')
    } finally { setBusy(false) }
  }

  async function removeCheckin(id: number) {
    if (busy || !window.confirm('确定删除这个打卡任务？')) return
    setBusy(true)
    try {
      await studyApi.deleteCheckin(classId, id)
      toast('已删除打卡任务', 'ok')
      if (checkins.data?.items.length === 1 && checkinPage > 1) setCheckinPage(checkinPage - 1)
      void client.invalidateQueries({ queryKey: ['study', userId, 'checkins', classId] })
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败', 'error')
    } finally { setBusy(false) }
  }

  return (
    <div className={styles.stack}>
      <section className={`v3-card ${styles.card}`}>
        <div className={styles.sectionHead}>
          <h2>班级公告</h2>
          {manager && <button type="button" className="bh-btn bh-btn-grape" onClick={openNewAnn}>发布公告</button>}
        </div>
        {announcements.isError && <p className={styles.error} role="alert">{announcements.error.message}</p>}
        {announcements.data?.length === 0 && <div className={styles.empty}>暂无公告</div>}
        <div className={styles.stackTight}>
          {announcements.data?.map((ann) => (
            <article key={ann.id} className={styles.subCard}>
              <div className={styles.sectionHead}>
                <div className={styles.badges}>
                  {ann.pinned && <span className={styles.badge}>置顶</span>}
                  <h3>{ann.title}</h3>
                </div>
                {manager && (
                  <div className={styles.actions}>
                    <button type="button" className="bh-btn bh-btn-ghost" onClick={() => openEditAnn(ann)}>编辑</button>
                    <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void removeAnn(ann.id)}>删除</button>
                  </div>
                )}
              </div>
              <QuestionMarkdown text={ann.content} />
              <span className={styles.smallMeta}>{ann.authorName} · {studyDate(ann.createdAt)}</span>
            </article>
          ))}
        </div>
      </section>

      <div className={styles.grid2} style={{ alignItems: 'start' }}>
        <section ref={checkinTop} className={`v3-card ${styles.card}`} style={{ scrollMarginTop: 80 }}>
          <div className={styles.sectionHead}>
            <h2>每日打卡</h2>
            {manager && <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setCheckinModal(true)}>新建打卡</button>}
          </div>
          {checkins.isError && <p className={styles.error} role="alert">{checkins.error.message}</p>}
          {checkins.data?.items.length === 0 && <div className={styles.empty}>暂无打卡任务</div>}
          <div className={styles.stackTight}>
            {checkins.data?.items.map((task) => {
              const pct = Math.min(100, Math.round((task.todayProgress / Math.max(1, task.targetCount)) * 100))
              return (
                <article key={task.id} className={styles.subCard}>
                  <div className={styles.sectionHead}>
                    <h3>{task.title}</h3>
                    <div className={styles.badges}>
                      {task.subject && <span className={`${styles.badge} ${styles.badgeNeutral}`}>{task.subject}</span>}
                      {task.status !== 'active' && <span className={`${styles.badge} ${styles.badgeNeutral}`}>{task.status === 'upcoming' ? '未开始' : '已结束'}</span>}
                      {task.checkedToday && <span className={`${styles.badge} ${styles.badgeOk}`}>今日已打卡</span>}
                    </div>
                  </div>
                  <span className={styles.smallMeta}>{task.startDate} 至 {task.endDate}</span>
                  {task.description && <p className={styles.metaText} style={{ margin: 0 }}>{task.description}</p>}
                  <div className={styles.stackTight}>
                    <div className={styles.sectionHead}>
                      <span className={styles.smallMeta}>今日刷题 {task.todayProgress} / {task.targetCount} 题</span>
                      <span className={styles.smallMeta}>全班今日 {task.todayCheckinCount} / {task.memberCount} · 我已累计 {task.myTotalDays} 天</span>
                    </div>
                    <div className={styles.progressTrack}>
                      <div className={styles.progressFill} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className={styles.actions}>
                    <button type="button" disabled={task.status !== 'active'} className={task.checkedToday ? 'bh-btn bh-btn-ghost' : 'bh-btn bh-btn-grape'}
                      onClick={() => { setNoteTask(task); setCheckinNote(task.myNote) }}>
                      {task.status === 'active' ? (task.checkedToday ? '更新打卡' : '立即打卡') : '不可打卡'}
                    </button>
                    <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setMembersTask(task)}>查看名单</button>
                    {manager && <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void removeCheckin(task.id)}>删除</button>}
                  </div>
                </article>
              )
            })}
            {checkins.data && <Pagination compact label="每日打卡分页" page={checkinPage} pageCount={checkins.data.pageCount}
              onChange={(next) => { setCheckinPage(next); checkinTop.current?.scrollIntoView({ block: 'start' }) }} />}
          </div>
        </section>

        <section className={`v3-card ${styles.card}`}>
          <div className={styles.sectionHead}>
            <h2>进行中任务</h2>
            <Link to={classSectionPath(classId, 'tasks')} className="bh-btn bh-btn-ghost">全部任务</Link>
          </div>
          {openPapers.isError && <p className={styles.error} role="alert">{openPapers.error.message}</p>}
          {openPapers.data?.items.length === 0 && <div className={styles.empty}>当前没有进行中的任务</div>}
          <div className={styles.stackTight}>
            {openPapers.data?.items.slice(0, 5).map((paper) => (
              <div key={paper.id} className={styles.row}>
                <div className={styles.rowMain}>
                  <span className={styles.rowTitle}>{paper.title}</span>
                  <span className={styles.smallMeta}>
                    {paper.kind === 'exam' ? '考试' : '作业'} · 满分 {paper.totalPoints} · 截止 {studyDate(paper.dueAt)}
                  </span>
                </div>
                <Link to={classPaperPath(classId, paper.id)} className="bh-btn bh-btn-ghost">进入</Link>
              </div>
            ))}
          </div>
        </section>
      </div>

      <Modal open={annModal} title={editingAnn ? '编辑公告' : '发布公告'} onClose={() => { if (!busy) setAnnModal(false) }}
        footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setAnnModal(false)}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy || !annTitle.trim() || !annContent.trim()} onClick={() => void saveAnn()}>保存</button>
        </>}>
        <div className={styles.stackTight}>
          <label className={styles.field}>标题
            <input className="bh-input" maxLength={120} value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} />
          </label>
          <label className={styles.field}>内容（支持 Markdown）
            <textarea className="bh-input" maxLength={5000} rows={5} value={annContent} onChange={(e) => setAnnContent(e.target.value)} />
          </label>
          <label className={styles.checkRow}>
            <input type="checkbox" checked={annPinned} onChange={(e) => setAnnPinned(e.target.checked)} />
            置顶显示
          </label>
        </div>
      </Modal>

      <Modal open={checkinModal} title="新建每日打卡" onClose={() => { if (!busy) setCheckinModal(false) }}
        footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setCheckinModal(false)}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy || !cTitle.trim()} onClick={() => void saveCheckin()}>创建</button>
        </>}>
        <div className={styles.stackTight}>
          <label className={styles.field}>任务名称
            <input className="bh-input" maxLength={120} placeholder="例如：每日 10 道数据结构" value={cTitle} onChange={(e) => setCTitle(e.target.value)} />
          </label>
          <div className={styles.grid2}>
            <div className={styles.field}>指定科目
              <DropdownSelect label="指定科目" value={cSubject} items={subjectOptions} onValueChange={setCSubject} />
            </div>
            <label className={styles.field}>每日目标题量
              <input className="bh-input" type="number" min={1} max={200} value={cTarget} onChange={(e) => setCTarget(e.target.value)} />
            </label>
          </div>
          <label className={styles.field}>补充说明
            <textarea className="bh-input" maxLength={500} rows={3} value={cDesc} onChange={(e) => setCDesc(e.target.value)} />
          </label>
        </div>
      </Modal>

      <Modal open={noteTask !== null} title={noteTask ? `打卡 · ${noteTask.title}` : '打卡'}
        onClose={() => { if (!busy) setNoteTask(null) }}
        footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setNoteTask(null)}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void doCheckin()}>确认打卡</button>
        </>}>
        <label className={styles.field}>今日心得 / 备注（可选）
          <textarea className="bh-input" maxLength={300} rows={3} value={checkinNote} onChange={(e) => setCheckinNote(e.target.value)} />
        </label>
      </Modal>

      <Modal open={membersTask !== null} title={membersTask ? `打卡名单 · ${membersTask.title}` : '打卡名单'}
        onClose={() => setMembersTask(null)}
        footer={<button type="button" className="bh-btn bh-btn-ghost" onClick={() => setMembersTask(null)}>关闭</button>}>
        <div className={styles.pickerList}>
          {checkinMembers.data?.map((m) => (
            <div key={m.userId} className={styles.row}>
              <div className={styles.rowMain}>
                <span className={styles.rowTitle}>{m.username}</span>
                {m.note && <span className={styles.smallMeta}>{m.note}</span>}
              </div>
              <div className={styles.badges}>
                <span className={`${styles.badge} ${styles.badgeNeutral}`}>累计 {m.totalDays} 天</span>
                <span className={`${styles.badge} ${m.checkedToday ? styles.badgeOk : styles.badgeWarn}`}>
                  {m.checkedToday ? '今日已打' : '未打卡'}
                </span>
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  )
}
