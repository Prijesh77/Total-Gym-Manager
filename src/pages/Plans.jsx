import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Pencil, Plus, Power, Trash2, Users } from 'lucide-react'
import { supabase, friendlyError } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatNPR, npToday } from '../lib/format'
import { computeEndDate, durationLabel } from '../lib/membership'
import { useDates } from '../lib/useDates'
import Modal from '../components/Modal'
import ConfirmDialog from '../components/ConfirmDialog'
import Spinner from '../components/Spinner'
import { Alert, Field } from '../components/ui'

const EMPTY = { name: '', duration_value: 1, duration_unit: 'months', price: '', admission_fee: 0, description: '', is_active: true }

export default function Plans() {
  const { isAdmin } = useAuth()
  const [plans, setPlans] = useState(null)
  const [usage, setUsage] = useState({}) // plan_id -> { current, total }
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // plan object or EMPTY for new
  const [confirm, setConfirm] = useState(null) // { plan, action: 'delete' | 'deactivate' }
  const [busy, setBusy] = useState(false)
  const [showInactive, setShowInactive] = useState(false)

  const load = useCallback(async () => {
    const p = await supabase.from('plans').select('*').order('sort_order').order('price')
    if (p.error) return setError(friendlyError(p.error))
    // Exact counts per plan: members currently on it (not expired) and memberships ever sold.
    const counts = await Promise.all(p.data.map((plan) => Promise.all([
      supabase.from('member_overview').select('id', { count: 'exact', head: true })
        .eq('plan_id', plan.id).in('status', ['active', 'expiring', 'frozen']),
      supabase.from('memberships').select('id', { count: 'exact', head: true }).eq('plan_id', plan.id),
    ])))
    const u = {}
    p.data.forEach((plan, i) => { u[plan.id] = { current: counts[i][0].count || 0, total: counts[i][1].count || 0 } })
    setPlans(p.data)
    setUsage(u)
  }, [])

  useEffect(() => { load() }, [load])

  const active = plans?.filter((p) => p.is_active) ?? []
  const inactive = plans?.filter((p) => !p.is_active) ?? []

  async function move(index, dir) {
    const list = [...active]
    const j = index + dir
    if (j < 0 || j >= list.length) return
    ;[list[index], list[j]] = [list[j], list[index]]
    setPlans([...list, ...inactive]) // optimistic
    const results = await Promise.all(list.map((p, i) => supabase.from('plans').update({ sort_order: i + 1 }).eq('id', p.id)))
    const failed = results.find((r) => r.error)
    if (failed) setError(friendlyError(failed.error))
    load()
  }

  async function setActive(plan, is_active) {
    const { error } = await supabase.from('plans').update({ is_active, ...(is_active ? { sort_order: active.length + 1 } : {}) }).eq('id', plan.id)
    if (error) setError(friendlyError(error))
    load()
  }

  async function runConfirm() {
    const { plan, action } = confirm
    setBusy(true)
    if (action === 'delete') {
      // Re-check right before deleting: a plan that has been sold is only ever deactivated.
      const { count } = await supabase.from('memberships').select('id', { count: 'exact', head: true }).eq('plan_id', plan.id)
      if (count > 0) setError(`"${plan.name}" has been used for ${count} membership(s), so it can't be deleted. Deactivate it instead.`)
      else {
        const { error } = await supabase.from('plans').delete().eq('id', plan.id)
        if (error) setError(friendlyError(error))
      }
      load()
    } else {
      await setActive(plan, false)
    }
    setBusy(false)
    setConfirm(null)
  }

  if (!plans && !error) return <Spinner />

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Membership plans</h1>
          <p className="text-sm text-slate-500">
            {isAdmin ? 'Plans shown to staff when registering or renewing members.' : 'Plans available for members. Only an admin can change them.'}
          </p>
        </div>
        {isAdmin && <button className="btn-primary" onClick={() => setEditing(EMPTY)}><Plus size={16} /> New plan</button>}
      </div>

      <Alert>{error}</Alert>

      {active.length === 0 ? (
        <div className="card p-10 text-center text-slate-500">No active plans yet.{isAdmin && ' Click "New plan" to add one.'}</div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {active.map((p, i) => (
            <PlanCard key={p.id} plan={p} usage={usage[p.id]} isAdmin={isAdmin}
              first={i === 0} last={i === active.length - 1}
              onUp={() => move(i, -1)} onDown={() => move(i, 1)}
              onEdit={() => setEditing(p)}
              onDeactivate={() => setConfirm({ plan: p, action: 'deactivate' })}
              onDelete={() => setConfirm({ plan: p, action: 'delete' })} />
          ))}
        </div>
      )}

      {inactive.length > 0 && (
        <div>
          <button className="mb-3 flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            onClick={() => setShowInactive(!showInactive)}>
            <ChevronDown size={16} className={`transition ${showInactive ? 'rotate-180' : ''}`} />
            Inactive plans ({inactive.length})
          </button>
          {showInactive && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {inactive.map((p) => (
                <PlanCard key={p.id} plan={p} usage={usage[p.id]} isAdmin={isAdmin} inactive
                  onEdit={() => setEditing(p)} onActivate={() => setActive(p, true)}
                  onDelete={() => setConfirm({ plan: p, action: 'delete' })} />
              ))}
            </div>
          )}
        </div>
      )}

      <PlanForm plan={editing} existing={plans || []} nextOrder={active.length + 1}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />

      <ConfirmDialog
        open={!!confirm}
        busy={busy}
        danger
        title={confirm?.action === 'delete' ? `Delete "${confirm?.plan.name}"?` : `Deactivate "${confirm?.plan.name}"?`}
        confirmLabel={confirm?.action === 'delete' ? 'Delete plan' : 'Deactivate'}
        message={confirm?.action === 'delete'
          ? 'This permanently removes the plan. This cannot be undone.'
          : <>Staff won't be able to choose this plan for new members or renewals.
              {usage[confirm?.plan.id]?.current > 0 && <> The <b>{usage[confirm.plan.id].current}</b> member(s) currently on it are not affected.</>}
              {' '}You can reactivate it later.</>}
        onConfirm={runConfirm}
        onCancel={() => setConfirm(null)} />
    </div>
  )
}

