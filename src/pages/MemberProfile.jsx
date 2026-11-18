import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, ArrowUpDown, CalendarCheck, Download, HeartPulse, Pencil, Phone, RefreshCw,
  Snowflake, Sun, Trash2, User, Wallet, X,
} from 'lucide-react'
import { supabase, friendlyError } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatNPR, npToday } from '../lib/format'
import { useDates } from '../lib/useDates'
import { daysBetween, daysText } from '../lib/membership'
import { STATUS, membershipStatus } from '../lib/status'
import { goalLabel, methodLabel } from '../lib/constants'
import { usePhotoUrls } from '../lib/photos'
import { downloadReceiptPdf } from '../lib/receipt'
import StatusBadge from '../components/StatusBadge'
import Avatar from '../components/Avatar'
import ContactButtons from '../components/ContactButtons'
import EditMemberModal from '../components/EditMemberModal'
import MemberQrCard from '../components/MemberQrCard'
import ConfirmDialog from '../components/ConfirmDialog'
import Spinner from '../components/Spinner'
import { Alert } from '../components/ui'
import { ChangePlanModal, FreezeModal, PaymentModal, RenewModal } from '../components/actions/MemberActions'

const TABS = [
  { id: 'overview', label: 'Overview', icon: User },
  { id: 'memberships', label: 'Memberships', icon: RefreshCw },
  { id: 'payments', label: 'Payments', icon: Wallet },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
]

