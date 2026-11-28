import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface ModalProps {
  open: boolean
  title: string
  onClose: () => void
  footer?: ReactNode
  children: ReactNode
}

/** 复用站点原有的 .bh-modal 样式，保持与旧站一致的弹窗外观 */
export function Modal({ open, title, onClose, footer, children }: ModalProps) {
  const [shown, setShown] = useState(false)

  useEffect(() => {
    if (!open) {
      setShown(false)
      return
    }
    const raf = requestAnimationFrame(() => setShown(true))
    document.documentElement.classList.add('bh-modal-open')

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)

    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKeyDown)
      document.documentElement.classList.remove('bh-modal-open')
    }
  }, [open, onClose])

  if (!open) return null

  // 挂到 body：与旧站 window.BH.modal 一致，遮罩才能盖住固定定位的顶栏与侧栏
  return createPortal(
    <div
      className={`bh-modal-mask${shown ? ' is-in' : ''}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="bh-modal" role="dialog" aria-modal="true">
        <div className="bh-modal-head">
          <h3 className="bh-modal-title">{title}</h3>
          <button type="button" className="bh-modal-x" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="bh-modal-body">{children}</div>
        {footer ? <div className="bh-modal-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}
