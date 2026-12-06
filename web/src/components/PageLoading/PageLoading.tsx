import clsx from 'clsx'
import styles from './PageLoading.module.css'

export function PageLoading({ label, inShell = false }: { label: string; inShell?: boolean }) {
  return (
    <main className={clsx(styles.page, inShell && styles.inShell)}>
      <div role="status">
        <span className={styles.label}>{label}</span>
        <div className={styles.badge} aria-hidden="true">
          <div className={styles.flow}>
            <span />
            <span />
            <span />
          </div>
        </div>
      </div>
    </main>
  )
}
