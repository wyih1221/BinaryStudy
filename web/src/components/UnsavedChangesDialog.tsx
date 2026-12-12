import { Modal } from './Modal'

interface UnsavedChangesDialogProps {
  open: boolean
  description: string
  continueLabel: string
  saving: boolean
  saveDisabled?: boolean
  onContinue: () => void
  onDiscard: () => void
  onSave: () => void
}

export function UnsavedChangesDialog({
  open,
  description,
  continueLabel,
  saving,
  saveDisabled,
  onContinue,
  onDiscard,
  onSave,
}: UnsavedChangesDialogProps) {
  return (
    <Modal
      open={open}
      compact
      disablePointerDismissal
      title="离开前要保存修改吗？"
      onClose={onContinue}
      footer={
        <>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={saving} onClick={onContinue}>{continueLabel}</button>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={saving} onClick={onDiscard}>不保存</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={saving || saveDisabled} onClick={onSave}>{saving ? '保存中…' : '保存'}</button>
        </>
      }
    >
      <p className="bh-modal-text">{description}</p>
    </Modal>
  )
}
