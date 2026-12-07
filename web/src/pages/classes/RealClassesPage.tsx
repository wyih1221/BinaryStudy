import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { studyApi, roleName } from '../../api/study'
import { Modal } from '../../components/Modal'
import { Skeleton, SkeletonBlock } from '../../components/Skeleton/Skeleton'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'
import { PaperWorkspace, studyDate } from './PaperWorkspace'
import { PublishPaper } from './PublishPaper'
import styles from './Study.module.css'

export function RealClassesPage() {
  const userId = useAuth(s => s.user?.id)
  return <ClassContent key={userId} userId={userId} />
}

function ClassRowsPlaceholder() {
  return <>{[0, 1].map(index => <div className={styles.row} key={index}>
    <div className={styles.rowCopy}><SkeletonBlock width={112} height={17} /><SkeletonBlock width={148} height={14} /></div>
    <SkeletonBlock width={76} height={36} />
  </div>)}</>
}

function ClassContent({ userId }: { userId?: number }) {
  const [params, setParams] = useSearchParams()
  const classId = Number(params.get('class')) || null
  const paperId = Number(params.get('paper')) || null
  const token = params.get('invite')
  const [mine, setMine] = useState(!token)
  const [keyword, setKeyword] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [create, setCreate] = useState(false)
  const [dialogError, setDialogError] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const classes = useQuery({
    queryKey: ['study', userId, 'classes', mine, search, page],
    queryFn: () => studyApi.classes(search, mine, page), enabled: classId === null,
  })
  const detail = useQuery({
    queryKey: ['study', userId, 'class', classId],
    queryFn: () => studyApi.classDetail(classId!), enabled: classId !== null && !token,
  })
  const inbox = useQuery({
    queryKey: ['study', userId, 'invitations'], queryFn: () => studyApi.invitations(1), enabled: classId === null,
  })

  function openClass(id: number) { setParams({ class: String(id) }) }
  function openPaper(id: number) { setParams({ class: String(classId), paper: String(id) }) }

  async function act(action: () => Promise<unknown>, message: string) {
    if (busy) return
    setBusy(true)
    try {
      await action()
      void client.invalidateQueries({ queryKey: ['study', userId] })
      toast(message, 'ok')
    } catch (error) { toast(error instanceof Error ? error.message : '操作失败', 'error') }
    finally { setBusy(false) }
  }

  return <main className="v3-theme min-h-screen md:ml-[260px] v41-main">
    <div className="app-page-content">
      <header className="v3-page-head">
        <h1 className="flex items-center gap-2 v41-page-title"><PageTitleIcon route="/classes" />班级</h1>
        <div className={styles.actions}>
          {classId !== null && <button type="button" className="bh-btn bh-btn-ghost"
            onClick={() => paperId ? openClass(classId) : setParams({})}>{paperId ? '返回任务列表' : '返回班级列表'}</button>}
          {classId === null && <button type="button" className="bh-btn bh-btn-grape" onClick={() => { setDialogError(''); setCreate(true) }}>创建班级</button>}
        </div>
      </header>

      {classId !== null && token && <section className={styles.card}>
        <h2>班级邀请链接</h2>
        <p>提交入班申请后，由班级管理员审批。</p>
        <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void act(async () => {
          const result = await studyApi.join(classId, token)
          if (result.status === 'member') openClass(classId)
          else setParams({})
        }, '入班申请已处理')}>申请加入班级</button>
      </section>}

      {classId === null && <div className={styles.stack}>
        {inbox.data && inbox.data.items.length > 0 && <section className={styles.card}>
          <h2>入班邀请</h2>
          {inbox.data.items.map(item => <div className={styles.row} key={item.id}>
            <span>{item.className} · {item.invitedBy} 邀请</span><div className={styles.actions}>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => void act(() => studyApi.respond(item.id, false), '已拒绝邀请')}>拒绝</button>
              <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void act(() => studyApi.respond(item.id, true), '已加入班级')}>接受</button>
            </div>
          </div>)}
        </section>}
        <section className={styles.card} aria-label="班级列表">
          <div className={styles.actions}>
            <button type="button" aria-pressed={mine} className={'bh-btn ' + (mine ? 'bh-btn-grape' : 'bh-btn-ghost')} onClick={() => { setMine(true);setPage(1) }}>我的班级</button>
            <button type="button" aria-pressed={!mine} className={'bh-btn ' + (!mine ? 'bh-btn-grape' : 'bh-btn-ghost')} onClick={() => { setMine(false);setPage(1) }}>班级大厅</button>
          </div>
          <form className={styles.actions} onSubmit={e => {e.preventDefault(); setSearch(keyword.trim());setPage(1)}}>
            <input className="bh-input" aria-label="搜索班级" placeholder="搜索班级名称" maxLength={100} value={keyword} onChange={e => setKeyword(e.target.value)} />
            <button type="submit" className="bh-btn bh-btn-ghost">搜索</button>
          </form>
          <Skeleton pending={classes.isPending} label="正在读取班级" placeholder={<ClassRowsPlaceholder />}>
          {classes.isError && <p role="alert">{classes.error.message}</p>}
          {classes.data?.items.length === 0 && <p>{mine ? '还没有加入班级。可以创建班级，或在大厅发起申请。' : '没有找到班级。'}</p>}
          {classes.data?.items.map(item => <article key={item.id} className={styles.row} data-reveal>
            <div><strong>{item.name}</strong><p>{item.description || roleName[item.role]} · {item.memberCount} 人</p></div>
            {item.role ? <button type="button" className="bh-btn bh-btn-ghost" onClick={() => openClass(item.id)}>进入班级</button>
              : <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => void act(() => studyApi.join(item.id), '已提交入班申请')}>申请加入</button>}
          </article>)}
          {(page > 1 || classes.data?.hasMore) && <div className={styles.actions}>
            <button type="button" className="bh-btn bh-btn-ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
            <span>第 {page} 页</span>
            <button type="button" className="bh-btn bh-btn-ghost" disabled={!classes.data?.hasMore} onClick={() => setPage(page + 1)}>下一页</button>
          </div>}
          </Skeleton>
        </section>
      </div>}
      {classId !== null && !token && <Skeleton pending={detail.isPending} label="正在读取班级" placeholder={
        <section className={styles.card}><div className={styles.sectionHead}><div className={styles.rowCopy}>
          <SkeletonBlock width={145} height={24} /><SkeletonBlock width={82} />
        </div></div></section>
      }>
      {detail.isError && <p role="alert">{detail.error.message}</p>}
      {detail.data && (paperId
        ? <PaperWorkspace key={paperId} paperId={paperId} manager={detail.data.role !== 'member'} />
        : <ClassWorkspace key={classId} data={detail.data} userId={userId} openPaper={openPaper}
          act={act} busy={busy} onLeave={() => setParams({})} />)}
      </Skeleton>}

      {create && <Modal open title="创建班级" onClose={() => { if (!busy) setCreate(false) }} footer={<>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setCreate(false)}>取消</button>
        <button type="submit" form="study-create" className="bh-btn bh-btn-grape" disabled={busy}>创建</button>
      </>}>
        <form id="study-create" className={styles.stack} onSubmit={async e => {
          e.preventDefault(); if (busy) return
          setBusy(true);setDialogError('')
          try {
            const item = await studyApi.createClass(name.trim(), description.trim())
            setCreate(false);setName('');setDescription('');openClass(item.id)
            void client.invalidateQueries({queryKey:['study',userId]})
          } catch (error) { setDialogError(error instanceof Error ? error.message : '创建失败') }
          finally {setBusy(false)}
        }}>
          <label className={styles.field}>班级名称<input className="bh-input" required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label>
          <label className={styles.field}>班级简介<textarea className="bh-input" rows={3} maxLength={500} value={description} onChange={e => setDescription(e.target.value)} /></label>
          {dialogError && <p role="alert">{dialogError}</p>}
        </form>
      </Modal>}
    </div>
  </main>
}

