import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { matchPath, Navigate, useLocation, useMatch, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { roleName, studyApi, type Paper, type PaperStatus } from '../../api/study'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Modal } from '../../components/Modal'
import toolbar from '../../components/ListToolbar.module.css'
import { SearchInput } from '../../components/SearchInput'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import { useReveal } from '../../lib/useReveal'
import { toast } from '../../lib/toast'
import { classPaperPath, classPath, classesLobbyPath, classesMinePath, classSectionPath, withSearch, type ClassSection } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'
import { ClassDiscussionsTab } from './ClassDiscussionsTab'
import { ClassMembersTab, InviteQRCanvas } from './ClassMembersTab'
import { ClassOverviewTab } from './ClassOverviewTab'
import { ClassResourcesTab } from './ClassResourcesTab'
import { PaperWorkspace, studyDate } from './PaperWorkspace'
import { PublishPaper } from './PublishPaper'
import styles from './Study.module.css'

export function RealClassesPage() {
  const userId = useAuth((s) => s.user?.id)
  return <ClassContent key={userId} userId={userId} />
}

function copyText(value: string, msg: string) {
  const task = navigator.clipboard?.writeText(value)
  if (task) task.then(() => toast(msg, 'ok')).catch(() => toast('复制失败，请手动复制', 'error'))
  else toast('当前浏览器不支持自动复制', 'error')
}

