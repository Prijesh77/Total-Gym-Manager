import { ArrowLeft } from 'lucide-react'

export function Field({ label, hint, children, className = '' }) {
  return (
    <div className={className}>
      {label && <label className="label">{label}</label>}
      {children}
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

export function Alert({ type = 'error', children }) {
  if (!children) return null
  const cls = {
    error: 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300',
    ok: 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300',
    info: 'bg-brand-50 text-brand-800 dark:bg-brand-900/30 dark:text-brand-200',
    warn: 'bg-orange-50 text-orange-800 dark:bg-orange-900/30 dark:text-orange-200',
  }[type]
  return <div className={`rounded-lg p-3 text-sm ${cls}`}>{children}</div>
}

// Footer used by every setup / settings section.
export function SectionFooter({ onBack, busy, submitLabel = 'Save', type = 'submit', onClick, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5 dark:border-slate-800">
      <div>
        {onBack && (
          <button type="button" className="btn-secondary" onClick={onBack}>
            <ArrowLeft size={16} /> Back
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {children}
        <button type={type} onClick={onClick} className="btn-primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </div>
  )
}
