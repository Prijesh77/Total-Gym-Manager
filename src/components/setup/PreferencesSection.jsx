import { useState } from 'react'
import { supabase, friendlyError } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { formatDate, npToday } from '../../lib/format'
import { Alert, Field, SectionFooter } from '../ui'

export default function PreferencesSection() {
  const { gym, refreshGym } = useAuth()
  const s = gym.settings || {}
  const [dateDisplay, setDateDisplay] = useState(s.date_display === 'both' ? 'both' : 'ad')
  const [blockExpired, setBlockExpired] = useState(Boolean(s.block_expired_checkin))
  const [prefix, setPrefix] = useState(gym.member_prefix || 'GYM')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  async function save(e) {
    e.preventDefault()
    const p = prefix.trim().toUpperCase()
    if (!/^[A-Z0-9]{2,6}$/.test(p)) return setMsg({ type: 'error', text: 'Member ID prefix must be 2–6 letters or numbers.' })
    setBusy(true); setMsg(null)
    const { error } = await supabase.from('gyms').update({
      member_prefix: p,
      settings: { ...s, date_display: dateDisplay, block_expired_checkin: blockExpired },
    }).eq('id', gym.id)
    setBusy(false)
    if (error) return setMsg({ type: 'error', text: friendlyError(error) })
    await refreshGym()
    setMsg({ type: 'ok', text: 'Preferences saved.' })
  }

  const today = npToday()

  return (
    <form onSubmit={save} className="space-y-6">
      <Field label="Date display">
        <div className="grid gap-2 sm:grid-cols-2">
          {[['ad', 'AD only', formatDate(today, 'ad')], ['both', 'AD + Bikram Sambat', formatDate(today, 'both')]].map(([v, label, example]) => (
            <label key={v} className={`cursor-pointer rounded-lg border p-3 ${dateDisplay === v
              ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20' : 'border-slate-300 dark:border-slate-700'}`}>
              <input type="radio" name="date_display" className="mr-2" checked={dateDisplay === v} onChange={() => setDateDisplay(v)} />
              <span className="font-medium">{label}</span>
              <div className="mt-1 pl-5 text-xs text-slate-500">{example}</div>
            </label>
          ))}
        </div>
      </Field>

      <Field label="Member ID prefix" hint={`New members get IDs like ${(prefix || 'GYM').toUpperCase()}-0001. Existing IDs don't change.`}>
        <input className="input max-w-[10rem] uppercase" value={prefix} onChange={(e) => setPrefix(e.target.value)} maxLength={6} />
      </Field>

      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" className="mt-1" checked={blockExpired} onChange={(e) => setBlockExpired(e.target.checked)} />
        <span>
          <span className="font-medium">Block check-in for expired members</span>
          <span className="block text-sm text-slate-500">When off, staff see a warning but can still check the member in.</span>
        </span>
      </label>

      {msg && <Alert type={msg.type}>{msg.text}</Alert>}
      <SectionFooter busy={busy} submitLabel="Save preferences" />
    </form>
  )
}
