import { useState } from 'react'
import type { FocusEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Brand } from '../components/Brand/Brand'
import { SiteFooter } from '../components/SiteFooter/SiteFooter'
import { ThemeToggle } from '../components/ThemeToggle/ThemeToggle'
import { AnimatedCharacters } from './AnimatedCharacters'
import styles from './AuthLayout.module.css'

interface AuthLayoutProps {
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  passwordLength?: number
  showPassword?: boolean
  showThemeToggle?: boolean
}

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  passwordLength = 0,
  showPassword = false,
  showThemeToggle = true,
}: AuthLayoutProps) {
  const [isTyping, setIsTyping] = useState(false)

  function updateFocus(event: FocusEvent<HTMLElement>) {
    const field = event.type === 'focus' ? event.target : event.relatedTarget
    setIsTyping(field instanceof HTMLInputElement && field.autocomplete !== 'current-password' && field.autocomplete !== 'new-password')
  }

  return (
    <main className={styles.wrap}>
      <div className={styles.art} aria-hidden="true">
        <AnimatedCharacters isTyping={isTyping} passwordLength={passwordLength} showPassword={showPassword} />
      </div>
      <Link to="/" className={styles.brand} aria-label="二进制书房首页">
        <Brand size={32} />
      </Link>
      <section className={styles.content} onFocus={updateFocus} onBlur={updateFocus}>
        <div className={styles.card}>
          <h1 className={styles.title}>{title}</h1>
          {subtitle ? <p className={styles.sub}>{subtitle}</p> : null}
          {children}
          {footer ? <div className={styles.foot}>{footer}</div> : null}
        </div>
        <div className={styles.meta}>
          {showThemeToggle ? <ThemeToggle /> : null}
          <SiteFooter />
        </div>
      </section>
    </main>
  )
}

export function PasswordVisibility({ visible, toggle }: { visible: boolean; toggle: () => void }) {
  return (
    <button type="button" className={styles.visibility} onClick={toggle}>
      {visible ? '隐藏密码' : '显示密码'}
    </button>
  )
}