export default function MemberProfile() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { gym, isAdmin } = useAuth()
  const { fmt, mode } = useDates()
  const [m, setM] = useState(undefined) // undefined = loading, null = not found
  const [memberships, setMemberships] = useState([])
  const [payments, setPayments] = useState([])
  const [attendance, setAttendance] = useState({ rows: [], total: 0 })
  const [staff, setStaff] = useState({})
  const [tab, setTab] = useState('overview')
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [action, setAction] = useState(null) // 'renew' | 'freeze' | 'change' | 'pay'
  const [confirm, setConfirm] = useState(null) // { title, message, label, danger, run }
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [mo, ms, pay, att, st] = await Promise.all([
      supabase.from('member_overview').select('*').eq('id', id).maybeSingle(),
      supabase.from('memberships').select('*').eq('member_id', id).order('start_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('payments').select('*').eq('member_id', id).order('paid_on', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('attendance').select('id, check_in_time, check_in_date', { count: 'exact' }).eq('member_id', id).order('check_in_time', { ascending: false }).limit(100),
      supabase.from('profiles').select('id, full_name, email'),
    ])
    const err = mo.error || ms.error || pay.error || att.error
    if (err) setError(friendlyError(err))
    setM(mo.data ?? null)
    setMemberships(ms.data || [])
    setPayments(pay.data || [])
    setAttendance({ rows: att.data || [], total: att.count || 0 })
    setStaff(Object.fromEntries((st.data || []).map((s) => [s.id, s.full_name || s.email])))
  }, [id])

  useEffect(() => { setM(undefined); load() }, [load])

  const photos = usePhotoUrls(useMemo(() => [m?.photo_url], [m?.photo_url]))
  const photoUrl = photos[m?.photo_url]

  // Paid per membership, for the "due" column and receipts.
  const paidByMembership = useMemo(() => {
    const out = {}
    for (const p of payments) if (p.membership_id) out[p.membership_id] = (out[p.membership_id] || 0) + Number(p.amount)
    return out
  }, [payments])

  async function remove() {
    setBusy(true)
    const { error } = await supabase.from('members').delete().eq('id', m.id)
    if (error) { setBusy(false); setDeleting(false); return setError(friendlyError(error)) }
    if (m.photo_url) await supabase.storage.from('member-photos').remove([m.photo_url])
    navigate('/members', { replace: true })
  }

  function receiptFor(p) {
    const ms = memberships.find((x) => x.id === p.membership_id)
    if (!ms) return null
    // balance on that membership right after this payment
    const order = (x) => `${x.paid_on}|${x.created_at}`
    const paidUpTo = payments
      .filter((x) => x.membership_id === ms.id && order(x) <= order(p))
      .reduce((a, x) => a + Number(x.amount), 0)
    return {
      gym, member: m, membership: ms, payment: p, balanceDue: Math.max(Number(ms.total_amount) - paidUpTo, 0),
      staffName: staff[p.created_by] || '', dateMode: mode,
    }
  }

  if (m === undefined) return <div className="flex justify-center py-20"><Spinner /></div>
  if (m === null) {
    return (
      <div className="card p-10 text-center">
        <p className="mb-4 text-slate-500">{error || 'This member was not found. They may have been deleted.'}</p>
        <Link to="/members" className="btn-secondary"><ArrowLeft size={16} /> Back to members</Link>
      </div>
    )
  }

  const age = m.date_of_birth ? Math.floor(daysBetween(m.date_of_birth, npToday()) / 365.25) : null
  const running = ['active', 'expiring'].includes(m.status) && m.start_date <= npToday()
  const doneAction = () => { setAction(null); load() }
  const askConfirm = (c) => setConfirm(c)
  async function runConfirm() {
    setBusy(true)
    const err = await confirm.run()
    setBusy(false)
    setConfirm(null)
    if (err) setError(friendlyError(err))
    load()
  }

  return (
    <div className="space-y-5">
      <Link to="/members" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
        <ArrowLeft size={16} /> Members
      </Link>

      {/* Header */}
      <div className="card p-5">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <Avatar name={m.full_name} url={photoUrl} size={88} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">{m.full_name}</h1>
              <StatusBadge status={m.status} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-500">
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{m.member_code}</span>
              <span className="flex items-center gap-1"><Phone size={14} /> {m.phone}</span>
              {age != null && <span>{age} yrs{m.gender ? ` · ${m.gender[0].toUpperCase()}${m.gender.slice(1)}` : ''}</span>}
              <span>Joined {fmt(m.joined_on)}</span>
            </div>
          </div>
          <ContactButtons phone={m.phone} />
        </div>

        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <button className="btn-primary" onClick={() => setAction('renew')}><RefreshCw size={16} /> Renew</button>
          {m.status === 'frozen'
            ? <button className="btn-secondary" onClick={() => askConfirm({
                title: `Unfreeze ${m.full_name}?`, label: 'Unfreeze now',
                message: `The membership becomes active again today. Unused frozen days are taken off the end date (frozen until ${fmt(m.freeze_until)}).`,
                run: async () => (await supabase.rpc('unfreeze_membership', { p_member_id: m.id })).error,
              })}><Sun size={16} /> Unfreeze</button>
            : <button className="btn-secondary" disabled={!running} title={running ? '' : 'Only a running membership can be frozen'} onClick={() => setAction('freeze')}><Snowflake size={16} /> Freeze</button>}
          <button className="btn-secondary" disabled={!running} title={running ? '' : 'Needs a running membership. Use Renew instead.'} onClick={() => setAction('change')}><ArrowUpDown size={16} /> Change plan</button>
          <button className={m.balance_due > 0 ? 'btn-primary' : 'btn-secondary'} onClick={() => setAction('pay')}><Wallet size={16} /> Record payment</button>
          <button className="btn-secondary" onClick={() => setEditing(true)}><Pencil size={16} /> Edit</button>
          {isAdmin && (
            <button className="btn-secondary text-red-600 dark:text-red-400 sm:ml-auto" onClick={() => setDeleting(true)}><Trash2 size={16} /> Delete</button>
          )}
        </div>
      </div>

      <Alert>{error}</Alert>

      {m.medical_notes && (
        <div className="flex gap-3 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <div><b>Medical note:</b> {m.medical_notes}</div>
        </div>
      )}

      {/* Membership + balance */}
      <div className="grid gap-4 lg:grid-cols-3">
        <CurrentMembership m={m} fmt={fmt} />
        <div className="card p-5">
          <div className="text-sm text-slate-500">Balance due</div>
          <div className={`mt-1 text-3xl font-bold ${m.balance_due > 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`}>
            {formatNPR(m.balance_due)}
          </div>
          <div className="mt-3 space-y-1 text-sm text-slate-500">
            <div className="flex justify-between"><span>Total billed</span><span>{formatNPR(m.total_billed)}</span></div>
            <div className="flex justify-between"><span>Total paid</span><span>{formatNPR(m.total_paid)}</span></div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
        {TABS.map(({ id: t, label, icon: Icon }) => (
          <button key={t} onClick={() => setTab(t)}
            className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${tab === t
              ? 'bg-white shadow-sm dark:bg-slate-800' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>
            <Icon size={16} /> {label}
            {t === 'attendance' && <span className="text-xs opacity-60">{attendance.total}</span>}
          </button>
        ))}
      </div>

      {tab === 'overview' && <Overview m={m} fmt={fmt} gym={gym} />}

      {tab === 'memberships' && (
        <List empty="No memberships yet.">
          {memberships.map((ms) => {
            const st = membershipStatus(ms)
            const kind = { new: 'Joined', renewal: 'Renewal', upgrade: 'Plan change' }[ms.kind]
            const due = Math.max(Number(ms.total_amount) - (paidByMembership[ms.id] || 0), 0)
            return (
              <div key={ms.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{ms.plan_name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[st].cls}`}>{STATUS[st].label}</span>
                    <span className="text-xs text-slate-500">{kind}</span>
                  </div>
                  <div className="text-sm text-slate-500">
                    {fmt(ms.start_date)} → {fmt(ms.end_date)}
                    {ms.frozen_days > 0 && ` · frozen ${ms.frozen_days} days`}
                  </div>
                  {ms.note && <div className="text-xs text-slate-500">{ms.note}</div>}
                </div>
                <div className="text-right text-sm">
                  <div className="font-semibold">{formatNPR(ms.total_amount)}</div>
                  {Number(ms.discount) > 0 && <div className="text-xs text-green-600">incl. {formatNPR(ms.discount)} discount</div>}
                  {due > 0 && <div className="text-xs font-semibold text-red-600 dark:text-red-400">Due {formatNPR(due)}</div>}
                </div>
                {isAdmin && !paidByMembership[ms.id] && ['active', 'frozen'].includes(ms.status) && (
                  <button className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950" title="Cancel (entered by mistake)"
                    onClick={() => askConfirm({
                      title: `Cancel ${ms.plan_name} (${fmt(ms.start_date)})?`, label: 'Cancel membership', danger: true,
                      message: 'Use this for a membership entered by mistake. It stays in history as cancelled and no longer counts towards dues. This cannot be undone.',
                      run: async () => (await supabase.from('memberships').update({ status: 'cancelled' }).eq('id', ms.id)).error,
                    })}><X size={16} /></button>
                )}
              </div>
            )
          })}
        </List>
      )}

      {tab === 'payments' && (
        <List empty="No payments recorded.">
          {payments.map((p) => {
            const r = receiptFor(p)
            return (
              <div key={p.id} className="flex items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{formatNPR(p.amount)} <span className="font-normal text-slate-500">· {methodLabel(p.method)}</span></div>
                  <div className="truncate text-sm text-slate-500">
                    {fmt(p.paid_on)} · {p.receipt_no}{p.note ? ` · ${p.note}` : ''}{staff[p.created_by] ? ` · by ${staff[p.created_by]}` : ''}
                  </div>
                </div>
                {r && (
                  <button className="btn-secondary px-3 py-1.5" onClick={() => downloadReceiptPdf(r)} title="Download receipt">
                    <Download size={14} /> <span className="hidden sm:inline">Receipt</span>
                  </button>
                )}
                {isAdmin && (
                  <button className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950" title="Delete payment"
                    onClick={() => askConfirm({
                      title: `Delete payment ${p.receipt_no}?`, label: 'Delete payment', danger: true,
                      message: `${formatNPR(p.amount)} (${methodLabel(p.method)}, ${fmt(p.paid_on)}) will be removed and added back to the member's dues. This cannot be undone.`,
                      run: async () => (await supabase.from('payments').delete().eq('id', p.id)).error,
                    })}><Trash2 size={16} /></button>
                )}
              </div>
            )
          })}
        </List>
      )}

      {tab === 'attendance' && <Attendance data={attendance} fmt={fmt} />}

      {action === 'renew' && <RenewModal open member={m} onClose={() => setAction(null)} onDone={doneAction} />}
      {action === 'freeze' && <FreezeModal open member={m} onClose={() => setAction(null)} onDone={doneAction} />}
      {action === 'change' && <ChangePlanModal open member={m} onClose={() => setAction(null)} onDone={doneAction} />}
      {action === 'pay' && <PaymentModal open member={m} onClose={() => setAction(null)} onDone={doneAction} />}

      <ConfirmDialog open={!!confirm} danger={confirm?.danger} busy={busy} title={confirm?.title} confirmLabel={confirm?.label}
        message={confirm?.message} onConfirm={runConfirm} onCancel={() => setConfirm(null)} />

      <EditMemberModal open={editing} member={m} photoUrl={photoUrl} onClose={() => setEditing(false)}
        onSaved={() => { setEditing(false); load() }} />

      <ConfirmDialog open={deleting} danger busy={busy} title={`Delete ${m.full_name}?`} confirmLabel="Delete member"
        message={<>This permanently deletes <b>{m.full_name} ({m.member_code})</b> with all their memberships, {payments.length} payment(s) and {attendance.total} check-in(s). Revenue reports will no longer include their payments. <b>This cannot be undone.</b></>}
        onConfirm={remove} onCancel={() => setDeleting(false)} />

    </div>
  )
}

