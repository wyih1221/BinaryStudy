import clsx from 'clsx'
import styles from './BackButton.module.css'

export function BackButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <button type="button" className={clsx(styles.button, className)} onClick={onClick}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 18l-6-6 6-6" />
      </svg>
      <span>返回</span>
    </button>
  )
}
