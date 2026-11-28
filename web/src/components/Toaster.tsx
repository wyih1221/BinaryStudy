import { useEffect, useState } from 'react'
import { useToastStore } from '../lib/toast'
import type { ToastType } from '../lib/toast'

function ToastItem({ message, type }: { message: string; type?: ToastType }) {
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <div className={`bh-toast${shown ? ' is-in' : ''}${type ? ` is-${type}` : ''}`}>
      {message}
    </div>
  )
}

export function Toaster() {
  const items = useToastStore((s) => s.items)
  if (!items.length) return null

  return (
    <div className="bh-toast-box">
      {items.map((t) => (
        <ToastItem key={t.id} message={t.message} type={t.type} />
      ))}
    </div>
  )
}