function CurrentMembership({ m, fmt }) {
  if (!m.membership_id) {
    return (
      <div className="card p-5 lg:col-span-2">
        <div className="text-sm text-slate-500">Current membership</div>
        <p className="mt-2 text-slate-500">No active membership.</p>
      </div>
    )
  }
  const frozen = m.status === 'frozen'
  const used = m.total_days ? Math.min(Math.max((m.total_days - Math.max(m.days_left, 0)) / m.total_days, 0), 1) : 1
  return (
    <div className="card p-5 lg:col-span-2">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm text-slate-500">Current membership</div>
          <div className="mt-1 text-xl font-bold">{m.plan_name}</div>
          <div className="text-sm text-slate-500">{fmt(m.start_date)} → {fmt(m.end_date)}</div>
        </div>
        <div className="text-right">
          <div className={`text-3xl font-bold ${m.days_left < 0 ? 'text-red-600 dark:text-red-400' : ''}`}>{Math.abs(m.days_left)}</div>
          <div className="text-xs text-slate-500">{m.days_left < 0 ? 'days since expiry' : m.days_left === 1 ? 'day left' : 'days left'}</div>
        </div>
      </div>
      <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className={`h-full rounded-full ${STATUS[m.status].bar}`} style={{ width: `${Math.round(used * 100)}%` }} />
      </div>
      <div className="mt-2 text-sm text-slate-500">
        {m.start_date > npToday() && !frozen
          ? <span>Renewed: this period starts {fmt(m.start_date)}.</span>
          : frozen
          ? <span className="flex items-center gap-1"><Snowflake size={14} /> Frozen until {fmt(m.freeze_until)}. End date already extended.</span>
          : daysText(m.days_left)}
      </div>
    </div>
  )
}

