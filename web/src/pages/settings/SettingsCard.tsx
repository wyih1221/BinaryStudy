import type { ReactNode } from 'react'
import dashboardStyles from '../dashboard/DashboardPage.module.css'

export function SettingsCard({
  id,
  title,
  action,
  desc,
  children,
}: {
  id?: string
  title: string
  action?: ReactNode
  desc?: string
  children: ReactNode
}) {
  return (
    <section
      id={id}
      className={`v3-card ${dashboardStyles.panelCard}`}
    >
      <header className={`${dashboardStyles.panelHeader} flex items-center justify-between gap-3`}>
        <h2>{title}</h2>
        {action}
      </header>
      <div>
      {desc ? (
        <p className="mb-3 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
          {desc}
        </p>
      ) : null}
        {children}
      </div>
    </section>
  )
}
