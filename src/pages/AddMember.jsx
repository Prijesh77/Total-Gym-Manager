import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Download, Printer, UserPlus } from 'lucide-react'
import { supabase, friendlyError } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatBS, formatNPR, npToday } from '../lib/format'
import { computeEndDate, daysBetween, durationLabel } from '../lib/membership'
import { useDates } from '../lib/useDates'
import { FITNESS_GOALS, GENDERS, PAYMENT_METHODS, RELATIONS, normalizePhone } from '../lib/constants'
import { downloadReceiptPdf } from '../lib/receipt'
import PhotoPicker from '../components/PhotoPicker'
import Receipt from '../components/Receipt'
import Spinner from '../components/Spinner'
import { Alert, Field } from '../components/ui'

const STEPS = ['Personal info', 'Emergency contact', 'Health info', 'Membership', 'Payment']

const initialForm = () => ({
  full_name: '', gender: '', date_of_birth: '', phone: '', email: '', address: '',
  emergency_name: '', emergency_relation: '', emergency_phone: '',
  height_cm: '', weight_kg: '', fitness_goal: '', medical_notes: '',
  plan_id: '', start_date: npToday(), trainer_id: '', shift: '',
  discount_type: 'amount', discount_value: '', amount_paid: '', paid_touched: false, method: 'cash', note: '',
})

