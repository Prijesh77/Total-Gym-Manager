import { formatNPR } from '../../lib/format'
import { PAYMENT_METHODS } from '../../lib/constants'
import { Field } from '../ui'

export const emptyMoney = () => ({ discount_type: 'amount', discount_value: '', amount_paid: '', paid_touched: false, method: 'cash', note: '' })

// Discount + amount paid + method + note, with a running summary.
// lines: [{ label, amount }] shown above the total. money: result of computeMoney().
export default function MoneyFields({ form, setForm, money, lines = [], showDiscount = true }) {
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
        {lines.map((l) => <Line key={l.label} label={l.label} value={formatNPR(l.amount)} />)}
        {money.discount > 0 && <Line label="Discount" value={`- ${formatNPR(money.discount)}`} cls="text-green-700 dark:text-green-400" />}
        {money.credit > 0 && <Line label="Credit from current plan" value={`- ${formatNPR(money.credit)}`} cls="text-green-700 dark:text-green-400" />}
        <div className="mt-1.5 border-t border-slate-200 pt-1.5 dark:border-slate-700">
          <Line label="Total" value={formatNPR(money.total)} bold />
        </div>
      </div>

      <div className={`grid gap-3 ${showDiscount ? 'grid-cols-2' : ''}`}>
        {showDiscount && (
          <Field label="Discount">
            <div className="flex">
              <input className="input rounded-r-none" type="number" min="0" step="any" value={form.discount_value} onChange={set('discount_value')} placeholder="0" />
              <select className="input w-20 rounded-l-none border-l-0 px-2" value={form.discount_type} onChange={set('discount_type')} aria-label="Discount type">
                <option value="amount">Rs.</option>
                <option value="percent">%</option>
              </select>
            </div>
          </Field>
        )}
        <Field label="Amount paid now (Rs.)">
          <input className="input" type="number" min="0" step="any" value={form.paid_touched ? form.amount_paid : Math.max(money.total, 0)}
            onChange={(e) => setForm({ ...form, amount_paid: e.target.value, paid_touched: true })} />
        </Field>
      </div>

      {money.paid > 0 && (
        <Field label="Payment method">
          <div className="flex flex-wrap gap-2">
            {PAYMENT_METHODS.map((m) => (
              <button type="button" key={m.value} onClick={() => setForm({ ...form, method: m.value })}
                className={`rounded-lg border px-3 py-1.5 text-sm ${form.method === m.value
                  ? 'border-brand-500 bg-brand-50 font-medium text-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
                  : 'border-slate-300 dark:border-slate-700'}`}>
                {m.label}
              </button>
            ))}
          </div>
        </Field>
      )}
      <Field label="Note (optional)">
        <input className="input" value={form.note} onChange={set('note')} placeholder="e.g. eSewa ref. no." />
      </Field>

      <div className={`flex items-center justify-between rounded-lg px-4 py-3 font-semibold ${money.due > 0
        ? 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300' : 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300'}`}>
        <span>{money.due > 0 ? 'Remaining due' : 'Fully paid'}</span>
        <span>{formatNPR(Math.max(money.due, 0))}</span>
      </div>
    </div>
  )
}

const Line = ({ label, value, bold, cls = '' }) => (
  <div className={`flex justify-between gap-3 py-0.5 ${bold ? 'font-bold' : ''} ${cls}`}><span>{label}</span><span className="whitespace-nowrap">{value}</span></div>
)
