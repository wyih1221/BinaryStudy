import { useState } from 'react'
import { sidebarAvatar } from '../../components/AppShell/NavigationIcon'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { authApi } from '../../api/auth'
import { USE_MOCK } from '../../lib/token'
import { useAuth, writeAccount } from '../../stores/auth'
import { SettingsCard } from './SettingsCard'

export function ProfileCard() {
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
      toast('用户名不能为空', 'error')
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
    <>
      <SettingsCard
        id="profile"
        title="个人资料"
        action={
          <button
            type="button"
            className="bh-btn bh-btn-grape shrink-0"
            onClick={() => {
              setName(user.username)
              setEmail(user.email)
              setEditing(true)
            }}
          >
            编辑资料
          </button>
        }
      >
        <div className="flex min-w-0 items-center gap-4">
          <img src={sidebarAvatar} alt="" width={56} height={56} className="size-14 shrink-0 rounded-full object-cover" />
          <p className="min-w-0 text-[15px] font-extrabold" style={{ color: 'var(--ink)', overflowWrap: 'anywhere' }}>{user.username}</p>
        </div>
        <dl className="mt-5 grid gap-4 border-t pt-4 md:grid-cols-3" style={{ borderColor: 'var(--line)', color: 'var(--ink)' }}>
          <div>
            <dt className="text-[12px]" style={{ color: 'var(--ink-soft)' }}>邮箱</dt>
            <dd className="mt-1 text-[13px] font-bold" style={{ overflowWrap: 'anywhere' }}>{user.email || '未填写'}</dd>
          </div>
          <div>
            <dt className="text-[12px]" style={{ color: 'var(--ink-soft)' }}>账号 ID</dt>
            <dd className="mt-1 text-[13px] font-bold">{user.id}</dd>
          </div>
          <div>
            <dt className="text-[12px]" style={{ color: 'var(--ink-soft)' }}>注册日期</dt>
            <dd className="mt-1 text-[13px] font-bold">{registeredOn}</dd>
          </div>
        </dl>
      </SettingsCard>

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
    </>
  )
}
