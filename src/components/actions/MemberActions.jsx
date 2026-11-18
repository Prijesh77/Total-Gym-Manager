import { useEffect, useMemo, useState } from 'react'
import { Snowflake } from 'lucide-react'
import { supabase, friendlyError } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { formatNPR, npToday } from '../../lib/format'
import { useDates } from '../../lib/useDates'
import { addDays, computeEndDate, computeMoney, durationLabel, moneyError, planChangeCredit } from '../../lib/membership'
import { PAYMENT_METHODS } from '../../lib/constants'
import Modal from '../Modal'
import Spinner from '../Spinner'
import { Alert, Field } from '../ui'
import MoneyFields, { emptyMoney } from './MoneyFields'
import ReceiptPanel from './ReceiptPanel'

// Common bits for building a receipt after an action.
function useReceiptBuilder() {
  const { gym, profile } = useAuth()
  const { mode } = useDates()
  return (member, membership, payment, balanceDue) => ({
    gym, member, membership, payment, balanceDue: Math.max(Number(balanceDue), 0),
    staffName: profile?.full_name || profile?.email, dateMode: mode,
  })
}

function useActivePlans(open) {
  const [plans, setPlans] = useState(null)
  useEffect(() => {
    if (!open) return
    setPlans(null)
    supabase.from('plans').select('*').eq('is_active', true).order('sort_order').order('price').then(({ data }) => setPlans(data || []))
  }, [open])
  return plans
}

function PlanPicker({ plans, value, onChange, exclude }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {plans.filter((p) => p.id !== exclude).map((p) => (
        <button type="button" key={p.id} onClick={() => onChange(p.id)}
          className={`rounded-lg border p-3 text-left ${value === p.id
            ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500 dark:bg-brand-900/30' : 'border-slate-300 dark:border-slate-700'}`}>
          <div className="flex justify-between gap-2 font-semibold"><span>{p.name}</span><span>{formatNPR(p.price)}</span></div>
          <div className="text-xs text-slate-500">{durationLabel(p.duration_value, p.duration_unit)}</div>
        </button>
      ))}
    </div>
  )
}

