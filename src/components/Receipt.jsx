import { Dumbbell } from 'lucide-react'
import { formatDate, formatNPR } from '../lib/format'
import { methodLabel } from '../lib/constants'
import { receiptLines } from '../lib/receipt'

// On-screen receipt. Wrapped in #print-area so window.print() prints only this.
export default function Receipt({ data: r }) {
  const d = (v) => formatDate(v, r.dateMode)
  return (
    <div id="print-area" className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 text-slate-900 dark:border-slate-700">
      <div className="flex items-start gap-3 border-b border-slate-200 pb-4">
        {r.gym.logo_url
          ? <img src={r.gym.logo_url} alt="" className="h-12 w-12 rounded-lg object-cover" />
          : <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-slate-900 text-white"><Dumbbell size={22} /></div>}
        <div className="min-w-0 text-sm">
          <div className="text-base font-bold">{r.gym.name}</div>
          {r.gym.address && <div className="text-slate-500">{r.gym.address}</div>}
          <div className="text-slate-500">{[r.gym.phone, r.gym.email].filter(Boolean).join(' · ')}</div>
          {r.gym.pan_vat && <div className="text-slate-500">PAN/VAT: {r.gym.pan_vat}</div>}
        </div>
      </div>

      <h3 className="my-4 text-center text-sm font-bold tracking-widest">{r.payment ? 'PAYMENT RECEIPT' : 'MEMBERSHIP INVOICE'}</h3>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <Item label="Receipt no." value={r.payment?.receipt_no || '—'} />
        <Item label="Date" value={d(r.payment?.paid_on || r.membership.start_date)} />
        <Item label="Member" value={r.member.full_name} />
        <Item label="Member ID" value={r.member.member_code} />
        <Item label="Phone" value={r.member.phone} />
        {r.payment && <Item label="Payment method" value={methodLabel(r.payment.method)} />}
      </dl>

      <table className="mt-5 w-full text-sm">
        <thead>
          <tr className="bg-slate-100 text-left text-xs">
            <th className="px-2 py-1.5">Description</th><th className="px-2 py-1.5 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {receiptLines(r).map((l) => (
            <tr key={l.label} className="border-b border-slate-100">
              <td className="px-2 py-2">{l.label}</td>
              <td className="whitespace-nowrap px-2 py-2 text-right">{l.amount < 0 ? `- ${formatNPR(-l.amount)}` : formatNPR(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="ml-auto mt-3 w-60 space-y-1 text-sm">
        <Row label="Total" value={formatNPR(r.membership.total_amount)} bold />
        <Row label="Paid now" value={formatNPR(r.payment?.amount || 0)} />
        <Row label="Balance due" value={formatNPR(r.balanceDue)} bold cls={r.balanceDue > 0 ? 'text-red-600' : 'text-green-700'} />
      </div>

      <div className="mt-6 border-t border-slate-200 pt-3 text-xs text-slate-500">
        {r.staffName && <div>Received by: {r.staffName}</div>}
        <div className="mt-2 text-center">Thank you! Stay strong.</div>
      </div>
    </div>
  )
}

const Item = ({ label, value }) => (
  <div className="min-w-0">
    <dt className="text-xs text-slate-500">{label}</dt>
    <dd className="break-words font-semibold">{value}</dd>
  </div>
)

const Row = ({ label, value, bold, cls = '' }) => (
  <div className={`flex justify-between ${bold ? 'font-bold' : ''} ${cls}`}><span>{label}</span><span>{value}</span></div>
)