function Overview({ m, fmt, gym }) {
  const bmi = m.height_cm && m.weight_kg ? (m.weight_kg / (m.height_cm / 100) ** 2).toFixed(1) : null
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <InfoCard title="Personal" icon={User} rows={[
        ['Email', m.email], ['Address', m.address], ['Date of birth', m.date_of_birth && fmt(m.date_of_birth)],
        ['Trainer', m.trainer_name], ['Shift', m.shift], ['Last visit', m.last_check_in && new Date(m.last_check_in).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })],
      ]} />
      <InfoCard title="Emergency contact" icon={Phone} rows={[
        ['Name', m.emergency_name], ['Relation', m.emergency_relation],
        ['Phone', m.emergency_phone && <a className="text-brand-600 hover:underline" href={`tel:${m.emergency_phone}`}>{m.emergency_phone}</a>],
      ]} />
      <InfoCard title="Health" icon={HeartPulse} rows={[
        ['Height', m.height_cm && `${m.height_cm} cm`], ['Weight', m.weight_kg && `${m.weight_kg} kg`],
        ['BMI', bmi], ['Goal', m.fitness_goal && goalLabel(m.fitness_goal)],
      ]} />
      <MemberQrCard member={m} gym={gym} />
    </div>
  )
}

function InfoCard({ title, icon: Icon, rows }) {
  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center gap-2 font-semibold"><Icon size={16} className="text-slate-400" /> {title}</div>
      <dl className="space-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="shrink-0 text-slate-500">{k}</dt>
            <dd className="min-w-0 break-words text-right">{v || <span className="text-slate-400">—</span>}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function List({ children, empty }) {
  const items = [].concat(children).filter(Boolean)
  return items.length
    ? <div className="card divide-y divide-slate-100 dark:divide-slate-800">{items}</div>
    : <div className="card p-8 text-center text-slate-500">{empty}</div>
}

function Attendance({ data, fmt }) {
  const today = npToday()
  const month = today.slice(0, 7)
  const thisMonth = data.rows.filter((r) => r.check_in_date.startsWith(month)).length
  const last30 = data.rows.filter((r) => daysBetween(r.check_in_date, today) < 30).length
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {[['Total visits', data.total], ['This month', thisMonth], ['Last 30 days', last30]].map(([k, v]) => (
          <div key={k} className="card p-4 text-center">
            <div className="text-2xl font-bold">{v}</div>
            <div className="text-xs text-slate-500">{k}</div>
          </div>
        ))}
      </div>
      <List empty="No check-ins yet.">
        {data.rows.map((r) => {
          const t = new Date(r.check_in_time)
          return (
            <div key={r.id} className="flex justify-between gap-3 px-4 py-2.5 text-sm">
              <span>{fmt(r.check_in_date)} <span className="text-slate-500">· {t.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'Asia/Kathmandu' })}</span></span>
              <span className="text-slate-500">{t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kathmandu' })}</span>
            </div>
          )
        })}
      </List>
      {data.total > data.rows.length && <p className="text-center text-xs text-slate-500">Showing the latest {data.rows.length} check-ins.</p>}
    </div>
  )
}
