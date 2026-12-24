import type { ReactNode } from 'react'
import { Dialog } from '@base-ui/react/dialog'

interface ModalProps {
  open: boolean
  title?: string
  /** 标题下方的附加内容，例如切换器 */
  head?: ReactNode
  onClose: () => void
  onCloseComplete?: () => void
  footer?: ReactNode
  wide?: boolean
  compact?: boolean
  className?: string
  disablePointerDismissal?: boolean
  children: ReactNode
}

/**
 * 弹窗：外观沿用站点原有的 .bh-modal 皮肤，行为交给 Base UI。
 *
 * Base UI 负责的部分：焦点陷阱、Esc 关闭、点遮罩关闭、aria-modal / aria-labelledby、
 * 关闭后把焦点还给触发元素、打开时锁页面滚动。样式全靠 .bh-modal-* 加 data 属性，
 * 开关动画见 site-base.css 末尾的 [data-starting-style] / [data-ending-style]。
 */
export function Modal({ open, title, head, onClose, onCloseComplete, footer, wide, compact, className, disablePointerDismissal, children }: ModalProps) {
  const popupClass = ['bh-modal', wide && 'is-wide', compact && 'is-compact', className].filter(Boolean).join(' ')
  return (
    <Dialog.Root
      open={open}
      disablePointerDismissal={disablePointerDismissal}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onCloseComplete?.()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="bh-modal-mask" />
        <Dialog.Viewport className="bh-modal-viewport">
          <Dialog.Popup className={popupClass} aria-label={!title ? '日历详情' : undefined}>
            <div className="bh-modal-head">
              <div className="bh-modal-head-main">
                {title ? <Dialog.Title className="bh-modal-title">{title}</Dialog.Title> : null}
                {head}
              </div>
              <Dialog.Close className="bh-modal-x" aria-label="关闭">
                ×
              </Dialog.Close>
            </div>
            <div className="bh-modal-body">{children}</div>
            {footer ? <div className="bh-modal-foot">{footer}</div> : null}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
