import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useLocalValue } from '../../lib/useLocalList'
import { useTheme } from '../../lib/theme'
import type { ThemeMode } from '../../lib/theme'
import { useAuth } from '../../stores/auth'
import { ASSISTANT_NAME_LIMIT, DEFAULT_ASSISTANT_NAME, useAssistantName, useSetAssistantName } from '../../stores/assistant'
import { usePracticeStore } from '../../stores/practice'

type Dialog = 'profile' | 'password' | 'aiKey' | 'logout' | 'destroy' | null

const THEMES: Array<{ mode: ThemeMode; label: string; desc: string }> = [
  { mode: 'light', label: '浅色', desc: '米白纸卡' },
  { mode: 'dark', label: '深色', desc: '深靛夜色' },
  { mode: 'system', label: '跟随系统', desc: '随系统切换' },
]

function Card({
  title,
  desc,
  children,
}: {
  title: string
  desc?: string
  children: ReactNode
}) {
  return (
    <section
      className="mb-5 rounded-2xl p-5"
      style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
    >
      <h2
        className="text-[15px] font-extrabold"
        style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
      >
        {title}
      </h2>
      {desc ? (
        <p className="mt-1 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
          {desc}
        </p>
      ) : null}
      <div className="mt-4">{children}</div>
    </section>
  )
}