function PlanCard({ plan: p, usage, isAdmin, inactive, first, last, onUp, onDown, onEdit, onDeactivate, onActivate, onDelete }) {
  const used = usage?.total > 0
  const iconBtn = 'rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-slate-800'
  return (
    <div className={`card flex flex-col p-5 ${inactive ? 'opacity-70' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold">{p.name}</h3>
          <p className="text-sm text-slate-500">{durationLabel(p.duration_value, p.duration_unit)}</p>
        </div>
        {isAdmin && !inactive && (
          <div className="flex shrink-0">
            <button className={iconBtn} onClick={onUp} disabled={first} aria-label="Move up"><ArrowUp size={16} /></button>
            <button className={iconBtn} onClick={onDown} disabled={last} aria-label="Move down"><ArrowDown size={16} /></button>
          </div>
        )}
      </div>

      <div className="mt-4">
        <span className="text-3xl font-bold">{formatNPR(p.price)}</span>
      </div>
      <p className="mt-1 text-sm text-slate-500">
        {Number(p.admission_fee) > 0 ? `+ ${formatNPR(p.admission_fee)} admission (new members)` : 'No admission fee'}
      </p>
      {p.description && <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{p.description}</p>}

      <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
        <Users size={16} />
        {usage?.current ? `${usage.current} member${usage.current === 1 ? '' : 's'} on this plan` : 'No current members'}
      </div>

      {isAdmin && (
        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <button className="btn-secondary px-3 py-1.5" onClick={onEdit}><Pencil size={14} /> Edit</button>
          {inactive
            ? <button className="btn-secondary px-3 py-1.5" onClick={onActivate}><Power size={14} /> Activate</button>
            : <button className="btn-secondary px-3 py-1.5" onClick={onDeactivate}><Power size={14} /> Deactivate</button>}
          {!used && (
            <button className="btn-secondary px-3 py-1.5 text-red-600 dark:text-red-400" onClick={onDelete}><Trash2 size={14} /> Delete</button>
          )}
        </div>
      )}
    </div>
  )
}

function PlanForm({ plan, existing, nextOrder, onClose, onSaved }) {
  const { fmt } = useDates()
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (plan) { setForm({ ...EMPTY, ...plan, description: plan.description || '' }); setError('') }
  }, [plan])

  const isNew = !plan?.id
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const today = npToday()
  const end = computeEndDate(today, form.duration_value, form.duration_unit)
  const duplicate = existing.find((p) => p.id !== plan?.id && p.name.trim().toLowerCase() === form.name.trim().toLowerCase())

  async function save(e) {
    e.preventDefault()
    const row = {
      name: form.name.trim(),
      duration_value: Number(form.duration_value),
      duration_unit: form.duration_unit,
      price: Number(form.price),
      admission_fee: Number(form.admission_fee || 0),
      description: form.description.trim() || null,
      is_active: form.is_active,
    }
    if (!row.name) return setError('Plan name is required.')
    if (duplicate) return setError(`A plan called "${duplicate.name}" already exists.`)
    if (!(row.duration_value > 0) || !Number.isInteger(row.duration_value)) return setError('Duration must be a whole number greater than 0.')
    if (!(row.price >= 0) || form.price === '') return setError('Enter a price.')
    setBusy(true); setError('')
    const { error } = isNew
      ? await supabase.from('plans').insert({ ...row, sort_order: nextOrder })
      : await supabase.from('plans').update(row).eq('id', plan.id)
    setBusy(false)
    if (error) return setError(friendlyError(error))
    onSaved()
  }

  return (
    <Modal open={!!plan} onClose={onClose} title={isNew ? 'New plan' : `Edit ${plan?.name}`}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Plan name *">
          <input className="input" required value={form.name} onChange={set('name')} placeholder="e.g. Monthly, Student Monthly, Couple Yearly" autoFocus />
        </Field>
        <Field label="Duration *">
          <div className="flex gap-2">
            <input className="input w-24" type="number" min="1" step="1" required value={form.duration_value} onChange={set('duration_value')} />
            <select className="input" value={form.duration_unit} onChange={set('duration_unit')}>
              <option value="months">Months</option>
              <option value="days">Days</option>
            </select>
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Price (Rs.) *">
            <input className="input" type="number" min="0" step="any" required value={form.price} onChange={set('price')} />
          </Field>
          <Field label="Admission fee (Rs.)" hint="One-time, new members only">
            <input className="input" type="number" min="0" step="any" value={form.admission_fee} onChange={set('admission_fee')} />
          </Field>
        </div>
        <Field label="Description">
          <textarea className="input" rows={2} value={form.description} onChange={set('description')} placeholder="What's included (cardio, locker, trainer…)" />
        </Field>
        {!isNew && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.is_active} onChange={set('is_active')} /> Active (available for new members and renewals)
          </label>
        )}

        {end && form.price !== '' && (
          <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800">
            <div className="font-medium">Preview</div>
            <div className="text-slate-600 dark:text-slate-300">
              Joining today: valid until <b>{fmt(end)}</b>. New member pays{' '}
              <b>{formatNPR(Number(form.price) + Number(form.admission_fee || 0))}</b>, renewal <b>{formatNPR(form.price)}</b>.
            </div>
          </div>
        )}

        {!isNew && <p className="text-xs text-slate-500">Price changes apply to new sign-ups and renewals only. Existing memberships keep the price they were sold at.</p>}

        <Alert>{error}</Alert>
        <div className="flex justify-end gap-3">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Create plan' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>
  )
}
