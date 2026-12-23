// From Uiverse.io by JohnnyCSilva - https://uiverse.io/JohnnyCSilva/bad-cheetah-74
// MIT License, Copyright (c) JohnnyCSilva (João Silva)
import clsx from 'clsx'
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
  formCard?: boolean
  brandInCard?: boolean
}

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  passwordLength = 0,
  showPassword = false,
  showThemeToggle = true,
  formCard = false,
  brandInCard = false,
}: AuthLayoutProps) {
  const [isTyping, setIsTyping] = useState(false)

  function updateFocus(event: FocusEvent<HTMLElement>) {
    const field = event.type === 'focus' ? event.target : event.relatedTarget
    setIsTyping(field instanceof HTMLInputElement && field.autocomplete !== 'current-password' && field.autocomplete !== 'new-password')
  }

  const brand = (
    <Link to="/" className={brandInCard ? styles.cardBrand : styles.brand} aria-label="二进制书房首页">
      <Brand size={32} />
    </Link>
  )

  return (
    <main className={styles.wrap}>
      <div className={styles.art} aria-hidden="true">
        <AnimatedCharacters isTyping={isTyping} passwordLength={passwordLength} showPassword={showPassword} />
      </div>
      {!brandInCard && brand}
      <section className={clsx(styles.content, formCard && styles.formContent)} onFocus={updateFocus} onBlur={updateFocus}>
        <div className={clsx(styles.card, formCard && styles.formCard)}>
          {brandInCard && brand}
          <h1 className={`v41-page-title ${styles.title}`}>{title}</h1>
          {subtitle ? <p className={styles.sub}>{subtitle}</p> : null}
          {children}
          {footer ? <div className={styles.foot}>{footer}</div> : null}
        </div>
        {showThemeToggle ? <ThemeToggle /> : null}
      </section>
      <SiteFooter />
    </main>
  )
}

export function AuthFieldIcon({ kind }: { kind: 'user' | 'email' | 'password' }) {
  if (kind === 'email') {
    return <svg width="20" height="20" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
      <path d="m30.853 13.87a15 15 0 0 0-29.729 4.082 15.1 15.1 0 0 0 12.876 12.918 15.6 15.6 0 0 0 2.016.13 14.85 14.85 0 0 0 7.715-2.145 1 1 0 1 0-1.031-1.711 13.007 13.007 0 1 1 5.458-6.529 2.149 2.149 0 0 1-4.158-.759v-10.856a1 1 0 0 0-2 0v1.726a8 8 0 1 0 .2 10.325 4.135 4.135 0 0 0 7.83.274 15.2 15.2 0 0 0 .823-7.455zM16 22a6 6 0 1 1 6-6 6.006 6.006 0 0 1-6 6z" />
    </svg>
  }
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'password' ? <>
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 1 1 8 0v3" />
    </> : <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2" />
    </>}
  </svg>
}

export function PasswordVisibility({ visible, toggle }: { visible: boolean; toggle: () => void }) {
  return (
    <button type="button" className={styles.visibility} onClick={toggle}
      aria-label={visible ? '隐藏密码' : '显示密码'}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {visible ? (
          <path d="M10.7 5.1a10.8 10.8 0 0 1 11.2 6.6 1 1 0 0 1 0 .7 10.8 10.8 0 0 1-2.1 3.1M6.2 6.2a10.8 10.8 0 0 0-4.1 5.5 1 1 0 0 0 0 .7 10.8 10.8 0 0 0 15.7 4.7M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" />
        ) : <>
          <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
          <circle cx="12" cy="12" r="3" />
        </>}
      </svg>
    </button>
  )
}