export function SettingsPage() {
  const user = useAuth((s) => s.user)
  const setUser = useAuth((s) => s.setUser)
  const logout = useAuth((s) => s.logout)
  const navigate = useNavigate()
  const { hash } = useLocation()
  const { mode, setMode } = useTheme()
  const resetPractice = usePracticeStore((s) => s.reset)

  const [aiKey, setAiKey] = useLocalValue<string>('bh.aiKey', '')
  const assistantName = useAssistantName()
  const setAssistantName = useSetAssistantName()
  const [assistantDraft, setAssistantDraft] = useState(assistantName)
  const assistantInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (hash === '#assistant-name') assistantInput.current?.focus()
  }, [hash])
  const [dialog, setDialog] = useState<Dialog>(null)

  const [name, setName] = useState(user?.username ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [keyDraft, setKeyDraft] = useState(aiKey)
  const [pwd, setPwd] = useState({ old: '', next: '' })

  function openProfile() {
    setName(user?.username ?? '')
    setEmail(user?.email ?? '')
    setDialog('profile')
  }

  function saveProfile() {
    if (!name.trim()) {
      toast('昵称不能为空', 'error')
      return
    }
    if (user) setUser({ ...user, username: name.trim(), email: email.trim() })
    setDialog(null)
    toast('资料已保存', 'ok')
  }

  function savePassword() {
    if (pwd.next.length < 6) {
      toast('新密码至少 6 位', 'error')
      return
    }
    setPwd({ old: '', next: '' })
    setDialog(null)
    toast('密码已更新（演示环境不会真正校验原密码）', 'ok')
  }

  function saveAiKey() {
    setAiKey(keyDraft.trim())
    setDialog(null)
    toast('已保存到本机', 'ok')
  }

  function doLogout() {
    logout()
    setDialog(null)
    toast('已退出登录')
    navigate('/login', { replace: true })
  }

  function doDestroy() {
    resetPractice()
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('bh.'))
        .forEach((k) => localStorage.removeItem(k))
    } catch {
      /* ignore */
    }
    setDialog(null)
    toast('本机数据已清除')
    window.setTimeout(() => window.location.reload(), 600)
  }

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div className="app-page-content">
        <div className="v3-page-head">
          <h1
          className="flex items-center gap-2 text-2xl font-extrabold v41-page-title"
          style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
        >
            <PageTitleIcon route="/settings" /><span>设置</span>
          </h1>
        </div>

        <Card title="个人资料">
          <div className="flex items-center gap-4">
            <img
              src="/images/avatar.jpg"
              alt=""
              className="size-14 rounded-full object-cover"
              style={{ border: '1px solid var(--line)' }}
            />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-extrabold" style={{ color: 'var(--ink)' }}>
                {user?.username ?? '弥彦'}
              </p>
              <p className="mt-0.5 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
                {user?.email ?? 'miyan@example.com'} · id {user?.id ?? 1}
              </p>
            </div>
            <button
              type="button"
              onClick={openProfile}
              className="shrink-0 rounded-full px-4 py-2 text-[12px] font-bold v41-btn-clay-ghost"
            >
              编辑资料
            </button>
          </div>
        </Card>

        <Card title="AI 服务" desc="用于讲题与判分，Key 只保存在本机浏览器">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className="min-w-0 flex-1 truncate rounded-xl px-3 py-2 text-[12px]"
              style={{
                background: 'var(--cream)',
                color: aiKey ? 'var(--ink)' : 'var(--ink-faint)',
                border: '1px solid var(--line)',
              }}
            >
              {aiKey ? `${aiKey.slice(0, 6)}••••••${aiKey.slice(-4)}` : '未配置 API Key'}
            </span>
            <button
              type="button"
              onClick={() => {
                setKeyDraft(aiKey)
                setDialog('aiKey')
              }}
              className="rounded-full px-4 py-2 text-[12px] font-bold text-white v41-btn-grape"
            >
              配置 Key
            </button>
            <button
              type="button"
              onClick={() =>
                toast(aiKey ? '测试通过（演示环境不真实请求）' : '先配置 Key 再测试', aiKey ? 'ok' : 'error')
              }
              className="rounded-full px-4 py-2 text-[12px] font-bold v41-btn-clay-ghost"
            >
              测试连接
            </button>
          </div>
          <form className="mt-4" onSubmit={(event) => {
            event.preventDefault()
            const value = assistantDraft.trim()
            setAssistantName(value)
            setAssistantDraft(value || DEFAULT_ASSISTANT_NAME)
            toast('已保存助手名称', 'ok')
          }}>
            <label htmlFor="assistant-name" className="text-[13px] font-bold" style={{ color: 'var(--ink)' }}>助手名称</label>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <input
                ref={assistantInput}
                id="assistant-name"
                className="bh-input min-w-0 flex-1"
                style={{ scrollMarginTop: 80 }}
                maxLength={ASSISTANT_NAME_LIMIT}
                placeholder={DEFAULT_ASSISTANT_NAME}
                value={assistantDraft}
                onChange={(event) => setAssistantDraft(event.target.value)}
              />
              <button type="submit" className="bh-btn bh-btn-grape">保存名称</button>
            </div>
            <p className="bh-hint">留空并保存可恢复默认名称。</p>
          </form>
        </Card>

        <Card title="外观" desc="深色模式会同时切换侧栏、卡片与图表配色">
          <div className="grid grid-cols-3 gap-4">
            {THEMES.map((t) => {
              const on = mode === t.mode
              return (
                <button
                  key={t.mode}
                  type="button"
                  onClick={() => setMode(t.mode)}
                  className="min-w-0 rounded-2xl p-3 text-left"
                  style={{
                    background: on ? 'var(--grape-soft)' : 'var(--cream)',
                    border: `2px solid ${on ? 'var(--grape)' : 'var(--line)'}`,
                  }}
                >
                  <div
                    className="mb-2 h-10 rounded-lg"
                    style={{
                      background:
                        t.mode === 'dark'
                          ? 'linear-gradient(135deg, #262646, #161629)'
                          : t.mode === 'light'
                            ? 'linear-gradient(135deg, #fff, #eef2ff)'
                            : 'linear-gradient(135deg, #fff 50%, #262646 50%)',
                      border: '1px solid var(--line)',
                    }}
                  />
                  <b className="block text-[12px] font-bold" style={{ color: 'var(--ink)' }}>
                    {t.label}
                  </b>
                  <em className="text-[11px] not-italic" style={{ color: 'var(--ink-faint)' }}>
                    {t.desc}
                  </em>
                </button>
              )
            })}
          </div>
        </Card>

        <Card title="账号与安全">
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                setPwd({ old: '', next: '' })
                setDialog('password')
              }}
              className="rounded-full px-4 py-2 text-[12px] font-bold v41-btn-clay-ghost"
            >
              修改密码
            </button>
            <button
              type="button"
              onClick={() => setDialog('logout')}
              className="rounded-full px-4 py-2 text-[12px] font-bold v41-btn-clay-ghost"
            >
              退出登录
            </button>
            <button
              type="button"
              onClick={() => setDialog('destroy')}
              className="rounded-full px-4 py-2 text-[12px] font-bold"
              style={{
                color: 'var(--err)',
                border: '2px solid var(--err)',
                background: 'transparent',
              }}
            >
              注销账号
            </button>
          </div>
        </Card>
      </div>

      <Modal
        open={dialog === 'profile'}
        title="编辑资料"
        onClose={() => setDialog(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setDialog(null)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={saveProfile}>
              保存
            </button>
          </>
        }
      >
        <div className="bh-field">
          <label htmlFor="set-name">昵称</label>
          <input
            id="set-name"
            className="bh-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="bh-field">
          <label htmlFor="set-mail">邮箱</label>
          <input
            id="set-mail"
            className="bh-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={dialog === 'password'}
        title="修改密码"
        onClose={() => setDialog(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setDialog(null)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={savePassword}>
              保存
            </button>
          </>
        }
      >
        <div className="bh-field">
          <label htmlFor="pwd-old">原密码</label>
          <input
            id="pwd-old"
            type="password"
            className="bh-input"
            placeholder="当前密码"
            value={pwd.old}
            onChange={(e) => setPwd({ ...pwd, old: e.target.value })}
          />
        </div>
        <div className="bh-field">
          <label htmlFor="pwd-new">新密码</label>
          <input
            id="pwd-new"
            type="password"
            className="bh-input"
            placeholder="至少 6 位"
            value={pwd.next}
            onChange={(e) => setPwd({ ...pwd, next: e.target.value })}
          />
        </div>
      </Modal>

      <Modal
        open={dialog === 'aiKey'}
        title="AI 服务商 Key"
        onClose={() => setDialog(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setDialog(null)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={saveAiKey}>
              保存
            </button>
          </>
        }
      >
        <div className="bh-field">
          <label htmlFor="ai-key">API Key</label>
          <input
            id="ai-key"
            className="bh-input"
            placeholder="sk-..."
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
          />
        </div>
        <p className="bh-hint">仅保存在本机浏览器，用于演示 AI 讲题与判分。</p>
      </Modal>

      <Modal
        open={dialog === 'logout'}
        title="确认操作"
        onClose={() => setDialog(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setDialog(null)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={doLogout}>
              退出
            </button>
          </>
        }
      >
        <p className="bh-modal-text">退出后需要重新登录，确定退出吗？</p>
      </Modal>

      <Modal
        open={dialog === 'destroy'}
        title="确认操作"
        onClose={() => setDialog(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setDialog(null)}>
              取消
            </button>
            <button
              type="button"
              className="bh-btn bh-btn-grape"
              style={{ background: 'var(--err)', boxShadow: '0 4px 12px -4px rgba(239,68,68,.45)' }}
              onClick={doDestroy}
            >
              确定注销
            </button>
          </>
        }
      >
        <p className="bh-modal-text">
          注销会清除本机全部学习数据（答题记录、错题、日记等），且无法恢复。
        </p>
      </Modal>
    </main>
  )
}
