import clsx from 'clsx'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { SiteFooter } from '../SiteFooter/SiteFooter'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import styles from './AppShell.module.css'

interface AppShellProps {
  children: ReactNode
}

export function AppShell({ children }: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const { pathname } = useLocation()

  // 换页时自动收起抽屉，并回到顶部（否则会带着上一页的滚动位置进场，滚动渐显从中途开始）
  useEffect(() => {
    setDrawerOpen(false)
    window.scrollTo(0, 0)
  }, [pathname])

  // 抽屉打开时锁滚动，Esc 关闭
  useEffect(() => {
    const root = document.documentElement
    if (drawerOpen) root.classList.add('drawer-open')
    else root.classList.remove('drawer-open')

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      root.classList.remove('drawer-open')
    }
  }, [drawerOpen])

  return (
    <div className={styles.shell}>
      <div className={styles.chrome}>
      <Sidebar drawerOpen={drawerOpen} onCloseDrawer={() => setDrawerOpen(false)} />

      <div
        className={clsx('v41-drawer-mask', drawerOpen && 'is-on')}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />

      <button
        type="button"
        aria-label="打开菜单"
        aria-expanded={drawerOpen}
        onClick={() => setDrawerOpen(true)}
        className="v3-theme fixed left-4 top-4 z-30 inline-flex size-10 items-center justify-center rounded-xl md:hidden"
        style={{
          backgroundColor: 'var(--paper)',
          color: 'var(--ink)',
          boxShadow: 'var(--sh-2)',
        }}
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
          className="lucide size-5"
          aria-hidden="true"
        >
          <path d="M4 5h16" />
          <path d="M4 12h16" />
          <path d="M4 19h16" />
        </svg>
      </button>

      <Topbar />
      </div>

      {children}

      <div className={styles.chrome}><SiteFooter /></div>
    </div>
  )
}
