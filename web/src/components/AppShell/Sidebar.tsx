import clsx from 'clsx'
import { Link, useLocation } from 'react-router-dom'
import { useTheme } from '../../lib/theme'
import { useAuth } from '../../stores/auth'
import { learningNav, toolNav } from './navData'
import type { NavItem } from './navData'

function NavIcon({ icon, active }: { icon: string; active: boolean }) {
  const cls = icon.match(/class="([^"]*)"/)?.[1] ?? 'size-[18px] shrink-0'
  const inner = icon.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={active ? 2.5 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cls}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: inner }}
    />
  )
}

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <Link className={clsx('v41-nav-item', active && 'active')} to={item.href}>
      <NavIcon icon={item.icon} active={active} />
      <span className="flex-1">{item.label}</span>
    </Link>
  )
}

const THEME_ICON = {
  light:
    '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path>',
  dark: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9"></path>',
  system:
    '<rect width="20" height="14" x="2" y="3" rx="2"></rect><line x1="8" x2="16" y1="21" y2="21"></line><line x1="12" x2="12" y1="17" y2="21"></line>',
}

const THEME_TITLE = {
  light: '浅色（点击切到深色）',
  dark: '深色（点击切到跟随系统）',
  system: '跟随系统（点击切到浅色）',
}

interface SidebarProps {
  drawerOpen: boolean
  onCloseDrawer: () => void
}

export function Sidebar({ drawerOpen, onCloseDrawer }: SidebarProps) {
  const { pathname } = useLocation()
  const { mode, setMode } = useTheme()
  const user = useAuth((s) => s.user)
  const logout = useAuth((s) => s.logout)

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`)

  function cycleTheme() {
    setMode(mode === 'system' ? 'light' : mode === 'light' ? 'dark' : 'system')
  }

  return (
    <aside
      className={clsx(
        'v3-theme fixed left-0 top-0 bottom-0 z-30 w-[260px] md:block',
        'v41-rail v41-drawer',
        !drawerOpen && 'hidden',
        drawerOpen && 'is-open',
      )}
      style={{
        borderRight: 0,
        boxShadow: '6px 0 18px -14px rgba(16,24,40,.20)',
        backgroundColor: 'var(--cream)',
      }}
      onMouseEnter={() => document.documentElement.classList.add('rail-open')}
      onMouseLeave={() => document.documentElement.classList.remove('rail-open')}
    >
      <div
        className="v41-sidebar v3-theme flex h-full flex-col v41-scroll-thin"
        style={{ backgroundColor: 'var(--cream)' }}
      >
        <div className="px-4 pt-4 pb-2 v41-side-brand">
          <Link className="flex items-center gap-2.5" to="/dashboard" onClick={onCloseDrawer}>
            <span className="v41-brand-logo" aria-hidden="true" />
            <div className="leading-tight">
              <div
                className="text-[17px] font-extrabold tracking-tight"
                style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
              >
                二进制书房
              </div>
            </div>
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 v41-scroll-thin scroll-fade-y">
          <div className="v41-sidebar-group">
            <p className="v41-sidebar-group-title">
              <span className="v41-g-ico">📚</span>
              <span className="v41-g-txt">学习</span>
            </p>
            {learningNav.map((item) => (
              <NavLink key={item.href} item={item} active={isActive(item.href)} />
            ))}
          </div>

          <div className="v41-sidebar-group">
            <p className="v41-sidebar-group-title v41-sidebar-more-toggle">
              <span className="v41-g-ico">🧰</span>
              <span className="v41-g-txt">小工具</span>
            </p>
            <div className="flex flex-col">
              {toolNav.map((item) => (
                <NavLink key={item.href} item={item} active={isActive(item.href)} />
              ))}
            </div>
          </div>
        </nav>

        <div
          className="px-3 pb-4 pt-3 v41-side-foot"
          style={{ borderTop: '2px solid var(--line)' }}
        >
          <div
            className="flex items-center gap-2 p-2 rounded-xl"
            style={{
              backgroundColor: 'var(--grape-soft)',
              border: 0,
              boxShadow: '0 2px 10px -4px rgba(16,24,40,.10)',
            }}
          >
            <Link
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-0.5 transition-all"
              to="/settings"
              style={{ border: 0 }}
              onClick={onCloseDrawer}
            >
              <div
                className="flex shrink-0 items-center justify-center rounded-full overflow-hidden"
                style={{ width: 36, height: 36 }}
              >
                <img
                  src="/images/avatar.jpg"
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 9999 }}
                />
              </div>
              <div className="min-w-0 flex-1 leading-tight">
                <p
                  className="text-[13px] font-bold truncate"
                  title={user?.username ?? '弥彦'}
                  style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
                >
                  {user?.username ?? '弥彦'}
                </p>
              </div>
            </Link>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                aria-label="切换主题模式"
                title={THEME_TITLE[mode]}
                onClick={cycleTheme}
                className="flex size-8 shrink-0 items-center justify-center rounded-lg transition-all duration-150"
                style={{ backgroundColor: 'var(--paper)', color: 'var(--ink-soft)' }}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="lucide size-3.5"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: THEME_ICON[mode] }}
                />
              </button>
              <button
                type="button"
                aria-label="退出登录"
                title="退出登录"
                onClick={logout}
                className="flex size-8 shrink-0 items-center justify-center rounded-lg transition-all"
                style={{ backgroundColor: 'var(--paper)', color: 'var(--ink-faint)' }}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="lucide size-3.5"
                  aria-hidden="true"
                >
                  <path d="m16 17 5-5-5-5" />
                  <path d="M21 12H9" />
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  )
}