function ClassWorkspace({ data, userId, openPaper, act, busy, onLeave }: {
  data: Awaited<ReturnType<typeof studyApi.classDetail>>; userId?: number; openPaper: (id: number) => void
  act: (action: () => Promise<unknown>, message: string) => Promise<void>; busy: boolean; onLeave: () => void
}) {
  const manager = data.role === 'owner' || data.role === 'assistant'
  const [publish, setPublish] = useState(false)
  const [roster, setRoster] = useState(false)
  const [page, setPage] = useState(1)
  const [invite, setInvite] = useState('')
  const [inviteLink, setInviteLink] = useState('')
  const [remove, setRemove] = useState<{ id: number; username: string } | null>(null)
  const client = useQueryClient()
  const papers = useQuery({ queryKey: ['study', userId, 'papers', data.id, page], queryFn: () => studyApi.papers(data.id, page) })
  const requests = useQuery({ queryKey: ['study', userId, 'requests', data.id], queryFn: () => studyApi.requests(data.id), enabled: manager && roster })

  return <div className={styles.stack}>
    <section className={styles.card}>
      <div className={styles.sectionHead}><div><h2>{data.name}</h2><p>{roleName[data.role]} · {data.members.length} 人</p></div>
        <div className={styles.actions}>
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setRoster(!roster)}>{roster ? '收起成员' : '查看成员'}</button>
          {manager && <button type="button" className="bh-btn bh-btn-grape" onClick={() => setPublish(true)}>布置作业或考试</button>}
        </div>
      </div>
      {data.description && <p>{data.description}</p>}
    </section>
    {roster && <section className={styles.card}>
      <h2>成员与申请</h2>
      {manager && <>
        <form className={styles.actions} onSubmit={e => { e.preventDefault(); const target = invite.trim(); if (!target) return; void act(async () => {
          await studyApi.invite(data.id, /^\d+$/.test(target) ? { userId: Number(target) } : { username: target })
          setInvite('')
        }, '邀请已发送') }}>
          <input className="bh-input" value={invite} onChange={e => setInvite(e.target.value)} aria-label="受邀用户名或 ID" placeholder="用户名或 ID" required />
          <button type="submit" className="bh-btn bh-btn-ghost" disabled={busy}>直接邀请</button>
        </form>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => void act(async () => {
          const result = await studyApi.link(data.id)
          const url = new URL('/classes', location.origin)
          url.search = new URLSearchParams({ class: String(data.id), invite: result.token }).toString()
          setInviteLink(url.href)
        }, '邀请链接已生成')}>生成邀请链接</button>
        {inviteLink && <input className="bh-input" readOnly value={inviteLink} aria-label="可复制的班级邀请链接" onFocus={e => e.target.select()} />}
        {requests.isError && <p role="alert">{requests.error.message}</p>}
        {requests.data?.map(item => <div className={styles.row} key={item.id}>
          <span>{item.username} · 等待审批</span><div className={styles.actions}>
            <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => void act(() => studyApi.approve(data.id, item.id, false), '已拒绝申请')}>拒绝申请</button>
            <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void act(() => studyApi.approve(data.id, item.id, true), '已通过申请')}>同意入班</button>
          </div>
        </div>)}
      </>}
      {data.members.map(member => <div key={member.id} className={styles.row}>
        <span>{member.username} · {roleName[member.role]}</span><div className={styles.actions}>
          {data.role === 'owner' && member.role !== 'owner' && <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => void act(
            () => studyApi.changeRole(data.id, member.id, member.role === 'assistant' ? 'member' : 'assistant'), '角色已更新')}>
            {member.role === 'assistant' ? '取消助教' : '设为助教'}
          </button>}
          {member.role !== 'owner' && (manager || member.id === userId) && <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setRemove(member)}>
            {member.id === userId ? '退出班级' : '移除成员'}
          </button>}
        </div>
      </div>)}
    </section>}
    <section className={styles.card} aria-label="作业与考试">
      <h2>作业与考试</h2>
      <Skeleton pending={papers.isPending} label="正在读取任务" placeholder={<ClassRowsPlaceholder />}>
      {papers.isError && <p role="alert">{papers.error.message}</p>}
      {papers.data?.items.length === 0 && <p>还没有发布任务。</p>}
      {papers.data?.items.map(item => <article key={item.id} className={styles.row} data-reveal>
        <div><strong>{item.title}</strong><p>{item.kind === 'exam' ? '考试' : '作业'} · 截止 {studyDate(item.dueAt)} · 满分 {item.totalPoints}</p></div>
        <button className="bh-btn bh-btn-ghost" type="button" onClick={() => openPaper(item.id)}>{manager ? '提交与批改' : '打开任务'}</button>
      </article>)}
      {(page > 1 || papers.data?.hasMore) && <div className={styles.actions}>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
        <span>第 {page} 页</span>
        <button type="button" className="bh-btn bh-btn-ghost" disabled={!papers.data?.hasMore} onClick={() => setPage(page + 1)}>下一页</button>
      </div>}
      </Skeleton>
    </section>
    {publish && <PublishPaper classId={data.id} onClose={() => setPublish(false)} onPublish={paper => {
      setPublish(false)
      void client.invalidateQueries({ queryKey: ['study', userId, 'papers', data.id] })
      toast('任务已发布', 'ok')
      openPaper(paper.id)
    }} />}
    {remove && <Modal open title={remove.id === userId ? '确认退班' : '确认移除成员'} onClose={() => { if (!busy) setRemove(null) }} footer={<>
      <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setRemove(null)}>取消</button>
      <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void act(async () => {
        await studyApi.removeMember(data.id, remove.id)
        setRemove(null)
        if (remove.id === userId) onLeave()
      }, '班级成员已更新')}>确认</button>
    </>}><p>{remove.username} 将无法打开这个班级的新任务。</p></Modal>}
  </div>
}
