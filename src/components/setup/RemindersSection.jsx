import { useRef, useState } from 'react'
import { MessageSquare, RotateCcw } from 'lucide-react'
import { supabase, friendlyError } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { npToday } from '../../lib/format'
import { addDays } from '../../lib/membership'
import { useDates } from '../../lib/useDates'
import { DEFAULT_TEMPLATES, TEMPLATE_FIELDS, reminderText } from '../../lib/messages'
import { Alert, Field, SectionFooter } from '../ui'

const LABELS = {
  expiring: 'Expiring soon',
  expired: 'Expired',
  due: 'Payment due',
  birthday: 'Birthday wish',
}

const SMS_PROVIDERS = [
  { value: '', label: 'Not set up' },
  { value: 'sparrow', label: 'Sparrow SMS' },
  { value: 'aakash', label: 'Aakash SMS' },
  { value: 'other', label: 'Other gateway' },
]

export default function RemindersSection() {
  const { gym, refreshGym } = useAuth()
  const { fmt } = useDates()
  const s = gym.settings || {}
  const [tpl, setTpl] = useState(() => ({ ...DEFAULT_TEMPLATES, ...(s.templates || {}) }))
  const [lookback, setLookback] = useState(s.expired_lookback_days || 30)
  const [sms, setSms] = useState({ provider: '', sender_id: '', ...(s.sms || {}) })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const refs = useRef({})

  const sample = {
    full_name: 'Sita Sharma', member_code: 'GYM-0002', plan_name: 'Quarterly',
    end_date: addDays(npToday(), 4), balance_due: 1500,
  }

  function insertField(kind, field) {
    const el = refs.current[kind]
    const v = tpl[kind]
    const start = el?.selectionStart ?? v.length
    const end = el?.selectionEnd ?? v.length
    setTpl({ ...tpl, [kind]: v.slice(0, start) + field + v.slice(end) })
    setTimeout(() => { el?.focus(); el?.setSelectionRange(start + field.length, start + field.length) }, 0)
  }

  async function save(e) {
    e.preventDefault()
    const days = Number(lookback)
    if (!Number.isInteger(days) || days < 1 || days > 365) return setMsg({ type: 'error', text: 'Expired list window must be 1–365 days.' })
    const empty = Object.keys(LABELS).find((k) => !tpl[k].trim())
    if (empty) return setMsg({ type: 'error', text: `The "${LABELS[empty]}" message is empty.` })
    setBusy(true); setMsg(null)
    // Only store templates that differ from the defaults, so future default improvements still apply.
    const templates = Object.fromEntries(Object.entries(tpl).filter(([k, v]) => v.trim() !== DEFAULT_TEMPLATES[k]).map(([k, v]) => [k, v.trim()]))
    const { error } = await supabase.from('gyms').update({
      settings: { ...s, templates, expired_lookback_days: days, sms: { provider: sms.provider, sender_id: sms.sender_id.trim(), enabled: false } },
    }).eq('id', gym.id)
    setBusy(false)
    if (error) return setMsg({ type: 'error', text: friendlyError(error) })
    await refreshGym()
    setMsg({ type: 'ok', text: 'Reminder settings saved.' })
  }

  return (
    <form onSubmit={save} className="space-y-8">
      <section className="space-y-5">
        <div>
          <h3 className="font-semibold">WhatsApp messages</h3>
          <p className="text-sm text-slate-500">Tap a field to insert it. The preview uses a sample member.</p>
        </div>
        {Object.keys(LABELS).map((k) => (
          <div key={k} className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="label mb-0" htmlFor={`tpl-${k}`}>{LABELS[k]}</label>
              {tpl[k] !== DEFAULT_TEMPLATES[k] && (
                <button type="button" className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  onClick={() => setTpl({ ...tpl, [k]: DEFAULT_TEMPLATES[k] })}><RotateCcw size={12} /> Reset</button>
              )}
            </div>
            <textarea id={`tpl-${k}`} ref={(el) => { refs.current[k] = el }} className="input" rows={3} value={tpl[k]}
              onChange={(e) => setTpl({ ...tpl, [k]: e.target.value })} />
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATE_FIELDS.map((f) => (
                <button type="button" key={f} onClick={() => insertField(k, f)}
                  className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700">{f}</button>
              ))}
            </div>
            <div className="rounded-lg border-l-4 border-green-500 bg-green-50 p-3 text-sm text-slate-700 dark:bg-green-950/30 dark:text-slate-200">
              {reminderText(k, k === 'expired' ? { ...sample, end_date: addDays(npToday(), -6) } : sample, { ...gym, settings: { ...s, templates: tpl } }, fmt)}
            </div>
          </div>
        ))}
      </section>

      <Field label="Expired list: show members who expired in the last … days" hint="Older expired members drop off the Reminders page.">
        <input className="input w-28" type="number" min="1" max="365" value={lookback} onChange={(e) => setLookback(e.target.value)} />
      </Field>

      <section className="space-y-3 rounded-xl border border-dashed border-slate-300 p-4 dark:border-slate-700">
        <div className="flex items-center gap-2 font-semibold"><MessageSquare size={16} /> SMS gateway <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-500 dark:bg-slate-800">Coming later</span></div>
        <p className="text-sm text-slate-500">
          Automatic SMS needs an account with a Nepali SMS provider and a small server function that keeps the API token secret.
          A ready-to-fill template is in <code className="text-xs">supabase/functions/send-sms/</code>. Until it is set up, the SMS buttons stay disabled and WhatsApp works as normal.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Provider">
            <select className="input" value={sms.provider} onChange={(e) => setSms({ ...sms, provider: e.target.value })}>
              {SMS_PROVIDERS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </Field>
          <Field label="Sender ID" hint="As approved by your provider">
            <input className="input" value={sms.sender_id} onChange={(e) => setSms({ ...sms, sender_id: e.target.value })} placeholder="e.g. HIMFIT" />
          </Field>
        </div>
        <p className="text-xs text-slate-500">Never paste the API token here: it would be visible to every staff login. It goes in Supabase as a secret (see the README).</p>
      </section>

      {msg && <Alert type={msg.type}>{msg.text}</Alert>}
      <SectionFooter busy={busy} submitLabel="Save reminder settings" />
    </form>
  )
}
