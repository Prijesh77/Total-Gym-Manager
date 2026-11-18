import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { supabase, friendlyError } from '../../lib/supabase'
import { formatNPR } from '../../lib/format'
import { Alert, SectionFooter } from '../ui'
import Spinner from '../Spinner'

export const EXAMPLE_PLANS = [
  { name: 'Monthly', duration_value: 1, duration_unit: 'months', price: 2500, admission_fee: 1000, description: 'Full gym access for 1 month' },
  { name: 'Quarterly', duration_value: 3, duration_unit: 'months', price: 6500, admission_fee: 1000, description: 'Full gym access for 3 months' },
  { name: 'Half-yearly', duration_value: 6, duration_unit: 'months', price: 12000, admission_fee: 500, description: 'Full gym access for 6 months' },
  { name: 'Yearly', duration_value: 12, duration_unit: 'months', price: 22000, admission_fee: 0, description: 'Full gym access for 12 months, admission free' },
]

let tmpId = 0
const blank = () => ({ _key: `new-${++tmpId}`, name: '', duration_value: 1, duration_unit: 'months', price: '', admission_fee: 0, description: '' })

// Inline editor for all active plans. Used in the setup wizard.
export default function PlansSection({ submitLabel = 'Save plans', onDone, onBack }) {
  const [plans, setPlans] = useState(null)
  const [removed, setRemoved] = useState([])
  const [fromExamples, setFromExamples] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    supabase.from('plans').select('*').eq('is_active', true).order('sort_order').order('price').then(({ data, error }) => {
      if (error) return setMsg({ type: 'error', text: friendlyError(error) })
      if (data.length) setPlans(data.map((p) => ({ ...p, _key: p.id })))
      else { setPlans(EXAMPLE_PLANS.map((p) => ({ ...blank(), ...p }))); setFromExamples(true) }
    })
  }, [])

  const update = (key, k, v) => setPlans(plans.map((p) => (p._key === key ? { ...p, [k]: v } : p)))
  const remove = (p) => {
    if (p.id) setRemoved([...removed, p.id])
    setPlans(plans.filter((x) => x._key !== p._key))
  }

  async function save(e) {
    e.preventDefault()
    if (!plans.length) return setMsg({ type: 'error', text: 'Add at least one plan.' })
    setBusy(true); setMsg(null)
    try {
      const rows = plans.map((p, i) => ({
        name: p.name.trim(),
        duration_value: Number(p.duration_value),
        duration_unit: p.duration_unit,
        price: Number(p.price),
        admission_fee: Number(p.admission_fee || 0),
        description: p.description?.trim() || null,
        sort_order: i + 1,
        is_active: true,
      }))
      const bad = rows.find((r) => !r.name || !(r.duration_value > 0) || !(r.price >= 0) || !(r.admission_fee >= 0))
      if (bad) throw new Error(`Check plan "${bad.name || 'unnamed'}": name, duration and price are required.`)

      const ops = plans.map((p, i) => (p.id
        ? supabase.from('plans').update(rows[i]).eq('id', p.id)
        : supabase.from('plans').insert(rows[i])))
      // Removed plans are hidden, not deleted, so old memberships keep their history.
      if (removed.length) ops.push(supabase.from('plans').update({ is_active: false }).in('id', removed))
      const results = await Promise.all(ops)
      const failed = results.find((r) => r.error)
      if (failed) throw failed.error

      const { data } = await supabase.from('plans').select('*').eq('is_active', true).order('sort_order')
      setPlans(data.map((p) => ({ ...p, _key: p.id })))
      setRemoved([])
      setFromExamples(false)
      if (onDone) onDone()
      else setMsg({ type: 'ok', text: 'Plans saved.' })
    } catch (err) {
      setMsg({ type: 'error', text: friendlyError(err) })
    } finally {
      setBusy(false)
    }
  }

  if (!plans) return <Spinner />

  return (
    <form onSubmit={save} className="space-y-4">
      {fromExamples && <Alert type="info">We've filled in common plans for gyms in Nepal. Edit the prices to match yours, remove what you don't offer, then continue.</Alert>}

      {plans.map((p) => (
        <div key={p._key} className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
          <div className="grid gap-3 sm:grid-cols-6">
            <div className="sm:col-span-2">
              <label className="label">Plan name *</label>
              <input className="input" required value={p.name} onChange={(e) => update(p._key, 'name', e.target.value)} placeholder="Monthly" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Duration *</label>
              <div className="flex gap-2">
                <input className="input w-20" type="number" min="1" required value={p.duration_value}
                  onChange={(e) => update(p._key, 'duration_value', e.target.value)} />
                <select className="input" value={p.duration_unit} onChange={(e) => update(p._key, 'duration_unit', e.target.value)}>
                  <option value="months">Months</option>
                  <option value="days">Days</option>
                </select>
              </div>
            </div>
            <div>
              <label className="label">Price (Rs.) *</label>
              <input className="input" type="number" min="0" step="any" required value={p.price} onChange={(e) => update(p._key, 'price', e.target.value)} />
            </div>
            <div>
              <label className="label">Admission (Rs.)</label>
              <input className="input" type="number" min="0" step="any" value={p.admission_fee} onChange={(e) => update(p._key, 'admission_fee', e.target.value)} />
            </div>
            <div className="sm:col-span-5">
              <label className="label">Description</label>
              <input className="input" value={p.description || ''} onChange={(e) => update(p._key, 'description', e.target.value)} placeholder="What's included" />
            </div>
            <div className="flex items-end">
              <button type="button" className="btn-secondary w-full" onClick={() => remove(p)} aria-label={`Remove ${p.name}`}>
                <Trash2 size={16} /> <span className="sm:hidden lg:inline">Remove</span>
              </button>
            </div>
          </div>
          {p.price !== '' && (
            <p className="mt-2 text-xs text-slate-500">
              New member pays {formatNPR(Number(p.price) + Number(p.admission_fee || 0))} · Renewal {formatNPR(p.price)}
            </p>
          )}
        </div>
      ))}

      <button type="button" className="btn-secondary" onClick={() => setPlans([...plans, blank()])}>
        <Plus size={16} /> Add plan
      </button>

      {msg && <Alert type={msg.type}>{msg.text}</Alert>}
      <SectionFooter onBack={onBack} busy={busy} submitLabel={submitLabel} />
    </form>
  )
}
