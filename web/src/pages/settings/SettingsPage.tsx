import { AIModelsCard } from './AIModelsCard'
import { AssistantFiles } from './AssistantFiles'
import { ProfileCard } from './ProfileCard'
import { useReveal } from '../../lib/useReveal'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useEffect, useRef, useState } from 'react'
import { SettingsCard as Card } from './SettingsCard'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useTheme } from '../../lib/theme'
import type { ThemeMode } from '../../lib/theme'
import { authApi } from '../../api/auth'
import type { AccountSettings } from '../../api/types'
import { USE_MOCK } from '../../lib/token'
import { updateAccountSettings, useAuth, writeAccount } from '../../stores/auth'
import { ASSISTANT_NAME_LIMIT, DEFAULT_ASSISTANT_NAME, useAssistantName, useSetAssistantName } from '../../stores/assistant'
import { usePracticeStore } from '../../stores/practice'
import { DEFAULT_BREAK_MINUTES, DEFAULT_FOCUS_MINUTES, MAX_BREAK_MINUTES, MAX_FOCUS_MINUTES } from '../focus/FocusTimerProvider'
import { SegmentedSlider } from '../../components/SegmentedSlider'
import styles from './SettingsPage.module.css'

type Dialog = 'password' | 'logout' | 'destroy' | null

const THEMES: Array<{ value: ThemeMode; label: string }> = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' },
]

const SECTIONS = [
  { id: 'profile', label: '个人资料' },
  { id: 'security', label: '账号与安全' },
  { id: 'appearance', label: '外观' },
  { id: 'learning', label: '学习偏好' },
  { id: 'ai-models', label: 'AI 助手' },
] as const
const PRIVACY_OPTIONS: Array<[keyof Pick<AccountSettings, 'statsPublic' | 'rankOptIn'>, string]> = [
  ['statsPublic', '公开学习统计'],
  ['rankOptIn', '参加排行榜'],
]

