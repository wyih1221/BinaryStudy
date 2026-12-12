import { useReveal } from '../../lib/useReveal'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PageTitleIcon, sidebarAvatar } from '../../components/AppShell/NavigationIcon'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { authApi } from '../../api/auth'
import { USE_MOCK } from '../../lib/token'
import { useAuth, writeAccount } from '../../stores/auth'

export function ProfilePage() {
  const contentRef = useReveal()
  const user = useAuth((state) => state.user)
  const setUser = useAuth((state) => state.setUser)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')

  if (!user) return null

  const registeredAt = new Date(user.createdAt)
  const registeredOn = Number.isNaN(registeredAt.getTime())
    ? '—'
    : registeredAt.toLocaleDateString('zh-CN')

  async function saveProfile() {
    if (!user || saving) return
    const username = name.trim()
    if (!username) {
      toast('昵称不能为空', 'error')
      return
    }

    const input = { username, email: email.trim() }
    setSaving(true)
    try {
      if (USE_MOCK) setUser({ ...user, ...input })
      else if (!await writeAccount(() => authApi.updateProfile(input))) return
      setEditing(false)
      toast('资料已保存', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content">
        <header className="v3-page-head">
          <h1 className="flex items-center gap-2 text-2xl font-extrabold v41-page-title" style={{ color: 'var(--ink)' }}>
            <PageTitleIcon route="/profile" />
            <span>个人中心</span>
          </h1>
        </header>

        <section
          aria-label="个人资料"
          className="rounded-2xl p-5"
          style={{ backgroundColor: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              <img src={sidebarAvatar} alt="" width={56} height={56} className="size-14 shrink-0 rounded-full object-cover" />
              <h2 className="min-w-0 text-xl font-extrabold" style={{ overflowWrap: 'anywhere' }}>{user.username}</h2>
            </div>
            <button
              type="button"
              className="rounded-full px-4 py-2 text-[13px] font-bold text-white v41-btn-grape"
              onClick={() => {
                setName(user.username)
                setEmail(user.email)
                setEditing(true)
              }}
            >
              编辑资料
            </button>
          </div>

          <dl className="mt-5 grid gap-4 md:grid-cols-3" style={{ borderTop: '1px solid var(--line)', paddingTop: 16 }}>
            <div>
              <dt className="text-[12px]" style={{ color: 'var(--ink-soft)' }}>邮箱</dt>
              <dd className="mt-1 text-[14px] font-bold" style={{ overflowWrap: 'anywhere' }}>{user.email || '未填写'}</dd>
            </div>
            <div>
              <dt className="text-[12px]" style={{ color: 'var(--ink-soft)' }}>账号 ID</dt>
              <dd className="mt-1 text-[14px] font-bold">{user.id}</dd>
            </div>
            <div>
              <dt className="text-[12px]" style={{ color: 'var(--ink-soft)' }}>注册日期</dt>
              <dd className="mt-1 text-[14px] font-bold">{registeredOn}</dd>
            </div>
          </dl>
        </section>

        <nav aria-label="个人快捷入口" className="mt-5 flex flex-wrap gap-3">
          <Link to="/records" className="bh-btn bh-btn-ghost">做题记录</Link>
          <Link to="/notes" className="bh-btn bh-btn-ghost">我的笔记</Link>
        </nav>
      </div>

      <Modal
        open={editing}
        disablePointerDismissal
        title="编辑资料"
        onClose={() => setEditing(false)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setEditing(false)}>取消</button>
            <button type="submit" form="profile-form" disabled={saving} className="bh-btn bh-btn-grape">保存</button>
          </>
        }
      >
        <form id="profile-form" onSubmit={(event) => { event.preventDefault(); saveProfile() }}>
          <div className="bh-field">
            <label htmlFor="profile-name">用户名</label>
            <input id="profile-name" className="bh-input" value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="bh-field">
            <label htmlFor="profile-email">邮箱</label>
            <input id="profile-email" type="email" required className="bh-input" value={email} onChange={(event) => setEmail(event.target.value)} />
          </div>
        </form>
      </Modal>
    </main>
  )
}