function Footer({ busy, label, onCancel }) {
  return (
    <div className="flex justify-end gap-3 pt-2">
      <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
      <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : label}</button>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Renew                                                              */
/* ------------------------------------------------------------------ */
export function RenewModal({ open, member: m, onClose, onDone }) {
  const { fmt } = useDates()
  const plans = useActivePlans(open)
  const buildReceipt = useReceiptBuilder()
  const [planId, setPlanId] = useState('')
  const [form, setForm] = useState(emptyMoney)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (!open || !plans) return
    setPlanId(plans.find((p) => p.id === m.plan_id)?.id || plans[0]?.id || '')
    setForm(emptyMoney()); setError(''); setResult(null)
  }, [open, plans, m.plan_id])

  const plan = plans?.find((p) => p.id === planId)
  const today = npToday()
  // Same rule as the database: continue after the current end date if still active.
  const start = m.end_date && m.end_date >= today ? addDays(m.end_date, 1) : today
  const end = plan ? computeEndDate(start, plan.duration_value, plan.duration_unit) : null
  const money = computeMoney(Number(plan?.price || 0), form)

  async function save(e) {
    e.preventDefault()
    const err = !plan ? 'Choose a plan.' : moneyError(money, form)
    if (err) return setError(err)
    setBusy(true); setError('')
    const { data, error } = await supabase.rpc('renew_membership', {
      p_member_id: m.id, p_plan_id: plan.id, p_discount: money.discount, p_paid: money.paid,
      p_method: money.paid > 0 ? form.method : null, p_note: form.note.trim() || null,
    })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    setResult(buildReceipt(m, data.membership, data.payment, data.balance_due))
  }

  const close = () => { if (result) onDone(); else onClose() }

  return (
    <Modal open={open} onClose={close} title={result ? 'Membership renewed' : `Renew ${m.full_name}`} size={result ? 'lg' : 'md'}>
      {result ? <ReceiptPanel title={`Renewed until ${fmt(result.membership.end_date)}`} data={result} onDone={onDone} /> : !plans ? <Spinner /> : (
        <form onSubmit={save} className="space-y-5">
          <Field label="Plan"><PlanPicker plans={plans} value={planId} onChange={setPlanId} /></Field>
          {plan && (
            <div className="rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm text-brand-900 dark:border-brand-900 dark:bg-brand-900/20 dark:text-brand-100">
              New period: <b>{fmt(start)}</b> → <b>{fmt(end)}</b>
              <div className="text-xs opacity-80">
                {start === today ? 'Starts today because the current membership has ended.' : 'Starts the day after the current membership ends, so no days are lost.'}
              </div>
            </div>
          )}
          <MoneyFields form={form} setForm={setForm} money={money}
            lines={plan ? [{ label: `${plan.name} (${durationLabel(plan.duration_value, plan.duration_unit)})`, amount: plan.price }] : []} />
          <Alert>{error}</Alert>
          <Footer busy={busy} label="Renew membership" onCancel={onClose} />
        </form>
      )}
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Freeze                                                             */
/* ------------------------------------------------------------------ */
const FREEZE_PRESETS = [7, 15, 30, 60]

export function FreezeModal({ open, member: m, onClose, onDone }) {
  const { fmt } = useDates()
  const [days, setDays] = useState(15)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { if (open) { setDays(15); setReason(''); setError('') } }, [open])

  const today = npToday()
  const n = Number(days)

  async function save(e) {
    e.preventDefault()
    if (!Number.isInteger(n) || n < 1 || n > 365) return setError('Freeze for 1 to 365 days.')
    setBusy(true); setError('')
    const { error } = await supabase.rpc('freeze_membership', { p_member_id: m.id, p_days: n, p_reason: reason.trim() || null })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    onDone()
  }

  return (
    <Modal open={open} onClose={onClose} title={`Freeze ${m.full_name}'s membership`} size="sm">
      <form onSubmit={save} className="space-y-5">
        <Field label="Pause for how many days?">
          <div className="mb-2 flex flex-wrap gap-2">
            {FREEZE_PRESETS.map((d) => (
              <button type="button" key={d} onClick={() => setDays(d)}
                className={`rounded-lg border px-3 py-1.5 text-sm ${n === d
                  ? 'border-brand-500 bg-brand-50 font-medium text-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
                  : 'border-slate-300 dark:border-slate-700'}`}>{d} days</button>
            ))}
          </div>
          <input className="input w-32" type="number" min="1" max="365" value={days} onChange={(e) => setDays(e.target.value)} aria-label="Days" />
        </Field>
        <Field label="Reason (optional)">
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. travelling, injury, exams" />
        </Field>
        {n >= 1 && (
          <div className="flex gap-2 rounded-lg bg-slate-100 p-3 text-sm dark:bg-slate-800">
            <Snowflake size={18} className="mt-0.5 shrink-0 text-slate-500" />
            <div>
              Frozen from <b>today</b> until <b>{fmt(addDays(today, n))}</b>.
              {m.end_date && <> The end date moves from {fmt(m.end_date)} to <b>{fmt(addDays(m.end_date, n))}</b>.</>}
              <div className="mt-1 text-xs text-slate-500">You can unfreeze early; unused days are given back.</div>
            </div>
          </div>
        )}
        <Alert>{error}</Alert>
        <Footer busy={busy} label={`Freeze for ${n || 0} days`} onCancel={onClose} />
      </form>
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Change / upgrade plan                                              */
/* ------------------------------------------------------------------ */
export function ChangePlanModal({ open, member: m, onClose, onDone }) {
  const { fmt } = useDates()
  const plans = useActivePlans(open)
  const buildReceipt = useReceiptBuilder()
  const [current, setCurrent] = useState(undefined)
  const [planId, setPlanId] = useState('')
  const [form, setForm] = useState(emptyMoney)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const today = npToday()

  useEffect(() => {
    if (!open) return
    setCurrent(undefined); setPlanId(''); setForm(emptyMoney()); setError(''); setResult(null)
    supabase.from('memberships').select('*').eq('member_id', m.id).in('status', ['active', 'frozen'])
      .lte('start_date', today).gte('end_date', today).order('end_date').limit(1)
      .then(({ data }) => setCurrent(data?.[0] ?? null))
  }, [open, m.id, today])

  const plan = plans?.find((p) => p.id === planId)
  const credit = useMemo(() => planChangeCredit(current, today), [current, today])
  const money = computeMoney(Number(plan?.price || 0), form, credit)
  const frozenNow = current?.status === 'frozen' && current.freeze_until > today

  async function save(e) {
    e.preventDefault()
    const err = !plan ? 'Choose the new plan.' : moneyError(money, form)
    if (err) return setError(err)
    setBusy(true); setError('')
    const { data, error } = await supabase.rpc('change_plan', {
      p_member_id: m.id, p_plan_id: plan.id, p_discount: money.discount, p_paid: money.paid,
      p_method: money.paid > 0 ? form.method : null, p_note: form.note.trim() || null,
    })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    setResult(buildReceipt(m, data.membership, data.payment, data.balance_due))
  }

  const close = () => { if (result) onDone(); else onClose() }
  const loading = !plans || current === undefined

  return (
    <Modal open={open} onClose={close} title={result ? 'Plan changed' : `Change plan for ${m.full_name}`} size={result ? 'lg' : 'md'}>
      {result ? <ReceiptPanel title={`Now on ${result.membership.plan_name} until ${fmt(result.membership.end_date)}`} data={result} onDone={onDone} />
        : loading ? <Spinner />
          : !current || frozenNow ? (
            <div className="space-y-4">
              <Alert type="warn">{frozenNow
                ? 'This membership is frozen. Unfreeze it first, then change the plan.'
                : 'There is no membership running today. Use Renew instead.'}</Alert>
              <div className="flex justify-end"><button className="btn-secondary" onClick={onClose}>Close</button></div>
            </div>
          ) : (
            <form onSubmit={save} className="space-y-5">
              <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
                Current: <b>{current.plan_name}</b>, {fmt(current.start_date)} → {fmt(current.end_date)}.
                <div className="text-xs text-slate-500">It ends yesterday; the new plan starts today. Unused days are worth <b>{formatNPR(credit)}</b>, taken off the new price.</div>
              </div>
              <Field label="New plan"><PlanPicker plans={plans} value={planId} onChange={setPlanId} exclude={current.plan_id} /></Field>
              {plan && (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  New period: <b>{fmt(today)}</b> → <b>{fmt(computeEndDate(today, plan.duration_value, plan.duration_unit))}</b>
                </p>
              )}
              <MoneyFields form={form} setForm={setForm} money={money}
                lines={plan ? [{ label: `${plan.name} (${durationLabel(plan.duration_value, plan.duration_unit)})`, amount: plan.price }] : []} />
              {credit > money.credit && plan && (
                <Alert type="info">Only {formatNPR(money.credit)} of the {formatNPR(credit)} credit can be used, because the new plan costs less.</Alert>
              )}
              <Alert>{error}</Alert>
              <Footer busy={busy} label="Change plan" onCancel={onClose} />
            </form>
          )}
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Record payment against a membership with dues                      */
/* ------------------------------------------------------------------ */
export function PaymentModal({ open, member: m, onClose, onDone }) {
  const { fmt } = useDates()
  const buildReceipt = useReceiptBuilder()
  const [dues, setDues] = useState(null) // [{ membership, due }]
  const [msId, setMsId] = useState('')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('cash')
  const [paidOn, setPaidOn] = useState(npToday())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (!open) return
    setDues(null); setMethod('cash'); setPaidOn(npToday()); setNote(''); setError(''); setResult(null)
    Promise.all([
      supabase.from('memberships').select('*').eq('member_id', m.id).neq('status', 'cancelled').order('start_date'),
      supabase.from('payments').select('membership_id, amount').eq('member_id', m.id),
    ]).then(([ms, pay]) => {
      const paid = {}
      for (const p of pay.data || []) paid[p.membership_id] = (paid[p.membership_id] || 0) + Number(p.amount)
      const list = (ms.data || [])
        .map((x) => ({ membership: x, due: Math.round((Number(x.total_amount) - (paid[x.id] || 0)) * 100) / 100 }))
        .filter((x) => x.due > 0)
      setDues(list)
      setMsId(list[0]?.membership.id || '')
      setAmount(list[0] ? String(list[0].due) : '')
    })
  }, [open, m.id])

  const sel = dues?.find((d) => d.membership.id === msId)

  async function save(e) {
    e.preventDefault()
    const a = Number(amount)
    if (!sel) return setError('Choose which membership this payment is for.')
    if (!(a > 0)) return setError('Enter the amount received.')
    if (a > sel.due) return setError(`That is more than the ${formatNPR(sel.due)} due on this membership.`)
    if (paidOn > npToday()) return setError('Payment date cannot be in the future.')
    setBusy(true); setError('')
    const { data, error } = await supabase.from('payments')
      .insert({ member_id: m.id, membership_id: sel.membership.id, amount: a, method, paid_on: paidOn, note: note.trim() || 'Due payment' })
      .select().single()
    setBusy(false)
    if (error) return setError(friendlyError(error))
    setResult(buildReceipt(m, sel.membership, data, sel.due - a))
  }

  const close = () => { if (result) onDone(); else onClose() }

  return (
    <Modal open={open} onClose={close} title={result ? 'Payment recorded' : `Record payment: ${m.full_name}`} size={result ? 'lg' : 'md'}>
      {result ? <ReceiptPanel title={`${formatNPR(result.payment.amount)} received`} data={result} onDone={onDone} />
        : !dues ? <Spinner />
          : dues.length === 0 ? (
            <div className="space-y-4">
              <Alert type="ok">{m.full_name} has no dues. To take money for a new period, use Renew.</Alert>
              <div className="flex justify-end"><button className="btn-secondary" onClick={onClose}>Close</button></div>
            </div>
          ) : (
            <form onSubmit={save} className="space-y-5">
              <Field label="For">
                <div className="space-y-2">
                  {dues.map(({ membership: x, due }) => (
                    <label key={x.id} className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3 text-sm ${msId === x.id
                      ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20' : 'border-slate-300 dark:border-slate-700'}`}>
                      <span className="flex items-center gap-2">
                        <input type="radio" checked={msId === x.id} onChange={() => { setMsId(x.id); setAmount(String(due)) }} />
                        <span><b>{x.plan_name}</b> <span className="text-slate-500">{fmt(x.start_date)} → {fmt(x.end_date)}</span></span>
                      </span>
                      <span className="whitespace-nowrap font-semibold text-red-600 dark:text-red-400">{formatNPR(due)} due</span>
                    </label>
                  ))}
                </div>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Amount (Rs.)"><input className="input" type="number" min="1" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
                <Field label="Date"><input className="input" type="date" max={npToday()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></Field>
              </div>
              <Field label="Payment method">
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_METHODS.map((pm) => (
                    <button type="button" key={pm.value} onClick={() => setMethod(pm.value)}
                      className={`rounded-lg border px-3 py-1.5 text-sm ${method === pm.value
                        ? 'border-brand-500 bg-brand-50 font-medium text-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
                        : 'border-slate-300 dark:border-slate-700'}`}>{pm.label}</button>
                  ))}
                </div>
              </Field>
              <Field label="Note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. eSewa ref. no." /></Field>
              {sel && Number(amount) > 0 && Number(amount) <= sel.due && (
                <p className="text-sm text-slate-500">
                  {Number(amount) === sel.due ? 'This clears the due on this membership.' : `${formatNPR(sel.due - Number(amount))} will still be due.`}
                </p>
              )}
              <Alert>{error}</Alert>
              <Footer busy={busy} label="Record payment" onCancel={onClose} />
            </form>
          )}
    </Modal>
  )
}