export function SettingsPage() {
  const contentRef = useReveal()
  const owner = useAuth((s) => s.user?.id)
  const settings = useAuth((s) => s.user?.settings)
  const [busy, setBusy] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const logout = useAuth((s) => s.logout)
  const navigate = useNavigate()
  const { hash, key } = useLocation()
  const section = hash === '#assistant-name' ? 'ai-models'
    : SECTIONS.find(({ id }) => hash === `#${id}`)?.id ?? 'profile'
  const { mode, setMode } = useTheme()
  const resetPractice = usePracticeStore((s) => s.reset)

  const assistantName = useAssistantName()
  const setAssistantName = useSetAssistantName()
  const [assistantDraft, setAssistantDraft] = useState(assistantName)
  useEffect(() => setAssistantDraft(assistantName), [assistantName])
  const assistantInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
    if (hash === '#assistant-name') assistantInput.current?.focus()
  }, [hash, key])
  const [dialog, setDialog] = useState<Dialog>(null)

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

  function savePreference(input: Partial<AccountSettings>) {
    void runSave(() => updateAccountSettings(input), () => toast('设置已保存', 'ok'))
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

        <div className={styles.layout}>
          <nav aria-label="设置分类" className={styles.navigation}>
            {SECTIONS.map(({ id, label }) => (
              <Link key={id} to={`#${id}`} aria-current={section === id ? 'page' : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          <div hidden={section !== 'profile'} className={styles.panel}>
            <ProfileCard key={owner} />
          </div>

          <div hidden={section !== 'security'} className={styles.panel}>
            <Card title="登录与安全">
              <div className={styles.rows}>
                <div className={styles.row}>
                  <span>登录密码</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPwd({ old: '', next: '' })
                      setDialog('password')
                    }}
                    className="bh-btn bh-btn-ghost"
                  >
                    修改密码
                  </button>
                </div>
                <div className={styles.row}>
                  <span>当前会话</span>
                  <button
                    type="button"
                    onClick={() => setDialog('logout')}
                    className="bh-btn bh-btn-ghost"
                  >
                    退出登录
                  </button>
                </div>
              </div>
            </Card>
            {!USE_MOCK && settings && (
              <Card title="隐私">
                <div className={styles.rows}>
                  {PRIVACY_OPTIONS.map(([setting, label]) => (
                    <label className={styles.row} key={setting}>
                      {label}
                      <input type="checkbox" checked={settings[setting]} disabled={busy}
                        onChange={(event) => savePreference({ [setting]: event.target.checked })} />
                    </label>
                  ))}
                </div>
              </Card>
            )}
            <Card title={USE_MOCK ? '本机数据' : '注销账号'}>
              <div className={styles.row}>
                <span>{USE_MOCK ? '清除本机保存的学习数据' : '注销后此账号将无法登录'}</span>
                <button
                  type="button"
                  onClick={() => { setConfirmation(''); setDialog('destroy') }}
                  className="bh-btn bh-btn-ghost"
                  style={{ color: 'var(--err)' }}
                >
                  {USE_MOCK ? '清除数据' : '注销账号'}
                </button>
              </div>
            </Card>
          </div>

          <div hidden={section !== 'ai-models'} className={styles.panel}>
            <AIModelsCard>
              <form style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--line)' }} onSubmit={(event) => {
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
            </AIModelsCard>

            {owner != null && (
              <Card title="助手指令与记忆">
                <AssistantFiles key={owner} owner={String(owner)} />
              </Card>
            )}
          </div>

          <div hidden={section !== 'appearance'} className={styles.panel}>
            <Card title="外观">
              <div className={styles.row}>
                <span>界面主题</span>
                <SegmentedSlider variant="gray" role="group" aria-label="界面主题">
                  {THEMES.map(({ value, label }) => (
                    <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}>
                      {label}
                    </button>
                  ))}
                </SegmentedSlider>
              </div>
            </Card>
          </div>

          <div hidden={section !== 'learning'} className={styles.panel}>
            <Card title="刷题">
              <div className={styles.rows}>
                <label className={styles.row}>
                  答题后默认展开解析
                  <input type="checkbox" checked={settings?.autoExpandAnalysis === true} disabled={busy || owner == null}
                    onChange={(event) => savePreference({ autoExpandAnalysis: event.target.checked })} />
                </label>
                {!USE_MOCK && settings && (
                  <label className={styles.row}>
                    答错时自动加入错题本
                    <input type="checkbox" checked={settings.wrongbookAuto} disabled={busy}
                      onChange={(event) => savePreference({ wrongbookAuto: event.target.checked })} />
                  </label>
                )}
              </div>
            </Card>
            {!USE_MOCK && settings && (
              <Card title="番茄钟">
                <form key={`${settings.focusMinutes}:${settings.breakMinutes}`} onSubmit={(event) => {
                  event.preventDefault()
                  const data = new FormData(event.currentTarget)
                  savePreference({ focusMinutes: Number(data.get('focusMinutes')), breakMinutes: Number(data.get('breakMinutes')) })
                }}>
                  <div className={styles.rows}>
                    <label className={styles.row}>
                      默认专注时长（分钟）
                      <input name="focusMinutes" type="number" min={1} max={MAX_FOCUS_MINUTES} required
                        defaultValue={settings.focusMinutes ?? DEFAULT_FOCUS_MINUTES} className={`bh-input ${styles.minutes}`} />
                    </label>
                    <label className={styles.row}>
                      默认休息时长（分钟）
                      <input name="breakMinutes" type="number" min={1} max={MAX_BREAK_MINUTES} required
                        defaultValue={settings.breakMinutes ?? DEFAULT_BREAK_MINUTES} className={`bh-input ${styles.minutes}`} />
                    </label>
                  </div>
                  <button type="submit" disabled={busy} className="bh-btn bh-btn-grape mt-4">保存时长</button>
                </form>
              </Card>
            )}
          </div>
        </div>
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
