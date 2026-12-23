import clsx from 'clsx'
import { forwardRef, useId } from 'react'
import type { InputHTMLAttributes, ReactNode } from 'react'
import styles from './Field.module.css'

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  error?: string
  hint?: string
  leading?: ReactNode
  trailing?: ReactNode
}

export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, error, hint, leading, trailing, className, id, ...rest },
  ref,
) {
  const autoId = useId()
  const inputId = id ?? autoId
  const describedBy = error ? `${inputId}-err` : hint ? `${inputId}-hint` : undefined
  const input = (
    <input
      {...rest}
      id={inputId}
      ref={ref}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy}
      className={clsx(!leading && 'bs-text-input', styles.input, !leading && trailing && styles.withTrailing, className)}
    />
  )

  return (
    <div className={clsx(styles.field, leading && styles.fieldWithLeading)}>
      <label className={styles.label} htmlFor={inputId}>
        {label}
      </label>
      {leading ? (
        <div className={clsx('bs-input-shell', styles.leadingControl)}>
          <span className={styles.leadingIcon} aria-hidden="true">{leading}</span>
          {input}
          {trailing && <div className={styles.trailing}>{trailing}</div>}
        </div>
      ) : trailing ? (
        <div className={styles.control}>
          {input}
          <div className={styles.trailing}>{trailing}</div>
        </div>
      ) : input}
      {error ? (
        <p className={styles.error} id={`${inputId}-err`}>
          {error}
        </p>
      ) : hint ? (
        <p className={styles.hint} id={`${inputId}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  )
})
