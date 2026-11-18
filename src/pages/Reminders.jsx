import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Cake, Check, ChevronDown, Clock, Copy, MessageCircle, MessageSquare, Phone, Wallet, XCircle } from 'lucide-react'
import { supabase, friendlyError } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatNPR, npToday } from '../lib/format'
import { useDates } from '../lib/useDates'
import { addDays, daysText } from '../lib/membership'
import { usePhotoUrls } from '../lib/photos'
import { reminderText } from '../lib/messages'
import { isMobile, telLink, waLink } from '../lib/contact'
import Avatar from '../components/Avatar'
import StatusBadge from '../components/StatusBadge'
import Spinner from '../components/Spinner'
import { Alert } from '../components/ui'

const COLS = 'id, full_name, member_code, phone, photo_url, plan_name, end_date, days_left, status, balance_due'

const KINDS = [
  { id: 'expiring', label: 'Expiring soon', icon: Clock, tone: 'text-orange-600' },
  { id: 'expired', label: 'Expired', icon: XCircle, tone: 'text-red-600' },
  { id: 'due', label: 'Payment due', icon: Wallet, tone: 'text-red-600' },
  { id: 'birthday', label: 'Birthdays', icon: Cake, tone: 'text-pink-600' },
]

const ago = (ts) => {
  const mins = Math.round((Date.now() - new Date(ts)) / 60000)
  if (mins < 60) return `${Math.max(mins, 1)} min ago`
  const h = Math.round(mins / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

export default function Reminders() {
  const { gym, user } = useAuth()
  const { fmt } = useDates()
  const [params, setParams] = useSearchParams()
  const kind = KINDS.some((k) => k.id === params.get('kind')) ? params.get('kind') : 'expiring'
  const lookback = Number(gym.settings?.expired_lookback_days) || 30
  const [lists, setLists] = useState(null)
  const [log, setLog] = useState({}) // `${member}:${kind}` -> { at, by }
  const [staff, setStaff] = useState({})
  const [hideDone, setHideDone] = useState(true)
  const [open, setOpen] = useState(null) // member id with message preview open
  const [copied, setCopied] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const today = npToday()
    const [ex, ed, du, st, lg, pr] = await Promise.all([
      supabase.from('member_overview').select(COLS).eq('status', 'expiring').order('end_date'),
      supabase.from('member_overview').select(COLS).eq('status', 'expired').gte('end_date', addDays(today, -lookback)).order('end_date', { ascending: false }),
      supabase.from('member_overview').select(COLS).gt('balance_due', 0).order('balance_due', { ascending: false }),
      supabase.rpc('dashboard_stats'),
      supabase.from('reminder_log').select('member_id, kind, channel, sent_at, sent_by').gte('sent_at', new Date(Date.now() - 45 * 864e5).toISOString())
        .order('sent_at', { ascending: false }).limit(2000),
      supabase.from('profiles').select('id, full_name, email'),
    ])
    const err = ex.error || ed.error || du.error || st.error || lg.error
    if (err) setError(friendlyError(err))
    setLists({ expiring: ex.data || [], expired: ed.data || [], due: du.data || [], birthday: st.data?.birthdays || [] })
    const map = {}
    for (const r of lg.data || []) { const k = `${r.member_id}:${r.kind}`; if (!map[k]) map[k] = { at: r.sent_at, by: r.sent_by, channel: r.channel } }
    setLog(map)
    setStaff(Object.fromEntries((pr.data || []).map((s) => [s.id, s.full_name || s.email])))
  }, [lookback])

  useEffect(() => { load() }, [load])

  // A reminder counts as "done" if sent after the member entered this list
  // (expiring/expired: within the last 3 days; due: last 7 days; birthday: today).
  const doneWindowDays = { expiring: 3, expired: 3, due: 7, birthday: 1 }
  const isDone = (memberId, k) => {
    const l = log[`${memberId}:${k}`]
    return l && Date.now() - new Date(l.at) < doneWindowDays[k] * 864e5
  }

  async function mark(member, channel) {
    const key = `${member.id}:${kind}`
    setLog((m) => ({ ...m, [key]: { at: new Date().toISOString(), by: user.id, channel } }))
    const { error } = await supabase.from('reminder_log').insert({ member_id: member.id, kind, channel })
    if (error) setError(friendlyError(error))
  }

  async function copy(member) {
    try {
      await navigator.clipboard.writeText(reminderText(kind, member, gym, fmt))
      setCopied(member.id)
      setTimeout(() => setCopied(null), 1500)
    } catch { setError('Could not copy. Select the text in the preview instead.') }
  }

  const items = lists?.[kind] || []
  const shown = hideDone ? items.filter((m) => !isDone(m.id, kind)) : items
  const doneCount = items.length - items.filter((m) => !isDone(m.id, kind)).length
  const photos = usePhotoUrls(useMemo(() => shown.map((m) => m.photo_url), [shown]))
  const smsReady = Boolean(gym.settings?.sms?.enabled)

  if (!lists) return <div className="flex justify-center py-20"><Spinner /></div>

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Reminders</h1>
        <p className="text-sm text-slate-500">Members to contact today. Tap WhatsApp to open a chat with the message already written.</p>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {KINDS.map(({ id, label, icon: Icon, tone }) => {
          const pending = (lists[id] || []).filter((m) => !isDone(m.id, id)).length
          return (
            <button key={id} onClick={() => setParams(id === 'expiring' ? {} : { kind: id }, { replace: true })}
              className={`flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium ${kind === id
                ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`}>
              <Icon size={15} className={kind === id ? '' : tone} /> {label}
              <span className={`rounded-full px-1.5 text-xs ${kind === id ? 'bg-white/25' : 'bg-slate-100 dark:bg-slate-800'}`}>{pending}</span>
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-slate-500">
          {kind === 'expiring' && 'Memberships ending in the next 7 days.'}
          {kind === 'expired' && `Expired in the last ${lookback} days.`}
          {kind === 'due' && 'Members with an unpaid balance.'}
          {kind === 'birthday' && 'Birthdays today.'}
        </span>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />
          Hide already reminded{doneCount ? ` (${doneCount})` : ''}
        </label>
      </div>

      <Alert>{error}</Alert>

      {shown.length === 0 ? (
        <div className="card p-10 text-center text-slate-500">
          {items.length === 0 ? 'Nobody in this list right now.' : 'Everyone in this list has been reminded. 🎉'}
        </div>
      ) : (
        <div className="card divide-y divide-slate-100 dark:divide-slate-800">
          {shown.map((m) => {
            const text = reminderText(kind, m, gym, fmt)
            const last = log[`${m.id}:${kind}`]
            const done = isDone(m.id, kind)
            return (
              <div key={m.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Avatar name={m.full_name} url={photos[m.photo_url]} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/members/${m.id}`} className="font-medium hover:underline">{m.full_name}</Link>
                      {kind !== 'birthday' && <StatusBadge status={m.status} />}
                    </div>
                    <div className="truncate text-xs text-slate-500">
                      {m.member_code} · {m.phone}
                      {kind === 'expiring' && ` · ${m.plan_name} ends ${fmt(m.end_date)} (${daysText(m.days_left)})`}
                      {kind === 'expired' && ` · ${m.plan_name} ${daysText(m.days_left)}`}
                      {kind === 'due' && ` · due ${formatNPR(m.balance_due)}`}
                      {kind === 'birthday' && ` · turns ${m.age}`}
                    </div>
                    {last && (
                      <div className={`mt-0.5 flex items-center gap-1 text-xs ${done ? 'text-green-700 dark:text-green-400' : 'text-slate-500'}`}>
                        <Check size={12} /> Reminded {ago(last.at)} by {last.channel === 'call' ? 'phone' : last.channel === 'sms' ? 'SMS' : 'WhatsApp'}{staff[last.by] ? ` (${staff[last.by]})` : ''}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isMobile(m.phone) && (
                      <a href={waLink(m.phone, text)} target="_blank" rel="noreferrer" onClick={() => mark(m, 'whatsapp')}
                        className="btn bg-green-600 px-3 py-1.5 text-white hover:bg-green-700"><MessageCircle size={15} /> WhatsApp</a>
                    )}
                    <a href={telLink(m.phone)} onClick={() => mark(m, 'call')} className="btn-secondary px-2.5 py-1.5" title="Call"><Phone size={15} /></a>
                    <button className="btn-secondary px-2.5 py-1.5" title={smsReady ? 'Send SMS' : 'SMS is not set up yet (Settings → Reminders)'} disabled>
                      <MessageSquare size={15} />
                    </button>
                    <button className="btn-secondary px-2.5 py-1.5" onClick={() => setOpen(open === m.id ? null : m.id)} title="Show message" aria-expanded={open === m.id}>
                      <ChevronDown size={15} className={`transition ${open === m.id ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                </div>
                {open === m.id && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
                    <p className="select-all whitespace-pre-wrap">{text}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button className="btn-secondary px-3 py-1" onClick={() => copy(m)}><Copy size={14} /> {copied === m.id ? 'Copied' : 'Copy'}</button>
                      {!done && <button className="btn-secondary px-3 py-1" onClick={() => mark(m, 'other')}><Check size={14} /> Mark as reminded</button>}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
