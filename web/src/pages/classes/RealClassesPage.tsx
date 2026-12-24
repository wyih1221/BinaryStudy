import { DropdownSelect } from '../../components/DropdownSelect'
import { SearchInput } from '../../components/SearchInput'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { useReveal } from '../../lib/useReveal'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { matchPath, Navigate, useLocation, useMatch, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { classPaperPath, classPath, classesLobbyPath, classesMinePath, classSectionPath, withSearch, type ClassSection } from '../../lib/studyRoutes'
import { studyApi, roleName, type Paper, type PaperStatus } from '../../api/study'
import { Modal } from '../../components/Modal'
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

function copyText(value: string, successMessage: string) {
  const task = navigator.clipboard?.writeText(value)
  if (task) {
    task.then(() => toast(successMessage, 'ok')).catch(() => toast('复制失败，请手动复制', 'error'))
  } else {
    toast('当前浏览器不支持自动复制，请手动复制', 'error')
  }
}

function ClassContent({ userId }: { userId?: number }) {
  const contentRef = useReveal()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { classId: routeClassId, paperId: routePaperId } = useParams()
  const [params] = useSearchParams()
  const classId = Number(routeClassId) || null
  const paperId = Number(routePaperId) || null
  const token = params.get('invite')
  const sectionName = pathname.replace(/\/$/, '').split('/').pop()
  const section = sectionName === 'members' || sectionName === 'requests' ? sectionName : 'tasks'
  const mine = !useMatch(classesLobbyPath)
  const [keyword, setKeyword] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [create, setCreate] = useState(false)
  const [joinOpen, setJoinOpen] = useState(false)
  const [joinLink, setJoinLink] = useState('')
  const [joinError, setJoinError] = useState('')
  const [pendingInvite, setPendingInvite] = useState<string>()
  const [dialogError, setDialogError] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const classes = useQuery({
    queryKey: ['study', userId, 'classes', mine, search, page],
    queryFn: () => studyApi.classes(search, mine, page),
    enabled: classId === null,
  })
  const detail = useQuery({
    queryKey: ['study', userId, 'class', classId],
    queryFn: () => studyApi.classDetail(classId!),
    enabled: classId !== null && !token,
  })
  const paper = useQuery({
    queryKey: ['study', userId, 'paper', paperId],
    queryFn: () => studyApi.paper(paperId!),
    enabled: paperId !== null && Boolean(detail.data) && !token,
  })
  const pageTitle = paperId !== null
    ? (paper.data && paper.data.classId === classId ? paper.data.title : '班级试卷')
    : detail.data?.name ?? (classId === null ? (mine ? '我的班级' : '班级大厅') : '班级')
  const inbox = useQuery({
    queryKey: ['study', userId, 'invitations'],
    queryFn: () => studyApi.invitations(1),
    enabled: classId === null,
  })

  function openClass(id: number) { navigate(classSectionPath(id, 'tasks')) }

  function openClassList(path: string) {
    if (pathname === path) return
    setKeyword('')
    setSearch('')
    setPage(1)
    navigate(withSearch(path, params))
  }
  function openPaper(id: number) {
    if (classId !== null) navigate(classPaperPath(classId, id))
  }

  async function act(action: () => Promise<unknown>, message?: string) {
    if (busy) return
    setBusy(true)
    try {
      await action()
      void client.invalidateQueries({ queryKey: ['study', userId] })
      if (message) toast(message, 'ok')
    } catch (error) { toast(error instanceof Error ? error.message : '操作失败', 'error') }
    finally { setBusy(false) }
  }

  function openJoinDialog() {
    setJoinLink('')
    setJoinError('')
    setJoinOpen(true)
  }

  function openInviteLink() {
    let url: URL | undefined
    try { url = new URL(joinLink.trim(), window.location.origin) } catch { /* 由下方统一提示格式错误。 */ }
    const match = url && matchPath('/classes/:classId', url.pathname)
    const id = Number(match?.params.classId)
    const invite = url?.searchParams.get('invite')?.trim()
    if (!url || url.origin !== window.location.origin || !Number.isSafeInteger(id) || id < 1 || !invite) {
      setJoinError('请粘贴有效的二进制书房班级邀请链接。')
      return
    }
    setJoinOpen(false)
    navigate(withSearch(classPath(id), new URLSearchParams({ invite })))
  }

  async function requestMembership(id: number, invite?: string) {
    const result = await studyApi.join(id, invite)
    if (result.status === 'member') {
      openClass(id)
      return
    }
    if (invite) setPendingInvite(invite)
    toast('已提交入班申请，等待管理员审批', 'ok')
  }

  if (classId !== null && section === 'requests' && detail.data && detail.data.role !== 'owner' && detail.data.role !== 'assistant') {
    return <Navigate to={withSearch(classSectionPath(classId, 'tasks'), params)} replace />
  }

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ backgroundColor: 'var(--color-bg)' }}>
      <div ref={contentRef} className="app-page-content">
        <header className="v3-page-head">
          <h1 className="flex min-w-0 items-center gap-2 v41-page-title">
            <PageTitleIcon route="/classes" />
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{pageTitle}</span>
          </h1>
          <div className={styles.actions}>
            {classId !== null && (
              <button
                type="button"
                className="bh-btn bh-btn-ghost"
                onClick={() => (paperId ? openClass(classId) : navigate(classesMinePath))}
              >
                {paperId ? '‹ 返回任务列表' : '‹ 返回班级列表'}
              </button>
            )}
            {classId === null && (
              <>
                <button type="button" className="bh-btn bh-btn-ghost" onClick={openJoinDialog}>加入班级</button>
                <button type="button" className="bh-btn bh-btn-grape" onClick={() => { setDialogError(''); setCreate(true) }}>创建班级</button>
              </>
            )}
          </div>
        </header>

        {classId !== null && token && (
          <section className={`v3-card ${styles.card}`}>
            <h2>{pendingInvite === token ? '已提交入班申请' : '加入班级'}</h2>
            <p>{pendingInvite === token ? '等待管理员审批。通过后，班级会出现在「我的班级」。' : '通过邀请链接申请加入，管理员审批后即可进入班级。'}</p>
            {pendingInvite === token ? <div className={styles.actions}>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => navigate(classesMinePath)}>查看我的班级</button>
            </div> : <div className={styles.actions}>
              <button
                type="button"
                className="bh-btn bh-btn-grape"
                disabled={busy}
                onClick={() => void act(() => requestMembership(classId, token))}
              >
                申请加入班级
              </button>
            </div>}
          </section>
        )}

        {classId === null && (
          <div className={styles.stack}>
            {inbox.data && inbox.data.items.length > 0 && (
              <section className={`v3-card ${styles.inviteNotice}`} aria-label="入班邀请">
                <div className={styles.sectionHead}>
                  <h2>入班邀请</h2>
                  <span className={styles.badge}>{inbox.data.items.length} 条待处理</span>
                </div>
                {inbox.data.items.map(item => (
                  <div className={styles.row} key={item.id}>
                    <span><strong>{item.className}</strong> · {item.invitedBy} 邀请你加入</span>
                    <div className={styles.actions}>
                      <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => void act(() => studyApi.respond(item.id, false), '已拒绝邀请')}>拒绝</button>
                      <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void act(async () => {
                        await studyApi.respond(item.id, true)
                        openClass(item.classId)
                      }, '已加入班级')}>接受并进入</button>
                    </div>
                  </div>
                ))}
              </section>
            )}

            <section className={styles.classList} aria-label="班级列表">
              <div className={`v3-card ${styles.toolbarCard}`}>
                <SegmentedSlider variant="gray" className={styles.segmented} role="group" aria-label="班级范围">
                  <button
                    type="button"
                    aria-pressed={mine}
                    className={styles.segmentedBtn}
                    onClick={() => openClassList(classesMinePath)}
                  >
                    我的班级
                  </button>
                  <button
                    type="button"
                    aria-pressed={!mine}
                    className={styles.segmentedBtn}
                    onClick={() => openClassList(classesLobbyPath)}
                  >
                    班级大厅
                  </button>
                </SegmentedSlider>

                <form
                  className={styles.classSearch}
                  onSubmit={e => { e.preventDefault(); setSearch(keyword.trim()); setPage(1) }}
                >
                  <SearchInput className={styles.classSearchField}
                    aria-label="搜索班级"
                    placeholder="搜索班级名称…"
                    maxLength={100}
                    value={keyword}
                    onChange={e => setKeyword(e.target.value)}
                    onClear={() => { setKeyword(''); setSearch(''); setPage(1) }}
                  />
                  <button type="submit" className="bh-btn bh-btn-ghost">搜索</button>
                </form>
              </div>

              {classes.isPending && <p role="status" className={styles.emptyTitle}>正在加载班级…</p>}
              {classes.isError && <p role="alert" className={styles.error}>{classes.error.message}</p>}

              {classes.data?.items.length === 0 && (
                <div className={`v3-card ${styles.emptyState}`}>
                  <div className={styles.emptyIcon} aria-hidden="true">🏫</div>
                  <p className={styles.emptyTitle}>{search ? '没有匹配的班级' : mine ? '还没有加入任何班级' : '暂无班级'}</p>
                  <div className={styles.actions}>
                    {search ? (
                      <button type="button" className="bh-btn bh-btn-ghost" onClick={() => { setKeyword(''); setSearch(''); setPage(1) }}>清空搜索</button>
                    ) : mine && (
                      <button
                        type="button"
                        className="bh-btn bh-btn-ghost"
                        onClick={() => openClassList(classesLobbyPath)}
                      >
                        浏览班级大厅
                      </button>
                    )}
                  </div>
                </div>
              )}

              {classes.data && classes.data.items.length > 0 && (
                <div className={styles.classGrid} data-reveal="split">
                  {classes.data.items.map(item => (
                    <article key={item.id} className={`v3-card ${styles.classTile}`}>
                      <div className={styles.tileCover} data-accent={item.id % 3}>
                        <span className={styles.monogram} aria-hidden="true">
                          {Array.from(item.name.trim())[0] || '班'}
                        </span>
                        {item.role
                          ? <span className={`${styles.badge} ${styles.badgeAccent}`}>{roleName[item.role]}</span>
                          : <span className={styles.badge}>公开班级</span>}
                      </div>
                      <div className={styles.tileBody}>
                        <h2>{item.name}</h2>
                        <p className={styles.tileDesc}>{item.description || '暂无班级简介'}</p>
                        <div className={styles.tileFoot}>
                          <span className={styles.memberChip}>👥 {item.memberCount} 人</span>
                          {item.role ? (
                            <button type="button" className="bh-btn bh-btn-grape" onClick={() => openClass(item.id)}>
                              进入班级 ›
                            </button>
                          ) : item.joinPending ? <span className={styles.badge}>待审批</span> : (
                            <button
                              type="button"
                              className="bh-btn bh-btn-ghost"
                              disabled={busy}
                              onClick={() => void act(() => requestMembership(item.id))}
                            >
                              申请加入
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              {(page > 1 || classes.data?.hasMore) && (
                <div className={styles.paginationRow}>
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
                  <span className={styles.paginationLabel}>第 {page} 页</span>
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={!classes.data?.hasMore} onClick={() => setPage(page + 1)}>下一页</button>
                </div>
              )}
            </section>
          </div>
        )}

        {classId !== null && !token && detail.isError && <p role="alert" className={styles.error}>{detail.error.message}</p>}
        {classId !== null && !token && detail.data && (
          paperId
            ? <PaperWorkspace key={paperId} classId={classId} paperId={paperId} manager={detail.data.role !== 'member'} />
            : (
              <ClassWorkspace
                key={classId}
                data={detail.data}
                userId={userId}
                openPaper={openPaper}
                section={section}
                onSection={(tab) => {
                  if (tab !== section) navigate(withSearch(classSectionPath(classId, tab), params))
                }}
                act={act}
                busy={busy}
                onLeave={() => navigate(classesMinePath)}
              />
            )
        )}

        {joinOpen && (
          <Modal open compact title="加入班级" onClose={() => setJoinOpen(false)} footer={<>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => {
              setJoinOpen(false)
              openClassList(classesLobbyPath)
            }}>浏览班级大厅</button>
            <button type="submit" form="study-join-link" className="bh-btn bh-btn-grape" disabled={!joinLink.trim()}>查看邀请</button>
          </>}>
            <form id="study-join-link" className={styles.stack} onSubmit={event => { event.preventDefault(); openInviteLink() }}>
              <label className={styles.field}>邀请链接
                <input className="bh-input" value={joinLink} placeholder="粘贴班级邀请链接"
                  autoComplete="off" aria-invalid={Boolean(joinError)} onChange={event => { setJoinLink(event.target.value); setJoinError('') }} />
              </label>
              {joinError && <p role="alert" className={styles.error}>{joinError}</p>}
            </form>
          </Modal>
        )}

        {create && (
          <Modal
            open
            disablePointerDismissal
            title="创建班级"
            onClose={() => { if (!busy) setCreate(false) }}
            footer={
              <>
                <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setCreate(false)}>取消</button>
                <button type="submit" form="study-create" className="bh-btn bh-btn-grape" disabled={busy}>创建</button>
              </>
            }
          >
            <form
              id="study-create"
              className={styles.stack}
              onSubmit={async e => {
                e.preventDefault()
                if (busy) return
                setBusy(true)
                setDialogError('')
                try {
                  const item = await studyApi.createClass(name.trim(), description.trim())
                  setCreate(false)
                  setName('')
                  setDescription('')
                  openClass(item.id)
                  void client.invalidateQueries({ queryKey: ['study', userId] })
                } catch (error) {
                  setDialogError(error instanceof Error ? error.message : '创建失败')
                } finally {
                  setBusy(false)
                }
              }}
            >
              <label className={styles.field}>
                班级名称
                <input className="bh-input" required maxLength={100} placeholder="如：2026 考研 408 冲刺班" value={name} onChange={e => setName(e.target.value)} />
              </label>
              <label className={styles.field}>
                班级简介
                <textarea className="bh-input" rows={3} maxLength={500} placeholder="介绍一下班级学习目标或课程安排" value={description} onChange={e => setDescription(e.target.value)} />
              </label>
              {dialogError && <p role="alert" className={styles.error}>{dialogError}</p>}
            </form>
          </Modal>
        )}
      </div>
    </main>
  )
}

const classSections: { id: ClassSection; label: string }[] = [
  { id: 'tasks', label: '作业与考试' },
  { id: 'members', label: '班级成员' },
  { id: 'requests', label: '入班申请' },
]

const taskKinds = [{ value: '', label: '全部' }, { value: 'homework', label: '作业' }, { value: 'exam', label: '考试' }] as const

function ClassWorkspace({ data, userId, openPaper, act, busy, onLeave, section, onSection }: {
  data: Awaited<ReturnType<typeof studyApi.classDetail>>
  userId?: number
  openPaper: (id: number) => void
  act: (action: () => Promise<unknown>, message: string) => Promise<void>
  busy: boolean
  onLeave: () => void
  section: ClassSection
  onSection: (section: ClassSection) => void
}) {
  const manager = data.role === 'owner' || data.role === 'assistant'
  const [publish, setPublish] = useState(false)
  const [kind, setKind] = useState<Paper['kind'] | ''>('')
  const [status, setStatus] = useState<PaperStatus>('')
  const [page, setPage] = useState(1)
  const [invite, setInvite] = useState('')
  const [inviteBy, setInviteBy] = useState('username')
  const [inviteLink, setInviteLink] = useState('')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteMode, setInviteMode] = useState<'link' | 'account'>('link')
  const [remove, setRemove] = useState<{ id: number; username: string } | null>(null)
  const client = useQueryClient()
  const activeSection = section === 'requests' && !manager ? 'tasks' : section
  const papers = useQuery({
    queryKey: ['study', userId, 'papers', data.id, page, kind, status],
    queryFn: () => studyApi.papers(data.id, page, kind, status),
    enabled: activeSection === 'tasks',
  })
  const requests = useQuery({
    queryKey: ['study', userId, 'requests', data.id],
    queryFn: () => studyApi.requests(data.id),
    enabled: manager && activeSection === 'requests',
  })

  return (
    <div className={styles.stack}>
      <section className={`v3-card ${styles.classBanner}`} data-accent={data.id % 3} aria-label="班级信息">
        <div className={styles.bannerTop}>
          <div className={styles.bannerIdentity}>
            <span className={styles.bannerMonogram} aria-hidden="true">
              {Array.from(data.name.trim())[0] || '班'}
            </span>
            <div className={styles.bannerTitleWrap}>
              <div className={styles.bannerMeta}>
                <span className={`${styles.badge} ${styles.badgeAccent}`}>{roleName[data.role]}</span>
                <span className={styles.badge}>{data.memberCount} 人</span>
              </div>
              {data.description && <p className={styles.bannerDesc}>{data.description}</p>}
            </div>
          </div>
          <div className={styles.actions}>
            {manager && (
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setInviteOpen(true)}>
                邀请成员
              </button>
            )}
          </div>
        </div>
      </section>

      <nav className={`v3-card ${styles.workspaceTabs}`} aria-label="班级功能">
        <SegmentedSlider variant="gray" className={styles.segmented}>
        {classSections
          .filter(tab => tab.id !== 'requests' || manager)
          .map(tab => (
            <button
              type="button"
              key={tab.id}
              className={styles.segmentedBtn}
              aria-pressed={tab.id === activeSection}
              aria-current={tab.id === activeSection ? 'page' : undefined}
              onClick={() => onSection(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </SegmentedSlider>
      </nav>

      {manager && inviteOpen && (
        <Modal open compact title="邀请成员" onClose={() => { if (!busy) setInviteOpen(false) }}>
          <div className={styles.stack}>
            <SegmentedSlider variant="gray" className={styles.segmented} role="group" aria-label="邀请方式">
              <button type="button" aria-pressed={inviteMode === 'link'} onClick={() => setInviteMode('link')}>邀请链接</button>
              <button type="button" aria-pressed={inviteMode === 'account'} onClick={() => setInviteMode('account')}>直接邀请</button>
            </SegmentedSlider>
            {inviteMode === 'account' ? (
              <form
                className={`${styles.actions} ${styles.inviteForm}`}
                onSubmit={e => {
                  e.preventDefault()
                  const target = invite.trim()
                  if (!target) return
                  void act(async () => {
                    const targetId = Number(target)
                    if (inviteBy === 'userId' && (!Number.isSafeInteger(targetId) || targetId < 1)) {
                      throw new Error('请输入有效的用户 ID')
                    }
                    await studyApi.invite(
                      data.id,
                      inviteBy === 'userId' ? { userId: targetId } : inviteBy === 'email' ? { email: target } : { username: target },
                    )
                    setInvite('')
                  }, '邀请已发送')
                }}
              >
                <DropdownSelect label="邀请方式" className="w-full" value={inviteBy}
                  items={[{ value: "username", label: "用户名" }, { value: "userId", label: "用户 ID" }, { value: "email", label: "邮箱" }]}
                  onValueChange={(nextValue) => { setInviteBy(nextValue); setInvite('') }} />
                <input
                  className="bh-input"
                  value={invite}
                  onChange={e => setInvite(e.target.value)}
                  aria-label="受邀账号"
                  placeholder={inviteBy === 'userId' ? '输入用户 ID' : inviteBy === 'email' ? '输入注册邮箱' : '输入用户名'}
                  inputMode={inviteBy === 'userId' ? 'numeric' : inviteBy === 'email' ? 'email' : 'text'}
                  pattern={inviteBy === 'userId' ? '[0-9]+' : undefined}
                  required
                />
                <button type="submit" className="bh-btn bh-btn-grape" disabled={busy}>发送邀请</button>
              </form>
            ) : inviteLink ? (
              <div className={styles.inviteLinkRow}>
                <input className="bh-input" readOnly value={inviteLink} aria-label="班级邀请链接" onFocus={e => e.target.select()} />
                <button type="button" className="bh-btn bh-btn-grape" onClick={() => copyText(inviteLink, '邀请链接已复制')}>
                  复制链接
                </button>
              </div>
            ) : <div className={styles.actions}>
                <button
                  type="button"
                  className="bh-btn bh-btn-grape"
                  disabled={busy}
                  onClick={() => void act(async () => {
                    const result = await studyApi.link(data.id)
                    const url = new URL(classPath(data.id), location.origin)
                    url.search = new URLSearchParams({ invite: result.token }).toString()
                    setInviteLink(url.href)
                  }, '邀请链接已生成')}
                >
                  生成邀请链接
                </button>
            </div>}
          </div>
        </Modal>
      )}

      {activeSection === 'members' && (
        <section className={`v3-card ${styles.card}`}>
          <div className={styles.sectionHead}>
            <h2>班级成员</h2>
            <span className={styles.badge}>共 {data.members.length} 人</span>
          </div>

          {data.members.map(member => (
            <div key={member.id} className={styles.row}>
              <div className={styles.memberInfo}>
                <span className={styles.memberAvatar} aria-hidden="true">
                  {Array.from(member.username.trim())[0] || '友'}
                </span>
                <span className={styles.memberName}>{member.username}</span>
                <span className={styles.badge}>{roleName[member.role]}</span>
              </div>
              <div className={styles.actions}>
                {data.role === 'owner' && member.role !== 'owner' && (
                  <button
                    type="button"
                    className="bh-btn bh-btn-ghost"
                    disabled={busy}
                    onClick={() => void act(
                      () => studyApi.changeRole(data.id, member.id, member.role === 'assistant' ? 'member' : 'assistant'),
                      '角色已更新',
                    )}
                  >
                    {member.role === 'assistant' ? '取消助教' : '设为助教'}
                  </button>
                )}
                {member.role !== 'owner' && (manager || member.id === userId) && (
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setRemove(member)}>
                    {member.id === userId ? '退出班级' : '移除成员'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </section>
      )}

      {activeSection === 'requests' && (
        <section className={`v3-card ${styles.card}`} aria-label="入班申请">
          <div className={styles.sectionHead}>
            <h2>入班申请</h2>
            {requests.data && <span className={styles.badge}>{requests.data.length} 条</span>}
          </div>
          {requests.isError && <p role="alert" className={styles.error}>{requests.error.message}</p>}
          {requests.data?.length === 0 && <p>暂无待审批申请。</p>}
          {requests.data?.map(item => (
            <div className={styles.row} key={item.id}>
              <div className={styles.memberInfo}>
                <span className={styles.memberAvatar} aria-hidden="true">
                  {Array.from(item.username.trim())[0] || '申'}
                </span>
                <strong className={styles.memberName}>{item.username}</strong>
              </div>
              <div className={styles.actions}>
                <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => void act(() => studyApi.approve(data.id, item.id, false), '已拒绝申请')}>拒绝申请</button>
                <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => void act(() => studyApi.approve(data.id, item.id, true), '已通过申请')}>同意入班</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {activeSection === 'tasks' && (
        <section className={`v3-card ${styles.card}`} aria-label="作业与考试">
          <div className={styles.sectionHead} data-reveal="item">
            <h2>作业与考试</h2>
            {manager && <button type="button" className="bh-btn bh-btn-grape" onClick={() => setPublish(true)}>布置作业或考试</button>}
          </div>
          <div className={styles.sectionHead}>
            <SegmentedSlider variant="gray" className={styles.segmented} role="group" aria-label="任务类型">
              {taskKinds.map(({ value, label }) => <button key={value} type="button" aria-pressed={kind === value}
                onClick={() => { setKind(value); setPage(1) }}>{label}</button>)}
            </SegmentedSlider>
              <DropdownSelect label="截止状态" value={status || 'all'}
                items={[{ value: 'all', label: '全部状态' }, { value: 'open', label: '未截止' }, { value: 'closed', label: '已截止' }]}
                onValueChange={(value) => { setStatus(value === 'open' || value === 'closed' ? value : ''); setPage(1) }} />
          </div>

          {papers.isError && <p role="alert" className={styles.error}>{papers.error.message}</p>}
          {papers.data?.items.length === 0 && (
            <div className={styles.emptyState}>
              <div className={styles.emptyIcon} aria-hidden="true">📝</div>
              <p className={styles.emptyTitle}>{kind || status ? '没有符合筛选条件的任务' : '还没有发布作业或考试'}</p>
              {(kind || status) && <button type="button" className="bh-btn bh-btn-ghost" onClick={() => {
                setKind(''); setStatus(''); setPage(1)
              }}>清除筛选</button>}
            </div>
          )}

          {papers.data && papers.data.items.length > 0 && (
            <div className={styles.taskList} data-reveal="split">
              {papers.data.items.map(item => {
                const isOpen = Date.parse(item.dueAt) > Date.now()
                return (
                  <article key={item.id} className={styles.taskRow}>
                    <div className={styles.taskMain}>
                      <span className={`${styles.taskKindBadge} ${item.kind === 'exam' ? styles.taskKindExam : styles.taskKindHomework}`}>
                        {item.kind === 'exam' ? '考试' : '作业'}
                      </span>
                      <div className={styles.taskInfo}>
                        <div className={styles.taskTitleRow}>
                          <strong className={styles.taskTitleText}>{item.title}</strong>
                          <span className={isOpen ? styles.taskStatusOpen : styles.taskStatusClosed}>
                            {isOpen ? '进行中' : '已截止'}
                          </span>
                        </div>
                        <p className={styles.taskMeta}>
                          {isOpen ? '截止' : '已截止'} {studyDate(item.dueAt)} · 满分 {item.totalPoints} 分
                        </p>
                      </div>
                    </div>
                    <button className="bh-btn bh-btn-ghost" type="button" onClick={() => openPaper(item.id)}>
                      {manager ? '提交与批改' : '打开任务'}
                    </button>
                  </article>
                )
              })}
            </div>
          )}

          {(page > 1 || papers.data?.hasMore) && (
            <div className={styles.paginationRow}>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
              <span className={styles.paginationLabel}>第 {page} 页</span>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={!papers.data?.hasMore} onClick={() => setPage(page + 1)}>下一页</button>
            </div>
          )}
        </section>
      )}

      {publish && (
        <PublishPaper
          classId={data.id}
          onClose={() => setPublish(false)}
          onPublish={paper => {
            setPublish(false)
            void client.invalidateQueries({ queryKey: ['study', userId, 'papers', data.id] })
            toast('任务已发布', 'ok')
            openPaper(paper.id)
          }}
        />
      )}

      {remove && (
        <Modal
          open
          title={remove.id === userId ? '确认退班' : '确认移除成员'}
          onClose={() => { if (!busy) setRemove(null) }}
          footer={
            <>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setRemove(null)}>取消</button>
              <button
                type="button"
                className="bh-btn bh-btn-grape"
                disabled={busy}
                onClick={() => void act(async () => {
                  await studyApi.removeMember(data.id, remove.id)
                  setRemove(null)
                  if (remove.id === userId) onLeave()
                }, '班级成员已更新')}
              >
                确认
              </button>
            </>
          }
        >
          <p>{remove.username} 将无法打开这个班级的新任务。</p>
        </Modal>
      )}
    </div>
  )
}
