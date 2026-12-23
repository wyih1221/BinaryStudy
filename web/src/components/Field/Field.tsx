import clsx from 'clsx'
import { forwardRef, useId } from 'react'
import type { CSSProperties, InputHTMLAttributes, ReactNode } from 'react'
import styles from './Field.module.css'

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  error?: string
  hint?: string
  leading?: ReactNode
  trailing?: ReactNode
  wave?: boolean
}

export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, error, hint, leading, trailing, wave = false, className, id, ...rest },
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
      placeholder={wave ? ' ' : rest.placeholder}
      aria-label={wave ? label : rest['aria-label']}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy}
      className={clsx(styles.input, wave ? styles.waveInput : !leading && 'bs-text-input',
        !leading && trailing && styles.withTrailing, className)}
    />
  )

  const message = error ? (
    <p className={styles.error} id={`${inputId}-err`}>{error}</p>
  ) : hint ? (
    <p className={styles.hint} id={`${inputId}-hint`}>{hint}</p>
  ) : null

  if (wave) {
    return (
      <div className={clsx(styles.field, styles.waveField)}>
        <div className={styles.waveControl}>
          {input}
          <span className={styles.waveBar} aria-hidden="true" />
          <label className={styles.waveLabel} htmlFor={inputId} aria-hidden="true">
            {Array.from(label, (char, index) => (
              <span className={styles.waveChar} key={index} style={{ '--index': index } as CSSProperties}>{char}</span>
            ))}
          </label>
          {trailing && <div className={styles.trailing}>{trailing}</div>}
        </div>
        {message}
      </div>
    )
  }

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
      {message}
    </div>
  )
})
