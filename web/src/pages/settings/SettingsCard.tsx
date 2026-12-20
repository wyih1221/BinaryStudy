import type { ReactNode } from 'react'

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
      className="mb-5 scroll-mt-20 rounded-2xl p-5"
      style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          className="text-[15px] font-extrabold"
          style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
        >
          {title}
        </h2>
        {action}
      </div>
      {desc ? (
        <p className="mt-1 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
          {desc}
        </p>
      ) : null}
      <div className="mt-4">{children}</div>
    </section>
  )
}
