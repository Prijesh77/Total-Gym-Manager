import Modal from './Modal'

// Confirmation before deleting, freezing, disabling etc.
export default function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', danger, busy, onConfirm, onCancel }) {
  return (
    <Modal open={open} onClose={busy ? undefined : onCancel} title={title} size="sm">
      <div className="space-y-5">
        <div className="text-sm text-slate-600 dark:text-slate-300">{message}</div>
        <div className="flex justify-end gap-3">
          <button className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm} disabled={busy}>
            {busy ? 'Please wait…' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  )
}