function ClassContent({ userId }: { userId?: number }) {
  const contentRef = useReveal<HTMLDivElement>()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { classId: routeClassId, paperId: routePaperId } = useParams()
  const [params] = useSearchParams()
  const classId = Number(routeClassId) || null
  const paperId = Number(routePaperId) || null
  const token = params.get('invite')
  const tail = pathname.replace(/\/$/, '').split('/').pop()
  const section: ClassSection = tail === 'tasks' || tail === 'resources' || tail === 'discussions' || tail === 'members' || tail === 'requests'
    ? (tail === 'requests' ? 'members' : tail)
    : 'overview'
  const mine = !useMatch(classesLobbyPath)

  const [keyword, setKeyword] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [create, setCreate] = useState(false)
  const [joinOpen, setJoinOpen] = useState(Boolean(params.get('code')))
  const [joinInput, setJoinInput] = useState(params.get('code') ?? '')
  const [joinError, setJoinError] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [autoApprove, setAutoApprove] = useState(false)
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
  const inbox = useQuery({
    queryKey: ['study', userId, 'invitations'],
    queryFn: () => studyApi.invitations(1),
    enabled: classId === null,
  })

  if (classId !== null && token) {
    return (
      <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ backgroundColor: 'var(--color-bg)' }}>
        <div ref={contentRef} className={`app-page-content ${styles.page}`}>
          <div className={`v3-card ${styles.card}`}>
            <h2>加入班级</h2>
            <p className={styles.metaText}>点击下方按钮使用邀请链接加入该班级。</p>
            <div className={styles.actions}>
              <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => {
                setBusy(true)
                void studyApi.join(classId, token).then((res) => {
                  void client.invalidateQueries({ queryKey: ['study', userId] })
                  toast(res.status === 'member' ? '已加入班级' : '已提交入班申请', 'ok')
                  navigate(res.status === 'member' ? classSectionPath(classId, 'overview') : classesMinePath)
                }).catch((err: unknown) => toast(err instanceof Error ? err.message : '加入失败', 'error')).finally(() => setBusy(false))
              }}>确认加入</button>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => navigate(classesMinePath)}>返回班级列表</button>
            </div>
          </div>
        </div>
      </main>
    )
  }

  if (pathname === '/classes') return <Navigate to={classesMinePath} replace />
  if (classId !== null && paperId === null && pathname.replace(/\/$/, '') === classPath(classId)) {
    return <Navigate to={classSectionPath(classId, 'overview')} replace />
  }

  async function submitCreate() {
    if (busy || !name.trim()) return
    setBusy(true)
    try {
      const created = await studyApi.createClass(name.trim(), description.trim(), autoApprove)
      toast('班级已创建', 'ok')
      setCreate(false)
      setName('')
      setDescription('')
      setAutoApprove(false)
      void client.invalidateQueries({ queryKey: ['study', userId] })
      navigate(classSectionPath(created.id, 'overview'))
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建失败', 'error')
    } finally { setBusy(false) }
  }

  async function submitJoin() {
    const raw = joinInput.trim()
    if (!raw || busy) return
    setJoinError('')
    setBusy(true)
    try {
      if (raw.includes('/classes/')) {
        const url = new URL(raw, window.location.origin)
        const m = matchPath('/classes/:classId', url.pathname)
        const id = Number(m?.params.classId)
        const inv = url.searchParams.get('invite')?.trim()
        if (!id || !inv) {
          setJoinError('邀请链接格式无效')
          return
        }
        const res = await studyApi.join(id, inv)
        toast(res.status === 'member' ? '已加入班级' : '已提交入班申请', 'ok')
        setJoinOpen(false)
        void client.invalidateQueries({ queryKey: ['study', userId] })
        if (res.status === 'member') navigate(classSectionPath(id, 'overview'))
      } else {
        const res = await studyApi.joinByCode(raw)
        toast(res.status === 'member' ? `已加入「${res.className}」` : `已申请加入「${res.className}」`, 'ok')
        setJoinOpen(false)
        setJoinInput('')
        void client.invalidateQueries({ queryKey: ['study', userId] })
        if (res.status === 'member') navigate(classSectionPath(res.classId, 'overview'))
      }
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : '加入失败')
    } finally { setBusy(false) }
  }

  if (classId === null) {
    return (
      <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ backgroundColor: 'var(--color-bg)' }}>
      <div ref={contentRef} className={`app-page-content ${styles.page}`}>
        <header className="v3-page-head">
          <h1 className="flex min-w-0 items-center gap-2 v41-page-title">
            <PageTitleIcon route="/classes" />
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{mine ? '我的班级' : '班级大厅'}</span>
          </h1>
          <div className={styles.actions}>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => { setJoinError(''); setJoinOpen(true) }}>加入班级</button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={() => setCreate(true)}>创建班级</button>
          </div>
        </header>

        <section className={`v3-card ${toolbar.toolbar} ${styles.listToolbar}`} aria-label="班级筛选与搜索">
          <div className={toolbar.toolbarRow}>
            <div className={toolbar.toolbarLeft}>
              <SegmentedSlider variant="gray" className={toolbar.scope} role="group" aria-label="班级列表范围">
                <button type="button" aria-pressed={mine} onClick={() => { setPage(1); navigate(withSearch(classesMinePath, params)) }}>我的班级</button>
                <button type="button" aria-pressed={!mine} onClick={() => { setPage(1); navigate(withSearch(classesLobbyPath, params)) }}>班级大厅</button>
              </SegmentedSlider>
            </div>
            <form className={toolbar.toolbarRight} onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(keyword.trim()) }}>
              <SearchInput
                className={toolbar.search}
                type="search"
                value={keyword}
                onChange={(e) => { setKeyword(e.target.value); if (!e.target.value) { setSearch(''); setPage(1) } }}
                placeholder="搜索班级名称"
                aria-label="搜索班级名称"
              />
              <button type="submit" className="bh-btn bh-btn-ghost">搜索</button>
            </form>
          </div>
        </section>

        {(inbox.data?.items.length ?? 0) > 0 && (
          <section className={`v3-card ${styles.card}`}>
            <h2>收到的班级邀请</h2>
            <div className={styles.stackTight}>
              {inbox.data!.items.map((inv) => (
                <div key={inv.id} className={styles.row}>
                  <div className={styles.rowMain}>
                    <span className={styles.rowTitle}>{inv.className}</span>
                    <span className={styles.smallMeta}>{inv.invitedBy} 邀请你加入</span>
                  </div>
                  <div className={styles.actions}>
                    <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={() => {
                      setBusy(true)
                      void studyApi.respond(inv.id, true).then(() => {
                        toast('已加入班级', 'ok')
                        void client.invalidateQueries({ queryKey: ['study', userId] })
                      }).catch((e: unknown) => toast(e instanceof Error ? e.message : '操作失败', 'error')).finally(() => setBusy(false))
                    }}>接受</button>
                    <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => {
                      setBusy(true)
                      void studyApi.respond(inv.id, false).then(() => {
                        toast('已拒绝邀请', 'ok')
                        void client.invalidateQueries({ queryKey: ['study', userId] })
                      }).catch((e: unknown) => toast(e instanceof Error ? e.message : '操作失败', 'error')).finally(() => setBusy(false))
                    }}>拒绝</button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {classes.isError && <p className={styles.error} role="alert">{classes.error.message}</p>}
        {classes.data?.items.length === 0 && (
          <div className={styles.empty}>{mine ? '还没有加入任何班级' : '没有找到匹配的班级'}</div>
        )}

        <div className={styles.classGrid}>
          {classes.data?.items.map((item) => (
            <article key={item.id} className={styles.classCard}>
              <div className={styles.classCardTop}>
                <h2 className={styles.classCardTitle}>{item.name}</h2>
                <div className={styles.badges}>
                  {item.archivedAt && <span className={`${styles.badge} ${styles.badgeNeutral}`}>已归档</span>}
                  {item.role ? (
                    <span className={`${styles.badge} ${item.role === 'owner' ? '' : item.role === 'assistant' ? styles.badgeOk : styles.badgeNeutral}`}>
                      {roleName[item.role]}
                    </span>
                  ) : item.joinPending ? (
                    <span className={`${styles.badge} ${styles.badgeWarn}`}>待审批</span>
                  ) : item.autoApprove ? (
                    <span className={`${styles.badge} ${styles.badgeOk}`}>免审批</span>
                  ) : null}
                </div>
              </div>
              <p className={styles.classCardDesc}>{item.description || '暂无简介'}</p>
              <div className={styles.classCardFoot}>
                <div className={styles.actions}>
                  <span className={styles.smallMeta}>{item.memberCount} 人</span>
                  {item.inviteCode && (
                    <button type="button" className={styles.codeChip} onClick={() => copyText(item.inviteCode!, '已复制邀请码')}>
                      {item.inviteCode}
                    </button>
                  )}
                </div>
                {item.role ? (
                  <button type="button" className="bh-btn bh-btn-grape" onClick={() => navigate(classSectionPath(item.id, 'overview'))}>进入班级</button>
                ) : (
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={busy || item.joinPending} onClick={() => {
                    setBusy(true)
                    void studyApi.join(item.id).then((res) => {
                      toast(res.status === 'member' ? '已加入班级' : '已提交申请', 'ok')
                      void client.invalidateQueries({ queryKey: ['study', userId] })
                      if (res.status === 'member') navigate(classSectionPath(item.id, 'overview'))
                    }).catch((e: unknown) => toast(e instanceof Error ? e.message : '申请失败', 'error')).finally(() => setBusy(false))
                  }}>
                    {item.joinPending ? '等待审批' : '申请加入'}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>

        {(page > 1 || classes.data?.hasMore) && (
          <div className={styles.actions}>
            <button type="button" className="bh-btn bh-btn-ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
            <span className={styles.smallMeta}>第 {page} 页</span>
            <button type="button" className="bh-btn bh-btn-ghost" disabled={!classes.data?.hasMore} onClick={() => setPage(page + 1)}>下一页</button>
          </div>
        )}

        <Modal open={create} title="创建班级" onClose={() => { if (!busy) setCreate(false) }} footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setCreate(false)}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy || !name.trim()} onClick={() => void submitCreate()}>创建</button>
        </>}>
          <div className={styles.stackTight}>
            <label className={styles.field}>班级名称
              <input className="bh-input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className={styles.field}>班级简介（可选）
              <textarea className="bh-input" maxLength={500} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <label className={styles.checkRow}>
              <input type="checkbox" checked={autoApprove} onChange={(e) => setAutoApprove(e.target.checked)} />
              允许通过邀请码或申请免审批直接加入
            </label>
          </div>
        </Modal>

        <Modal open={joinOpen} title="加入班级" onClose={() => { if (!busy) setJoinOpen(false) }} footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setJoinOpen(false)}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy || !joinInput.trim()} onClick={() => void submitJoin()}>加入</button>
        </>}>
          <div className={styles.stackTight}>
            <label className={styles.field}>输入 6 位邀请码或粘贴邀请链接
              <input className="bh-input" placeholder="例如：A7K9M2 或完整邀请链接" value={joinInput} onChange={(e) => setJoinInput(e.target.value)} />
            </label>
            {joinError && <p className={styles.error} role="alert">{joinError}</p>}
          </div>
        </Modal>
      </div>
      </main>
    )
  }

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ backgroundColor: 'var(--color-bg)' }}>
      <div ref={contentRef} className={`app-page-content ${styles.page}`}>
        {detail.isError && <p className={styles.error} role="alert">{detail.error.message}</p>}
        {detail.data && <ClassWorkspace detail={detail.data} section={section} paperId={paperId} />}
      </div>
    </main>
  )
}

