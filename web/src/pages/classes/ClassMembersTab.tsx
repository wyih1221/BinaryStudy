import QRCode from 'qrcode'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { roleName, studyApi, type Member, type StudyClass } from '../../api/study'
import { DropdownSelect } from '../../components/DropdownSelect'
import { toast } from '../../lib/toast'
import { classesMinePath } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'
import styles from './Study.module.css'

export function InviteQRCanvas({ value }: { value: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!ref.current || !value) return
    void QRCode.toCanvas(ref.current, value, { width: 148, margin: 1 })
  }, [value])
  return <canvas ref={ref} aria-label="班级邀请二维码" />
}

function copyText(value: string, successMessage: string) {
  const task = navigator.clipboard?.writeText(value)
  if (task) {
    task.then(() => toast(successMessage, 'ok')).catch(() => toast('复制失败，请手动复制', 'error'))
  } else {
    toast('当前浏览器不支持自动复制，请手动复制', 'error')
  }
}

export function ClassMembersTab({ detail }: { detail: StudyClass & { members: Member[] } }) {
  const userId = useAuth((s) => s.user?.id)
  const navigate = useNavigate()
  const client = useQueryClient()
  const manager = detail.role === 'owner' || detail.role === 'assistant'
  const isOwner = detail.role === 'owner'

  const [inviteMethod, setInviteMethod] = useState<'username' | 'email' | 'userId'>('username')
  const [inviteValue, setInviteValue] = useState('')
  const [inviteLink, setInviteLink] = useState('')
  const [busy, setBusy] = useState(false)

  const requests = useQuery({
    queryKey: ['study', userId, 'requests', detail.id],
    queryFn: () => studyApi.requests(detail.id),
    enabled: manager,
  })

  const qrValue = inviteLink || `${window.location.origin}/classes/mine?code=${encodeURIComponent(detail.inviteCode ?? '')}`

  async function act(action: () => Promise<unknown>, message?: string) {
    if (busy) return
    setBusy(true)
    try {
      await action()
      void client.invalidateQueries({ queryKey: ['study', userId] })
      if (message) toast(message, 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败', 'error')
    } finally { setBusy(false) }
  }

  function submitInvite(e: React.FormEvent) {
    e.preventDefault()
    const value = inviteValue.trim()
    if (!value) return
    const field = inviteMethod === 'userId'
      ? { userId: Number(value) }
      : inviteMethod === 'email'
        ? { email: value }
        : { username: value }
    void act(async () => {
      await studyApi.invite(detail.id, field)
      setInviteValue('')
    }, '已发送站内邀请')
  }

  return (
    <div className={styles.stack}>
      {detail.inviteCode && (
        <section className={`v3-card ${styles.card}`}>
          <div className={styles.sectionHead}>
            <h2>邀请成员</h2>
            <span className={`${styles.badge} ${detail.autoApprove ? styles.badgeOk : styles.badgeNeutral}`}>
              {detail.autoApprove ? '免审批直接加入' : '入班需审批'}
            </span>
          </div>
          <div className={styles.inviteGrid}>
            <div className={styles.qrBox}>
              <InviteQRCanvas value={qrValue} />
              <span className={styles.smallMeta}>扫码加入班级</span>
            </div>
            <div className={styles.stackTight}>
              <div className={styles.sectionHead}>
                <div>
                  <div className={styles.smallMeta}>6 位班级邀请码</div>
                  <div className={styles.bigCode}>{detail.inviteCode}</div>
                </div>
                <div className={styles.actions}>
                  <button type="button" className="bh-btn bh-btn-grape" onClick={() => copyText(detail.inviteCode!, '已复制邀请码')}>复制邀请码</button>
                  {manager && (
                    <button type="button" className="bh-btn bh-btn-ghost" disabled={busy}
                      onClick={() => void act(() => studyApi.resetInviteCode(detail.id), '邀请码已重置')}>重置</button>
                  )}
                </div>
              </div>
              {manager && (
                <>
                  <div className={styles.inviteLinkRow}>
                    <button type="button" className="bh-btn bh-btn-ghost" disabled={busy}
                      onClick={() => void act(async () => {
                        const { token } = await studyApi.link(detail.id)
                        setInviteLink(`${window.location.origin}/classes/${detail.id}?invite=${encodeURIComponent(token)}`)
                      }, '已生成 7 天邀请链接')}>
                      生成 7 天链接
                    </button>
                    {inviteLink && (
                      <>
                        <input className="bh-input" readOnly value={inviteLink} aria-label="邀请链接" />
                        <button type="button" className="bh-btn bh-btn-ghost" onClick={() => copyText(inviteLink, '已复制链接')}>复制</button>
                      </>
                    )}
                  </div>
                  <form className={styles.inviteLinkRow} onSubmit={submitInvite}>
                    <DropdownSelect label="邀请方式" value={inviteMethod}
                      items={[
                        { value: 'username', label: '用户名' },
                        { value: 'email', label: '邮箱' },
                        { value: 'userId', label: '用户 ID' },
                      ]}
                      onValueChange={(v) => setInviteMethod(v as 'username' | 'email' | 'userId')}
                    />
                    <input className="bh-input" placeholder="输入对方信息发送站内邀请" value={inviteValue} onChange={(e) => setInviteValue(e.target.value)} />
                    <button type="submit" className="bh-btn bh-btn-ghost" disabled={busy || !inviteValue.trim()}>站内邀请</button>
                  </form>
                </>
              )}
            </div>
          </div>
        </section>
      )}

      {manager && (requests.data?.length ?? 0) > 0 && (
        <section className={`v3-card ${styles.card}`}>
          <div className={styles.sectionHead}>
            <h2>待审批申请（{requests.data!.length}）</h2>
          </div>
          <div className={styles.stackTight}>
            {requests.data!.map((req) => (
              <div key={req.id} className={styles.row}>
                <div className={styles.rowMain}>
                  <span className={styles.rowTitle}>{req.username}</span>
                  <span className={styles.smallMeta}>用户 ID {req.userId}</span>
                </div>
                <div className={styles.actions}>
                  <button type="button" className="bh-btn bh-btn-grape" disabled={busy}
                    onClick={() => void act(() => studyApi.approve(detail.id, req.id, true), '已同意入班')}>同意</button>
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={busy}
                    onClick={() => void act(() => studyApi.approve(detail.id, req.id, false), '已拒绝申请')}>拒绝</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className={`v3-card ${styles.card}`}>
        <div className={styles.sectionHead}>
          <h2>班级成员（{detail.members.length}）</h2>
        </div>
        <div className={styles.stackTight}>
          {detail.members.map((m) => (
            <div key={m.id} className={styles.row}>
              <div className={styles.rowMain}>
                <div className={styles.badges}>
                  <span className={styles.rowTitle}>{m.username}</span>
                  <span className={`${styles.badge} ${m.role === 'owner' ? '' : m.role === 'assistant' ? styles.badgeOk : styles.badgeNeutral}`}>
                    {roleName[m.role]}
                  </span>
                  {m.id === userId && <span className={`${styles.badge} ${styles.badgeNeutral}`}>我</span>}
                </div>
                <span className={styles.smallMeta}>ID {m.id}</span>
              </div>
              <div className={styles.actions}>
                {isOwner && m.role !== 'owner' && (
                  <>
                    <button type="button" className="bh-btn bh-btn-ghost" disabled={busy}
                      onClick={() => void act(() => studyApi.changeRole(detail.id, m.id, m.role === 'assistant' ? 'member' : 'assistant'), '已更新角色')}>
                      {m.role === 'assistant' ? '取消助教' : '设为助教'}
                    </button>
                    <button type="button" className="bh-btn bh-btn-ghost" disabled={busy}
                      onClick={() => {
                        if (window.confirm(`确定将组织者转让给「${m.username}」？你将变为助教。`)) {
                          void act(() => studyApi.transferClass(detail.id, m.id), '已转让组织者')
                        }
                      }}>
                      转让
                    </button>
                  </>
                )}
                {manager && m.role !== 'owner' && m.id !== userId && (
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={busy}
                    onClick={() => {
                      if (window.confirm(`确定将「${m.username}」移出班级？`)) {
                        void act(() => studyApi.removeMember(detail.id, m.id), '已移出成员')
                      }
                    }}>
                    移除
                  </button>
                )}
                {!isOwner && m.id === userId && (
                  <button type="button" className="bh-btn bh-btn-ghost" disabled={busy}
                    onClick={() => {
                      if (window.confirm('确定退出当前班级？')) {
                        void act(async () => {
                          await studyApi.removeMember(detail.id, m.id)
                          navigate(classesMinePath)
                        }, '已退出班级')
                      }
                    }}>
                    退出班级
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
