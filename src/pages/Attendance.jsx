import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Ban, CheckCircle2, QrCode, Search, Trash2, X } from 'lucide-react'
import { supabase, friendlyError } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatNPR, npToday } from '../lib/format'
import { useDates } from '../lib/useDates'
import { daysText } from '../lib/membership'
import { usePhotoUrls } from '../lib/photos'
import { CHECKIN_COLS, findByCode, parseMemberCode, timeOf, tryCheckIn } from '../lib/checkin'
import Avatar from '../components/Avatar'
import StatusBadge from '../components/StatusBadge'
import ConfirmDialog from '../components/ConfirmDialog'
import Spinner from '../components/Spinner'
import { Alert } from '../components/ui'

const QrScanner = lazy(() => import('../components/QrScanner'))

export default function Attendance() {
  const { gym, isAdmin } = useAuth()
  const { fmt } = useDates()
  const today = npToday()
  const [date, setDate] = useState(today)
  const [log, setLog] = useState(null)
  const [staff, setStaff] = useState({})
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState(null)
  const [busy, setBusy] = useState(false)

  const loadLog = useCallback(async () => {
    const { data, error } = await supabase.from('attendance')
      .select('id, check_in_time, status_at_checkin, checked_in_by, members(id, full_name, member_code, phone, photo_url)')
      .eq('check_in_date', date).order('check_in_time', { ascending: false }).limit(1000)
    if (error) setError(friendlyError(error))
    setLog(data || [])
  }, [date])

  useEffect(() => { setLog(null); loadLog() }, [loadLog])
  useEffect(() => {
    supabase.from('profiles').select('id, full_name, email').then(({ data }) =>
      setStaff(Object.fromEntries((data || []).map((s) => [s.id, s.full_name || s.email]))))
  }, [])

  // Counts per shift, using the gym's shift times (Nepal time).
  const shiftCounts = useMemo(() => {
    if (!log) return []
    const shifts = gym.shifts || []
    const counts = shifts.map((s) => ({ name: s.name, n: 0 }))
    let other = 0
    for (const r of log) {
      const t = timeOf(r.check_in_time)
      const i = shifts.findIndex((s) => t >= s.start && t < s.end)
      if (i >= 0) counts[i].n++
      else other++
    }
    return other ? [...counts, { name: 'Outside shifts', n: other }] : counts
  }, [log, gym.shifts])

  const photos = usePhotoUrls(useMemo(() => (log || []).map((r) => r.members?.photo_url), [log]))

  async function remove() {
    setBusy(true)
    const { error } = await supabase.from('attendance').delete().eq('id', removing.id)
    setBusy(false)
    setRemoving(null)
    if (error) setError(friendlyError(error))
    loadLog()
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Attendance</h1>

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <CheckInPanel gym={gym} fmt={fmt} onCheckedIn={() => { if (date === today) loadLog() }} />
        </div>

        <div className="space-y-3 lg:col-span-3">
          <div className="card flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <div className="text-sm text-slate-500">{date === today ? "Today's check-ins" : `Check-ins on ${fmt(date)}`}</div>
              <div className="text-3xl font-bold">{log ? log.length : '…'}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              {shiftCounts.map((s) => (
                <span key={s.name} className="rounded-full bg-slate-100 px-3 py-1 text-sm dark:bg-slate-800">{s.name} <b>{s.n}</b></span>
              ))}
            </div>
            <input type="date" className="input w-auto" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} aria-label="Date" />
          </div>

          <Alert>{error}</Alert>

          {!log ? <div className="flex justify-center py-10"><Spinner /></div> : log.length === 0 ? (
            <div className="card p-10 text-center text-slate-500">No check-ins {date === today ? 'yet today' : 'on this day'}.</div>
          ) : (
            <div className="card divide-y divide-slate-100 dark:divide-slate-800">
              {log.map((r) => (
                <div key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="w-12 shrink-0 font-mono text-sm text-slate-500">{timeOf(r.check_in_time)}</span>
                  <Avatar name={r.members?.full_name || '?'} url={photos[r.members?.photo_url]} size={34} />
                  <div className="min-w-0 flex-1">
                    {r.members
                      ? <Link to={`/members/${r.members.id}`} className="block truncate text-sm font-medium hover:underline">{r.members.full_name}</Link>
                      : <span className="text-sm text-slate-400">Deleted member</span>}
                    <div className="truncate text-xs text-slate-500">{r.members?.member_code}{staff[r.checked_in_by] ? ` · by ${staff[r.checked_in_by]}` : ''}</div>
                  </div>
                  {r.status_at_checkin && r.status_at_checkin !== 'active' && <StatusBadge status={r.status_at_checkin} />}
                  {isAdmin && (
                    <button className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950" title="Remove check-in"
                      onClick={() => setRemoving(r)}><Trash2 size={15} /></button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog open={!!removing} danger busy={busy} title="Remove this check-in?" confirmLabel="Remove"
        message={removing && `${removing.members?.full_name || 'Member'} at ${timeOf(removing.check_in_time)} on ${fmt(date)}. Use this only for a check-in made by mistake. This cannot be undone.`}
        onConfirm={remove} onCancel={() => setRemoving(null)} />
    </div>
  )
}

/* ------------------------------------------------------------------ */

function CheckInPanel({ gym, fmt, onCheckedIn }) {
  const inputRef = useRef(null)
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const [scan, setScan] = useState(false)
  const [outcome, setOutcome] = useState(null) // result of tryCheckIn
  const [working, setWorking] = useState(false)
  const photos = usePhotoUrls(useMemo(() => [outcome?.member?.photo_url, ...results.map((r) => r.photo_url)], [outcome, results]))

  // live search
  useEffect(() => {
    const s = q.trim().replace(/[,()%*\\]/g, ' ').trim()
    if (s.length < 2) { setResults([]); return }
    const t = setTimeout(async () => {
      const digits = s.replace(/\D/g, '')
      const parts = [`full_name.ilike.%${s}%`, `member_code.ilike.%${s}%`]
      if (digits.length >= 3) parts.push(`phone.ilike.%${digits}%`)
      const { data } = await supabase.from('member_overview').select(CHECKIN_COLS).or(parts.join(',')).order('full_name').limit(8)
      setResults(data || [])
    }, 200)
    return () => clearTimeout(t)
  }, [q])

  // clear a success message after a few seconds
  useEffect(() => {
    if (outcome?.type !== 'ok') return
    const t = setTimeout(() => setOutcome(null), 5000)
    return () => clearTimeout(t)
  }, [outcome])

  async function attempt(member, allow = {}) {
    setWorking(true)
    const res = await tryCheckIn(member, gym, allow)
    setWorking(false)
    setOutcome({ ...res, allow })
    if (res.type === 'ok') {
      setQ(''); setResults([])
      onCheckedIn()
      setTimeout(() => inputRef.current?.focus(), 0)
    }
  }

  async function onScan(text) {
    const code = parseMemberCode(text)
    if (!code) return setOutcome({ type: 'error', message: `That QR code isn't a member card ("${String(text).slice(0, 40)}").` })
    const m = await findByCode(code)
    if (!m) return setOutcome({ type: 'error', message: `No member with ID ${code}.` })
    attempt(m)
  }

  function onKeyDown(e) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const code = parseMemberCode(q)
    const exact = results.find((r) => r.member_code === code) || (results.length === 1 ? results[0] : null)
    if (exact) attempt(exact)
    else if (code) onScan(code) // typed/scanned a full ID before search results arrived
  }

  const waiting = outcome && outcome.type !== 'ok' && outcome.type !== 'error'

  return (
    <div className="card space-y-4 p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Check in</h2>
        <button className={scan ? 'btn-secondary' : 'btn-primary'} onClick={() => setScan(!scan)}>
          {scan ? <><X size={16} /> Close camera</> : <><QrCode size={16} /> Scan QR</>}
        </button>
      </div>

      {scan && (
        <Suspense fallback={<div className="flex aspect-video items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800"><Spinner /></div>}>
          <QrScanner onScan={onScan} paused={waiting || working} />
        </Suspense>
      )}

      <div className="relative">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input ref={inputRef} className="input py-3 pl-10 text-base" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyDown}
          placeholder="Name, phone or Member ID" autoFocus aria-label="Find member to check in" />
      </div>

      {results.length > 0 && (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
          {results.map((m) => (
            <button key={m.id} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50 disabled:opacity-50 dark:hover:bg-slate-800" disabled={working} onClick={() => attempt(m)}>
              <Avatar name={m.full_name} url={photos[m.photo_url]} size={36} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{m.full_name}</div>
                <div className="truncate text-xs text-slate-500">{m.member_code} · {m.phone}</div>
              </div>
              <StatusBadge status={m.status} />
            </button>
          ))}
        </div>
      )}

      {outcome && <Outcome o={outcome} fmt={fmt} photo={photos[outcome.member?.photo_url]} working={working}
        onForce={(reason) => attempt(outcome.member, { ...outcome.allow, [reason]: true })}
        onDismiss={() => { setOutcome(null); inputRef.current?.focus() }} />}
    </div>
  )
}

function Outcome({ o, fmt, photo, working, onForce, onDismiss }) {
  if (o.type === 'error') {
    return <div className="flex items-start gap-2 rounded-xl bg-red-50 p-4 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
      <Ban size={18} className="mt-0.5 shrink-0" /><span className="flex-1">{o.message}</span>
      <button onClick={onDismiss} aria-label="Dismiss"><X size={16} /></button>
    </div>
  }
  const m = o.member
  const tone = o.type === 'ok' ? 'border-green-300 bg-green-50 dark:border-green-900 dark:bg-green-950/40'
    : o.type === 'blocked' ? 'border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40'
      : 'border-orange-300 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/40'
  const Icon = o.type === 'ok' ? CheckCircle2 : o.type === 'blocked' ? Ban : AlertTriangle
  const iconCls = o.type === 'ok' ? 'text-green-600' : o.type === 'blocked' ? 'text-red-600' : 'text-orange-600'
  const headline = {
    ok: `Checked in at ${o.at ? timeOf(o.at) : ''}`,
    blocked: 'Check-in blocked: membership expired',
    again: `Already checked in today at ${o.at ? timeOf(o.at) : ''}`,
    expired: m.status === 'none' ? 'No active membership' : `Membership expired on ${fmt(m.end_date)}`,
    frozen: `Membership is frozen until ${fmt(m.freeze_until)}`,
  }[o.type === 'confirm' ? o.reason : o.type]

  return (
    <div className={`space-y-3 rounded-xl border-2 p-4 ${tone}`} role="status">
      <div className="flex items-center gap-3">
        <Avatar name={m.full_name} url={photo} size={56} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-bold">{m.full_name}</div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-mono">{m.member_code}</span>
            <StatusBadge status={m.status} />
            {m.plan_name && m.status !== 'frozen' && <span>{m.plan_name} · {daysText(m.days_left)}</span>}
          </div>
        </div>
        <Icon size={28} className={`shrink-0 ${iconCls}`} />
      </div>
      <div className="font-semibold">{headline}</div>
      {m.balance_due > 0 && <div className="text-sm text-red-700 dark:text-red-300">Balance due: <b>{formatNPR(m.balance_due)}</b></div>}
      {o.type === 'ok' && m.status === 'expiring' && <div className="text-sm text-orange-700 dark:text-orange-300">Membership ends {fmt(m.end_date)}. Remind them to renew.</div>}

      <div className="flex flex-wrap gap-2">
        {o.type === 'confirm' && (
          <button className="btn-primary" disabled={working} onClick={() => onForce(o.reason)}>
            {o.reason === 'again' ? 'Check in again' : 'Check in anyway'}
          </button>
        )}
        {(o.type === 'blocked' || (o.type === 'confirm' && o.reason === 'expired')) && (
          <Link to={`/members/${m.id}`} className="btn-secondary">Renew</Link>
        )}
        {o.type !== 'ok' && <button className="btn-secondary" onClick={onDismiss}>Cancel</button>}
        {o.type === 'ok' && <Link to={`/members/${m.id}`} className="btn-secondary">View profile</Link>}
      </div>
    </div>
  )
}
