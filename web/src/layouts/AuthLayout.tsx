import type { ReactNode } from 'react'
import { Brand } from '../components/Brand/Brand'
import { SiteFooter } from '../components/SiteFooter/SiteFooter'
import { ThemeToggle } from '../components/ThemeToggle/ThemeToggle'
import styles from './AuthLayout.module.css'

interface AuthLayoutProps {
  title: string
  subtitle: string
  children: ReactNode
  footer?: ReactNode
}

export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  return (
    <main className={styles.wrap}>
      <div className={styles.card}>
        <Brand />
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.sub}>{subtitle}</p>
        {children}
        {footer ? <div className={styles.foot}>{footer}</div> : null}
      </div>
      <ThemeToggle />
      <SiteFooter />
    </main>
  )
}
