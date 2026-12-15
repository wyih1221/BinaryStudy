import { AssistantFiles } from './AssistantFiles'
import { useReveal } from '../../lib/useReveal'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useLocalValue } from '../../lib/useLocalList'
import { useTheme } from '../../lib/theme'
import type { ThemeMode } from '../../lib/theme'
import { authApi } from '../../api/auth'
import type { AccountSettings } from '../../api/types'
import { USE_MOCK } from '../../lib/token'
import { updateAccountSettings, useAuth, writeAccount } from '../../stores/auth'
import { ASSISTANT_NAME_LIMIT, DEFAULT_ASSISTANT_NAME, useAssistantName, useSetAssistantName } from '../../stores/assistant'
import { usePracticeStore } from '../../stores/practice'

type Dialog = 'password' | 'aiKey' | 'logout' | 'destroy' | null

const THEMES: Array<{ mode: ThemeMode; label: string; desc: string; preview: string }> = [
  { mode: 'light', label: '浅色', desc: '米白纸卡', preview: 'linear-gradient(135deg, #fff, #eef2ff)' },
  { mode: 'dark', label: '深色', desc: '深靛夜色', preview: 'linear-gradient(135deg, #262646, #161629)' },
  { mode: 'system', label: '跟随系统', desc: '随系统切换', preview: 'linear-gradient(135deg, #fff 50%, #262646 50%)' },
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
  const contentRef = useReveal()
  const owner = useAuth((s) => s.user?.id)
  const settings = useAuth((s) => s.user?.settings)
  const [busy, setBusy] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const logout = useAuth((s) => s.logout)
  const navigate = useNavigate()
  const { hash } = useLocation()
  const { mode, setMode } = useTheme()
  const resetPractice = usePracticeStore((s) => s.reset)

  const [aiKey, setAiKey] = useLocalValue<string>('bh.aiKey', '')
  const [testingKey, setTestingKey] = useState(false)
  const assistantName = useAssistantName()
  const setAssistantName = useSetAssistantName()
  const [assistantDraft, setAssistantDraft] = useState(assistantName)
  useEffect(() => setAssistantDraft(assistantName), [assistantName])
  const assistantInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (hash === '#assistant-name') assistantInput.current?.focus()
  }, [hash])
  const [dialog, setDialog] = useState<Dialog>(null)

  const [keyDraft, setKeyDraft] = useState(aiKey)
  const [pwd, setPwd] = useState({ old: '', next: '' })

  async function runSave(action: () => Promise<boolean>, onSuccess: () => void) {
    if (busy) return
    setBusy(true)
    try {
      if (await action()) onSuccess()
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败', 'error')
    } finally {
      setBusy(false)
    }
  }

  function savePassword() {
    if (!USE_MOCK) {
      void runSave(
        () => writeAccount(() => authApi.changePassword(pwd.old, pwd.next)),
        () => { setPwd({ old: '', next: '' }); toast('密码已更新，请重新登录', 'ok') },
      )
      return
    }
    if (pwd.next.length < 6) {
      toast('新密码至少 6 位', 'error')
      return
    }
    setPwd({ old: '', next: '' })
    setDialog(null)
    toast('密码已更新（演示环境不会真正校验原密码）', 'ok')
  }

  function saveAiKey() {
    const key = keyDraft.trim()
    if (!USE_MOCK) {
      void runSave(
        () => writeAccount(() => authApi.saveAIKey(key)),
        () => {
          setKeyDraft('')
          setDialog(null)
          if (!key) {
            toast('API Key 已移除', 'ok')
            return
          }
          void testSavedAIKey()
        },
      )
      return
    }
    setAiKey(key)
    setDialog(null)
    toast('已保存到本机', 'ok')
  }

  async function testSavedAIKey() {
    setTestingKey(true)
    try {
      const result = await authApi.testAIKey()
      toast(result.message, 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '连接失败', 'error')
    } finally {
      setTestingKey(false)
    }
  }

  function doLogout() {
    logout()
    setDialog(null)
    toast('已退出登录')
    navigate('/login', { replace: true })
  }

  function doDestroy() {
    if (!USE_MOCK) {
      void runSave(
        () => writeAccount(() => authApi.deleteAccount(confirmation)),
        () => { setConfirmation(''); toast('账号已注销', 'ok') },
      )
      return
    }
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
      <div ref={contentRef} className="app-page-content">
        <div className="v3-page-head">
          <h1
            className="flex items-center gap-2 text-2xl font-extrabold v41-page-title"
            style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
          >
            <PageTitleIcon route="/settings" /><span>设置</span>
          </h1>
        </div>

        <Card title="AI 服务" desc={USE_MOCK ? "Key 只保存在本机浏览器" : "DeepSeek V4.1 Flash · Key 在服务端加密保存"}>
          <div className="flex flex-wrap items-center gap-3">
            <span
              className="min-w-0 flex-1 truncate rounded-xl px-3 py-2 text-[12px]"
              style={{
                background: 'var(--cream)',
                color: aiKey ? 'var(--ink)' : 'var(--ink-faint)',
                border: '1px solid var(--line)',
              }}
            >
              {USE_MOCK ? (aiKey ? '已配置 API Key' : '未配置 API Key') : (settings?.hasAIKey ? '已配置 API Key' : '未配置 API Key')}
            </span>
            <button
              type="button"
              onClick={() => {
                setKeyDraft(USE_MOCK ? aiKey : '')
                setDialog('aiKey')
              }}
              className="rounded-full px-4 py-2 text-[12px] font-bold text-white v41-btn-grape"
            >
              配置 Key
            </button>
            <button
              type="button"
              disabled={USE_MOCK || !settings?.hasAIKey || testingKey}
              onClick={testSavedAIKey}
              className="rounded-full px-4 py-2 text-[12px] font-bold v41-btn-clay-ghost"
            >
              {testingKey ? '测试中…' : '测试连接'}
            </button>
          </div>
          <form className="mt-4" onSubmit={(event) => {
            event.preventDefault()
            const value = assistantDraft.trim()
            if (!USE_MOCK) {
              void runSave(
                () => updateAccountSettings({ assistantName: value }),
                () => { setAssistantDraft(value || DEFAULT_ASSISTANT_NAME); toast('已保存助手名称', 'ok') },
              )
              return
            }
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
              <button type="submit" disabled={busy} className="bh-btn bh-btn-grape">保存名称</button>
            </div>
            <p className="bh-hint">留空并保存可恢复默认名称。</p>
          </form>
        </Card>

        {owner != null && (
          <Card title="助手指令与记忆" desc="保存后从下一条消息开始生效，所有对话共用。">
            <AssistantFiles key={owner} owner={String(owner)} />
          </Card>
        )}

        <Card title="外观">
          <div className="grid grid-cols-3 gap-4" role="group" aria-label="选择外观">
            {THEMES.map((t) => {
              const on = mode === t.mode
              return (
                <button
                  key={t.mode}
                  type="button"
                  aria-pressed={on}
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
                      background: t.preview,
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

        {!USE_MOCK && settings && (
          <Card title="学习与隐私">
            {([
              ['wrongbookAuto', '答错时自动加入错题本'],
              ['statsPublic', '公开学习统计'],
              ['rankOptIn', '参加排行榜'],
            ] satisfies Array<[keyof Pick<AccountSettings, 'wrongbookAuto' | 'statsPublic' | 'rankOptIn'>, string]>).map(([key, label]) => (
              <label key={key} className="mb-2 flex items-center gap-2">
                <input type="checkbox" checked={settings[key]} disabled={busy}
                  onChange={(event) => {
                    const checked = event.target.checked
                    void runSave(() => updateAccountSettings({ [key]: checked }), () => toast('设置已保存', 'ok'))
                  }}
                />
                {label}
              </label>
            ))}
          </Card>
        )}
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
              onClick={() => { setConfirmation(''); setDialog('destroy') }}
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
        open={dialog === 'password'}
        disablePointerDismissal
        title="修改密码"
        onClose={() => setDialog(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setDialog(null)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={savePassword}>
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
        disablePointerDismissal
        title="AI 服务商 Key"
        onClose={() => setDialog(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setDialog(null)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" disabled={busy} onClick={saveAiKey}>
              保存
            </button>
          </>
        }
      >
        <div className="bh-field">
          <label htmlFor="ai-key">API Key</label>
          <input
            id="ai-key" type="password"
            autoComplete="new-password"
            spellCheck={false}
            className="bh-input"
            placeholder="sk-..."
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
          />
        </div>
        <p className="bh-hint">{USE_MOCK ? '仅保存在本机浏览器。' : '输入新 Key 后保存可替换。留空并保存可移除。'}</p>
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
        disablePointerDismissal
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
              disabled={busy || (!USE_MOCK && !confirmation)} onClick={doDestroy}
            >
              确定注销
            </button>
          </>
        }
      >
        <p className="bh-modal-text">
          {USE_MOCK ? '注销会清除本机全部学习数据，且无法恢复。' : '注销后此账号无法登录，所有会话将失效。'}
        </p>
        {!USE_MOCK && (
          <div className="bh-field">
            <label htmlFor="destroy-password">当前密码</label>
            <input id="destroy-password" type="password" autoComplete="current-password" className="bh-input"
              value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          </div>
        )}
      </Modal>
    </main>
  )
}
