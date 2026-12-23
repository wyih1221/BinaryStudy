import { useRef, useState } from 'react'
import { sidebarAvatar } from '../../components/AppShell/NavigationIcon'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { authApi } from '../../api/auth'
import { USE_MOCK } from '../../lib/token'
import { useAuth, writeAccount } from '../../stores/auth'
import { SettingsCard } from './SettingsCard'

async function prepareAvatar(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('请选择不超过 5 MB 的 JPG、PNG 或 WebP 图片')
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const size = Math.min(image.naturalWidth, image.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 192
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('浏览器无法处理图片')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 192, 192)
    ctx.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, 192, 192)
    return canvas.toDataURL('image/jpeg', 0.85)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function ProfileCard() {
  const user = useAuth((state) => state.user)
  const setUser = useAuth((state) => state.setUser)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const avatarInput = useRef<HTMLInputElement>(null)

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

  async function saveAvatar(file?: File) {
    if (!user || saving) return
    const token = useAuth.getState().token
    setSaving(true)
    try {
      const avatar = file ? await prepareAvatar(file) : ''
      if (useAuth.getState().token !== token) return
      if (USE_MOCK) setUser({ ...user, avatar })
      else if (!await writeAccount(() => authApi.updateAvatar(avatar))) return
      toast(file ? '头像已更新' : '已恢复默认头像', 'ok')
    } catch (error) {
      toast(error instanceof Error && error.name !== 'EncodingError' ? error.message : '无法读取图片', 'error')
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
            disabled={saving}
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
        <div className="flex min-w-0 flex-wrap items-center gap-4">
          <img src={user.avatar || sidebarAvatar} alt="当前头像" width={64} height={64} className="size-16 shrink-0 rounded-full object-cover" />
          <div className="min-w-0">
            <p className="text-[15px] font-extrabold [overflow-wrap:anywhere]" style={{ color: 'var(--ink)' }}>{user.username}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="bh-btn bh-btn-ghost" disabled={saving} onClick={() => avatarInput.current?.click()}>
                更换头像
              </button>
              {user.avatar && (
                <button type="button" className="bh-btn bh-btn-ghost" disabled={saving} onClick={() => void saveAvatar()}>
                  恢复默认
                </button>
              )}
              <input ref={avatarInput} type="file" hidden accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0]
                  event.currentTarget.value = ''
                  if (file) void saveAvatar(file)
                }}
              />
            </div>
            <p className="bh-hint">JPG、PNG 或 WebP，最大 5 MB</p>
          </div>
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