export default function AddMember() {
  const { gym, profile } = useAuth()
  const { mode, fmt } = useDates()
  const [form, setForm] = useState(initialForm)
  const [photo, setPhoto] = useState(null)
  const [step, setStep] = useState(0)
  const [plans, setPlans] = useState(null)
  const [trainers, setTrainers] = useState([])
  const [dupe, setDupe] = useState(null) // existing member with same phone
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null) // receipt data after success

  useEffect(() => {
    Promise.all([
      supabase.from('plans').select('*').eq('is_active', true).order('sort_order').order('price'),
      supabase.from('trainers').select('id, full_name, specialization').eq('is_active', true).order('full_name'),
    ]).then(([p, t]) => {
      if (p.error) setError(friendlyError(p.error))
      setPlans(p.data || [])
      setTrainers(t.data || [])
      if (p.data?.length) setForm((f) => (f.plan_id ? f : { ...f, plan_id: p.data[0].id }))
    })
  }, [])

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const plan = plans?.find((p) => p.id === form.plan_id)

  // ---- money ----
  const money = useMemo(() => {
    const price = Number(plan?.price || 0)
    const admission = Number(plan?.admission_fee || 0)
    const gross = price + admission
    const dv = Number(form.discount_value || 0)
    const discount = Math.round(form.discount_type === 'percent' ? (gross * dv) / 100 : dv)
    const total = gross - discount
    const paid = form.paid_touched ? Number(form.amount_paid || 0) : total
    return { price, admission, gross, discount, total, paid, due: total - paid }
  }, [plan, form.discount_type, form.discount_value, form.amount_paid, form.paid_touched])

  const endDate = plan ? computeEndDate(form.start_date, plan.duration_value, plan.duration_unit) : null

  // ---- duplicate phone check ----
  async function checkPhone(raw = form.phone) {
    const phone = normalizePhone(raw)
    if (phone.length < 7) { setDupe(null); return null }
    const { data } = await supabase.from('members').select('id, member_code, full_name').eq('phone', phone).maybeSingle()
    setDupe(data || null)
    return data
  }

  // ---- validation per step ----
  async function validate(s) {
    const f = form
    if (s === 0) {
      if (!f.full_name.trim()) return 'Full name is required.'
      const phone = normalizePhone(f.phone)
      if (phone.length < 7) return 'Enter a valid phone number.'
      if (f.email && !/^\S+@\S+\.\S+$/.test(f.email.trim())) return 'Email address looks wrong.'
      if (f.date_of_birth && f.date_of_birth > npToday()) return 'Date of birth cannot be in the future.'
      const existing = await checkPhone()
      if (existing) return `This phone number already belongs to ${existing.full_name} (${existing.member_code}).`
    }
    if (s === 1 && f.emergency_phone && normalizePhone(f.emergency_phone).length < 7) return 'Emergency phone number looks wrong.'
    if (s === 2) {
      if (f.height_cm && (f.height_cm < 50 || f.height_cm > 250)) return 'Height should be in centimetres (50–250).'
      if (f.weight_kg && (f.weight_kg < 20 || f.weight_kg > 300)) return 'Weight should be in kilograms (20–300).'
    }
    if (s === 3) {
      if (!plan) return 'Choose a membership plan.'
      if (!f.start_date) return 'Choose a start date.'
    }
    if (s === 4) {
      if (money.discount < 0 || money.discount > money.gross) return 'Discount cannot be more than the total.'
      if (form.discount_type === 'percent' && Number(form.discount_value) > 100) return 'Discount cannot be more than 100%.'
      if (money.paid < 0 || money.paid > money.total) return `Amount paid must be between Rs. 0 and ${formatNPR(money.total)}.`
    }
    return ''
  }

  async function next(e) {
    e?.preventDefault()
    const msg = await validate(step)
    setError(msg)
    if (msg) return
    if (step < STEPS.length - 1) { setStep(step + 1); window.scrollTo(0, 0) } else submit()
  }

  async function submit() {
    setBusy(true); setError('')
    const nn = (v) => (v === '' || v == null ? null : v)
    const member = {
      full_name: form.full_name.trim(), gender: nn(form.gender), date_of_birth: nn(form.date_of_birth),
      phone: normalizePhone(form.phone), email: nn(form.email.trim()), address: nn(form.address.trim()),
      emergency_name: nn(form.emergency_name.trim()), emergency_relation: nn(form.emergency_relation),
      emergency_phone: nn(normalizePhone(form.emergency_phone)),
      height_cm: nn(form.height_cm), weight_kg: nn(form.weight_kg), fitness_goal: nn(form.fitness_goal),
      medical_notes: nn(form.medical_notes.trim()), trainer_id: nn(form.trainer_id), shift: nn(form.shift),
    }
    const { data, error } = await supabase.rpc('register_member', {
      p_member: member, p_plan_id: form.plan_id, p_start: form.start_date,
      p_discount: money.discount, p_paid: money.paid, p_method: money.paid > 0 ? form.method : null, p_note: nn(form.note.trim()),
    })
    if (error) { setBusy(false); return setError(friendlyError(error)) }

    let photoWarning = ''
    if (photo) {
      const path = `${gym.id}/${data.member.id}.jpg`
      const up = await supabase.storage.from('member-photos').upload(path, photo, { upsert: true, contentType: 'image/jpeg' })
      if (up.error) photoWarning = 'Member saved, but the photo could not be uploaded. You can add it from their profile.'
      else await supabase.from('members').update({ photo_url: path }).eq('id', data.member.id)
    }

    setBusy(false)
    setResult({
      gym, member: data.member, membership: data.membership, payment: data.payment,
      balanceDue: Number(data.balance_due), staffName: profile?.full_name || profile?.email, dateMode: mode, photoWarning,
    })
    window.scrollTo(0, 0)
  }

  function reset() {
    setForm({ ...initialForm(), plan_id: plans?.[0]?.id || '' })
    setPhoto(null); setStep(0); setResult(null); setDupe(null); setError('')
  }

  if (result) return <Success r={result} onAnother={reset} />
  if (!plans) return <Spinner />
  if (plans.length === 0) {
    return (
      <div className="card p-10 text-center">
        <p className="mb-4 text-slate-500">There are no active membership plans yet. An admin needs to add plans first.</p>
        <Link to="/plans" className="btn-primary">Go to Plans</Link>
      </div>
    )
  }

  const age = form.date_of_birth ? Math.floor(daysBetween(form.date_of_birth, npToday()) / 365.25) : null
  const bmi = form.height_cm && form.weight_kg ? (form.weight_kg / (form.height_cm / 100) ** 2).toFixed(1) : null

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-1 text-2xl font-bold">Add member</h1>
      <p className="mb-6 text-sm text-slate-500">Step {step + 1} of {STEPS.length} · {STEPS[step]}</p>

      {/* Stepper */}
      <ol className="mb-6 flex items-center">
        {STEPS.map((s, i) => (
          <li key={s} className={`flex items-center ${i < STEPS.length - 1 ? 'flex-1' : ''}`}>
            <button type="button" disabled={i >= step} onClick={() => { setStep(i); setError('') }} title={s}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold ${
                i < step ? 'border-brand-600 bg-brand-600 text-white'
                  : i === step ? 'border-brand-600 bg-white text-brand-700 dark:bg-slate-900 dark:text-brand-300'
                    : 'border-slate-300 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-900'}`}>
              {i < step ? <Check size={14} /> : i + 1}
            </button>
            <span className={`ml-2 hidden text-sm lg:inline ${i === step ? 'font-semibold' : 'text-slate-500'}`}>{s}</span>
            {i < STEPS.length - 1 && <div className={`mx-2 h-0.5 flex-1 ${i < step ? 'bg-brand-600' : 'bg-slate-200 dark:bg-slate-800'}`} />}
          </li>
        ))}
      </ol>

      <form onSubmit={next} className="card space-y-5 p-5 sm:p-8" noValidate>
        {step === 0 && (
          <>
            <PhotoPicker value={photo} onChange={setPhoto} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name *" className="sm:col-span-2">
                <input className="input" value={form.full_name} onChange={set('full_name')} placeholder="e.g. Sita Sharma" autoFocus />
              </Field>
              <Field label="Phone *" hint={dupe ? undefined : 'Must be unique. Used for WhatsApp reminders.'}>
                <input className="input" type="tel" inputMode="tel" value={form.phone} onChange={(e) => { set('phone')(e); setDupe(null) }}
                  onBlur={() => checkPhone()} placeholder="98XXXXXXXX" />
                {dupe && (
                  <p className="mt-1 text-xs text-red-600">
                    Already registered: <Link className="underline" to={`/members/${dupe.id}`}>{dupe.full_name} ({dupe.member_code})</Link>
                  </p>
                )}
              </Field>
              <Field label="Email">
                <input className="input" type="email" value={form.email} onChange={set('email')} />
              </Field>
              <Field label="Gender">
                <div className="flex gap-2">
                  {GENDERS.map((g) => (
                    <button type="button" key={g.value} onClick={() => setForm({ ...form, gender: form.gender === g.value ? '' : g.value })}
                      className={`flex-1 rounded-lg border px-3 py-2 text-sm ${form.gender === g.value
                        ? 'border-brand-500 bg-brand-50 font-medium text-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
                        : 'border-slate-300 dark:border-slate-700'}`}>
                      {g.label}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Date of birth" hint={form.date_of_birth ? `${age} years old${mode === 'both' ? ` · ${formatBS(form.date_of_birth)} BS` : ''}` : undefined}>
                <input className="input" type="date" max={npToday()} value={form.date_of_birth} onChange={set('date_of_birth')} />
              </Field>
              <Field label="Address" className="sm:col-span-2">
                <input className="input" value={form.address} onChange={set('address')} placeholder="Tole, City" />
              </Field>
            </div>
          </>
        )}

        {step === 1 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <p className="text-sm text-slate-500 sm:col-span-2">Who should we call in an emergency? (optional)</p>
            <Field label="Name" className="sm:col-span-2">
              <input className="input" value={form.emergency_name} onChange={set('emergency_name')} autoFocus />
            </Field>
            <Field label="Relation">
              <select className="input" value={form.emergency_relation} onChange={set('emergency_relation')}>
                <option value="">Select…</option>
                {RELATIONS.map((r) => <option key={r}>{r}</option>)}
              </select>
            </Field>
            <Field label="Phone">
              <input className="input" type="tel" inputMode="tel" value={form.emergency_phone} onChange={set('emergency_phone')} placeholder="98XXXXXXXX" />
            </Field>
          </div>
        )}

        {step === 2 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Height (cm)">
              <input className="input" type="number" min="50" max="250" step="0.1" value={form.height_cm} onChange={set('height_cm')} autoFocus />
            </Field>
            <Field label="Weight (kg)" hint={bmi ? `BMI ${bmi}` : undefined}>
              <input className="input" type="number" min="20" max="300" step="0.1" value={form.weight_kg} onChange={set('weight_kg')} />
            </Field>
            <Field label="Fitness goal" className="sm:col-span-2">
              <div className="grid gap-2 sm:grid-cols-3">
                {FITNESS_GOALS.map((g) => (
                  <button type="button" key={g.value} onClick={() => setForm({ ...form, fitness_goal: form.fitness_goal === g.value ? '' : g.value })}
                    className={`rounded-lg border px-3 py-2.5 text-sm ${form.fitness_goal === g.value
                      ? 'border-brand-500 bg-brand-50 font-medium text-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
                      : 'border-slate-300 dark:border-slate-700'}`}>
                    {g.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Medical notes / injuries" className="sm:col-span-2" hint="Trainers will see this. e.g. knee injury, asthma, blood pressure.">
              <textarea className="input" rows={3} value={form.medical_notes} onChange={set('medical_notes')} />
            </Field>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <Field label="Plan *">
              <div className="grid gap-2 sm:grid-cols-2">
                {plans.map((p) => (
                  <button type="button" key={p.id} onClick={() => setForm({ ...form, plan_id: p.id })}
                    className={`rounded-lg border p-3 text-left ${form.plan_id === p.id
                      ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500 dark:bg-brand-900/30' : 'border-slate-300 dark:border-slate-700'}`}>
                    <div className="flex justify-between gap-2 font-semibold"><span>{p.name}</span><span>{formatNPR(p.price)}</span></div>
                    <div className="text-xs text-slate-500">
                      {durationLabel(p.duration_value, p.duration_unit)}
                      {Number(p.admission_fee) > 0 ? ` · + ${formatNPR(p.admission_fee)} admission` : ''}
                    </div>
                  </button>
                ))}
              </div>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Start date *">
                <input className="input" type="date" value={form.start_date} onChange={set('start_date')} />
              </Field>
              <Field label="End date (automatic)">
                <div className="input bg-slate-50 font-medium dark:bg-slate-800/60">{endDate ? fmt(endDate) : '—'}</div>
              </Field>
              <Field label="Trainer (optional)">
                <select className="input" value={form.trainer_id} onChange={set('trainer_id')}>
                  <option value="">No trainer</option>
                  {trainers.map((t) => <option key={t.id} value={t.id}>{t.full_name}{t.specialization ? ` – ${t.specialization}` : ''}</option>)}
                </select>
              </Field>
              <Field label="Shift (optional)">
                <select className="input" value={form.shift} onChange={set('shift')}>
                  <option value="">Any time</option>
                  {(gym.shifts || []).map((s) => <option key={s.name} value={s.name}>{s.name} ({s.start}–{s.end})</option>)}
                </select>
              </Field>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <div className="rounded-lg bg-slate-50 p-4 text-sm dark:bg-slate-800/50">
              <Line label={`${plan.name} plan`} value={formatNPR(money.price)} />
              <Line label="Admission fee (one-time)" value={formatNPR(money.admission)} />
              {money.discount > 0 && <Line label="Discount" value={`- ${formatNPR(money.discount)}`} cls="text-green-700 dark:text-green-400" />}
              <div className="mt-2 border-t border-slate-200 pt-2 dark:border-slate-700">
                <Line label="Total" value={formatNPR(money.total)} bold />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Discount">
                <div className="flex">
                  <input className="input rounded-r-none" type="number" min="0" step="any" value={form.discount_value} onChange={set('discount_value')} placeholder="0" />
                  <select className="input w-24 rounded-l-none border-l-0" value={form.discount_type} onChange={set('discount_type')} aria-label="Discount type">
                    <option value="amount">Rs.</option>
                    <option value="percent">%</option>
                  </select>
                </div>
              </Field>
              <Field label="Amount paid now (Rs.)">
                <input className="input" type="number" min="0" step="any"
                  value={form.paid_touched ? form.amount_paid : money.total}
                  onChange={(e) => setForm({ ...form, amount_paid: e.target.value, paid_touched: true })} />
              </Field>
            </div>

            <Field label="Payment method">
              <div className="flex flex-wrap gap-2">
                {PAYMENT_METHODS.map((m) => (
                  <button type="button" key={m.value} onClick={() => setForm({ ...form, method: m.value })}
                    className={`rounded-lg border px-4 py-2 text-sm ${form.method === m.value
                      ? 'border-brand-500 bg-brand-50 font-medium text-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
                      : 'border-slate-300 dark:border-slate-700'}`}>
                    {m.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Note (optional)">
              <input className="input" value={form.note} onChange={set('note')} placeholder="e.g. eSewa ref. no., promo name" />
            </Field>

            <div className={`flex items-center justify-between rounded-lg p-4 font-semibold ${money.due > 0
              ? 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300' : 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300'}`}>
              <span>{money.due > 0 ? 'Remaining due' : 'Fully paid'}</span>
              <span className="text-lg">{formatNPR(Math.max(money.due, 0))}</span>
            </div>
          </div>
        )}

        <Alert>{error}</Alert>

        <div className="flex justify-between gap-3 border-t border-slate-200 pt-5 dark:border-slate-800">
          <button type="button" className="btn-secondary" disabled={step === 0 || busy} onClick={() => { setStep(step - 1); setError('') }}>
            <ArrowLeft size={16} /> Back
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {step < STEPS.length - 1
              ? <>Next <ArrowRight size={16} /></>
              : busy ? 'Saving…' : <><UserPlus size={16} /> Register member</>}
          </button>
        </div>
      </form>
    </div>
  )
}

const Line = ({ label, value, bold, cls = '' }) => (
  <div className={`flex justify-between py-0.5 ${bold ? 'text-base font-bold' : ''} ${cls}`}><span>{label}</span><span>{value}</span></div>
)

function Success({ r, onAnother }) {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="card flex flex-col items-center gap-2 p-6 text-center">
        <CheckCircle2 size={44} className="text-green-600" />
        <h1 className="text-xl font-bold">{r.member.full_name} is registered!</h1>
        <p className="text-sm text-slate-500">Member ID</p>
        <p className="font-mono text-2xl font-bold tracking-wider">{r.member.member_code}</p>
      </div>

      {r.photoWarning && <Alert type="warn">{r.photoWarning}</Alert>}

      <div className="flex flex-wrap justify-center gap-3">
        <button className="btn-primary" onClick={() => downloadReceiptPdf(r)}><Download size={16} /> Download PDF</button>
        <button className="btn-secondary" onClick={() => window.print()}><Printer size={16} /> Print</button>
        <Link className="btn-secondary" to={`/members/${r.member.id}`}>View profile</Link>
        <button className="btn-secondary" onClick={onAnother}><UserPlus size={16} /> Add another</button>
      </div>

      <Receipt data={r} />
    </div>
  )
}
