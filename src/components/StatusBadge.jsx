import { STATUS } from '../lib/status'

export default function StatusBadge({ status }) {
  const s = STATUS[status] || STATUS.none
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>
}