function ClassWorkspace({ detail, section, paperId }: {
  detail: NonNullable<Awaited<ReturnType<typeof studyApi.classDetail>>>
  section: ClassSection
  paperId: number | null
}) {
  const userId = useAuth((s) => s.user?.id)
  const navigate = useNavigate()
  const client = useQueryClient()
  const manager = detail.role === 'owner' || detail.role === 'assistant'
  const isOwner = detail.role === 'owner'

  const [qrOpen, setQrOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [sName, setSName] = useState(detail.name)
  const [sDesc, setSDesc] = useState(detail.description)
  const [sAuto, setSAuto] = useState(Boolean(detail.autoApprove))
  const [busy, setBusy] = useState(false)

  const [taskKind, setTaskKind] = useState<'' | Paper['kind']>('')
  const [taskStatus, setTaskStatus] = useState<PaperStatus>('')
  const [taskPage, setTaskPage] = useState(1)
  const [publishOpen, setPublishOpen] = useState(false)

  const papers = useQuery({
    queryKey: ['study', userId, 'papers', detail.id, taskPage, taskKind, taskStatus],
    queryFn: () => studyApi.papers(detail.id, taskPage, taskKind, taskStatus),
    enabled: section === 'tasks' && paperId === null,
  })

  async function saveSettings() {
    if (busy || !sName.trim()) return
    setBusy(true)
    try {
      await studyApi.updateClass(detail.id, { name: sName.trim(), description: sDesc.trim(), autoApprove: sAuto })
      toast('班级设置已保存', 'ok')
      setSettingsOpen(false)
      void client.invalidateQueries({ queryKey: ['study', userId] })
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error')
    } finally { setBusy(false) }
  }

  async function toggleArchive() {
    if (busy) return
    setBusy(true)
    try {
      await studyApi.updateClass(detail.id, { archived: !detail.archivedAt })
      toast(detail.archivedAt ? '已恢复班级' : '已归档班级', 'ok')
      setSettingsOpen(false)
      void client.invalidateQueries({ queryKey: ['study', userId] })
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error')
    } finally { setBusy(false) }
  }

  async function dissolve() {
    if (busy || !window.confirm(`确定永久解散「${detail.name}」？此操作会清空班级内所有任务与记录。`)) return
    setBusy(true)
    try {
      await studyApi.deleteClass(detail.id)
      toast('已解散班级', 'ok')
      void client.invalidateQueries({ queryKey: ['study', userId] })
      navigate(classesMinePath)
    } catch (err) {
      toast(err instanceof Error ? err.message : '解散失败', 'error')
    } finally { setBusy(false) }
  }

  const qrUrl = `${window.location.origin}/classes/mine?code=${encodeURIComponent(detail.inviteCode ?? '')}`

  return (
    <div className={styles.page}>
      <section className={`v3-card ${styles.heroCard}`}>
        <div className={styles.heroTop}>
          <div className={styles.heroInfo}>
            <div className={styles.badges}>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => navigate(paperId !== null ? classSectionPath(detail.id, 'tasks') : classesMinePath)}>
                {paperId !== null ? '← 返回任务' : '← 我的班级'}
              </button>
              <h1 className={styles.pageTitle}>{detail.name}</h1>
              <span className={`${styles.badge} ${detail.role === 'owner' ? '' : detail.role === 'assistant' ? styles.badgeOk : styles.badgeNeutral}`}>
                {roleName[detail.role]}
              </span>
              {detail.archivedAt && <span className={`${styles.badge} ${styles.badgeWarn}`}>已归档</span>}
            </div>
            <div className={styles.heroMeta}>
              <span>{detail.memberCount} 名成员</span>
              {detail.description && <span>· {detail.description}</span>}
            </div>
          </div>
          <div className={styles.heroActions}>
            {detail.inviteCode && (
              <button type="button" className={styles.codeChip} onClick={() => setQrOpen(true)}>
                邀请码 {detail.inviteCode}
              </button>
            )}
            {manager && (
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => {
                setSName(detail.name)
                setSDesc(detail.description)
                setSAuto(Boolean(detail.autoApprove))
                setSettingsOpen(true)
              }}>班级设置</button>
            )}
          </div>
        </div>

        {paperId === null && (
          <div className={styles.navWrap}>
            <SegmentedSlider variant="gray">
              {([['overview', '概览'], ['tasks', '任务'], ['resources', '资源'], ['discussions', '答疑'], ['members', '成员']] as const).map(([val, label]) => (
                <button key={val} type="button" aria-pressed={section === val} onClick={() => navigate(classSectionPath(detail.id, val))}>{label}</button>
              ))}
            </SegmentedSlider>
          </div>
        )}
      </section>

      {paperId !== null ? (
        <PaperWorkspace classId={detail.id} paperId={paperId} manager={manager} />
      ) : section === 'overview' ? (
        <ClassOverviewTab classId={detail.id} manager={manager} />
      ) : section === 'resources' ? (
        <ClassResourcesTab classId={detail.id} manager={manager} />
      ) : section === 'discussions' ? (
        <ClassDiscussionsTab classId={detail.id} manager={manager} />
      ) : section === 'members' ? (
        <ClassMembersTab detail={detail} />
      ) : (
        <section className={`v3-card ${styles.card}`}>
          <div className={styles.sectionHead}>
            <h2>任务列表</h2>
            {manager && (
              <button type="button" className="bh-btn bh-btn-grape" onClick={() => setPublishOpen(true)}>布置任务</button>
            )}
          </div>
          <div className={styles.toolbar}>
            <div className={styles.toolbarLeft}>
              <SegmentedSlider variant="gray">
                {([['', '全部'], ['homework', '作业'], ['exam', '考试']] as const).map(([val, label]) => (
                  <button key={val} type="button" aria-pressed={taskKind === val} onClick={() => { setTaskKind(val); setTaskPage(1) }}>{label}</button>
                ))}
              </SegmentedSlider>
            </div>
            <SegmentedSlider variant="gray">
              {([['', '不限'], ['open', '进行中'], ['closed', '已截止']] as const).map(([val, label]) => (
                <button key={val} type="button" aria-pressed={taskStatus === val} onClick={() => { setTaskStatus(val); setTaskPage(1) }}>{label}</button>
              ))}
            </SegmentedSlider>
          </div>
          {papers.isError && <p className={styles.error}>{papers.error.message}</p>}
          {papers.data?.items.length === 0 && <div className={styles.empty}>暂无任务</div>}
          <div className={styles.stackTight}>
            {papers.data?.items.map((p) => {
              const closed = Date.parse(p.dueAt) <= Date.now()
              return (
                <div key={p.id} className={styles.row}>
                  <div className={styles.rowMain}>
                    <div className={styles.badges}>
                      <span className={styles.rowTitle}>{p.title}</span>
                      <span className={`${styles.badge} ${p.kind === 'exam' ? styles.badgeWarn : ''}`}>{p.kind === 'exam' ? '考试' : '作业'}</span>
                      <span className={`${styles.badge} ${closed ? styles.badgeNeutral : styles.badgeOk}`}>{closed ? '已截止' : '进行中'}</span>
                    </div>
                    <span className={styles.smallMeta}>满分 {p.totalPoints} · 截止 {studyDate(p.dueAt)}{p.kind === 'exam' ? ` · 限时 ${p.durationMinutes} 分钟` : ''}</span>
                  </div>
                  <button type="button" className="bh-btn bh-btn-ghost" onClick={() => navigate(classPaperPath(detail.id, p.id))}>进入</button>
                </div>
              )
            })}
          </div>
          {(taskPage > 1 || papers.data?.hasMore) && (
            <div className={styles.actions}>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={taskPage === 1} onClick={() => setTaskPage(taskPage - 1)}>上一页</button>
              <span className={styles.smallMeta}>第 {taskPage} 页</span>
              <button type="button" className="bh-btn bh-btn-ghost" disabled={!papers.data?.hasMore} onClick={() => setTaskPage(taskPage + 1)}>下一页</button>
            </div>
          )}
        </section>
      )}

      <Modal open={qrOpen} title="邀请码与二维码" onClose={() => setQrOpen(false)}
        footer={<>
          <button type="button" className="bh-btn bh-btn-grape" onClick={() => copyText(detail.inviteCode ?? '', '已复制邀请码')}>复制邀请码</button>
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setQrOpen(false)}>关闭</button>
        </>}>
        <div className={styles.inviteGrid}>
          <div className={styles.qrBox}>
            <InviteQRCanvas value={qrUrl} />
          </div>
          <div className={styles.stackTight}>
            <span className={styles.smallMeta}>班级邀请码</span>
            <div className={styles.bigCode}>{detail.inviteCode}</div>
            <span className={styles.smallMeta}>成员在「加入班级」输入邀请码或扫码即可申请加入。</span>
          </div>
        </div>
      </Modal>

      <Modal open={settingsOpen} title="班级设置" onClose={() => { if (!busy) setSettingsOpen(false) }}
        footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => setSettingsOpen(false)}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={busy || !sName.trim()} onClick={() => void saveSettings()}>保存</button>
        </>}>
        <div className={styles.stackTight}>
          <label className={styles.field}>班级名称
            <input className="bh-input" maxLength={100} value={sName} onChange={(e) => setSName(e.target.value)} />
          </label>
          <label className={styles.field}>班级简介
            <textarea className="bh-input" maxLength={500} rows={3} value={sDesc} onChange={(e) => setSDesc(e.target.value)} />
          </label>
          <label className={styles.checkRow}>
            <input type="checkbox" checked={sAuto} onChange={(e) => setSAuto(e.target.checked)} />
            免审批入班（允许成员凭邀请码或链接直接加入）
          </label>
          {isOwner && (
            <div className={`${styles.subCard} ${styles.dangerZone}`}>
              <h3>危险操作</h3>
              <div className={styles.actions}>
                <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => void toggleArchive()}>
                  {detail.archivedAt ? '恢复班级' : '归档班级'}
                </button>
                <button type="button" className="bh-btn bh-btn-ghost" disabled={busy} onClick={() => void dissolve()}>
                  解散班级
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {publishOpen && (
        <PublishPaper
          classId={detail.id}
          onClose={() => setPublishOpen(false)}
          onPublish={(paper) => {
            setPublishOpen(false)
            void client.invalidateQueries({ queryKey: ['study', userId, 'papers', detail.id] })
            navigate(classPaperPath(detail.id, paper.id))
          }}
        />
      )}
    </div>
  )
}
