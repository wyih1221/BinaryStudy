import type { ButtonHTMLAttributes } from 'react'
import styles from './DeleteIconButton.module.css'

type DeleteIconButtonProps = Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title' | 'onClick' | 'disabled'>

export function DeleteIconButton(props: DeleteIconButtonProps) {
  return (
    <button type="button" className={styles.button} {...props}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 6h18" />
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
        <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      </svg>
    </button>
  )
}
