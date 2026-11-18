import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { supabase, friendlyError } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Alert, SectionFooter } from '../ui'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export default function TimingsSection({ submitLabel = 'Save changes', onDone, onBack }) {
  const { gym, refreshGym } = useAuth()
  const [shifts, setShifts] = useState(() => (gym.shifts?.length ? gym.shifts : [{ name: 'Morning', start: '05:00', end: '10:00' }]))
  const [closed, setClosed] = useState(gym.closed_days || [])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  const update = (i, k, v) => setShifts(shifts.map((s, j) => (j === i ? { ...s, [k]: v } : s)))
  const toggleDay = (d) => setClosed(closed.includes(d) ? closed.filter((x) => x !== d) : [...closed, d])

  async function save(e) {
    e.preventDefault()
    const clean = shifts.map((s) => ({ ...s, name: s.name.trim() })).filter((s) => s.name)
    if (!clean.length) return setMsg({ type: 'error', text: 'Add at least one shift.' })
    const bad = clean.find((s) => !s.start || !s.end || s.start >= s.end)
    if (bad) return setMsg({ type: 'error', text: `"${bad.name}": closing time must be after opening time.` })
    setBusy(true); setMsg(null)
    const { error } = await supabase.from('gyms').update({ shifts: clean, closed_days: closed }).eq('id', gym.id)
    setBusy(false)
    if (error) return setMsg({ type: 'error', text: friendlyError(error) })
    await refreshGym()
    if (onDone) onDone()
    else setMsg({ type: 'ok', text: 'Timings saved.' })
  }

  return (
    <form onSubmit={save} className="space-y-6">
      <div>
        <h3 className="mb-1 font-semibold">Shifts</h3>
        <p className="mb-3 text-sm text-slate-500">Members can be assigned to a shift when they join.</p>
        <div className="space-y-3">
          {shifts.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] items-end gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[2fr_1fr_1fr_auto] dark:border-slate-800">
              <div className="col-span-2 sm:col-span-1">
                <label className="label">Name</label>
                <input className="input" value={s.name} onChange={(e) => update(i, 'name', e.target.value)} placeholder="Morning" required />
              </div>
              <div>
                <label className="label">Opens</label>
                <input type="time" className="input" value={s.start} onChange={(e) => update(i, 'start', e.target.value)} required />
              </div>
              <div>
                <label className="label">Closes</label>
                <input type="time" className="input" value={s.end} onChange={(e) => update(i, 'end', e.target.value)} required />
              </div>
              <button type="button" className="btn-secondary px-3" aria-label="Remove shift"
                disabled={shifts.length === 1} onClick={() => setShifts(shifts.filter((_, j) => j !== i))}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
        <button type="button" className="btn-secondary mt-3" onClick={() => setShifts([...shifts, { name: '', start: '12:00', end: '14:00' }])}>
          <Plus size={16} /> Add shift
        </button>
      </div>

      <div>
        <h3 className="mb-1 font-semibold">Weekly holiday</h3>
        <p className="mb-3 text-sm text-slate-500">Days the gym is closed (optional).</p>
        <div className="flex flex-wrap gap-2">
          {DAYS.map((d) => (
            <button type="button" key={d} onClick={() => toggleDay(d)}
              className={`rounded-full border px-3 py-1.5 text-sm transition ${closed.includes(d)
                ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-300'
                : 'border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
              {d}
            </button>
          ))}
        </div>
      </div>

      {msg && <Alert type={msg.type}>{msg.text}</Alert>}
      <SectionFooter onBack={onBack} busy={busy} submitLabel={submitLabel} />
    </form>
  )
}
