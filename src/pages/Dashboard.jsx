import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle, CalendarCheck, Cake, CheckCircle2, Clock, Sparkles, TrendingDown, TrendingUp, UserPlus, Users, Wallet, XCircle,
} from 'lucide-react'
import { supabase, friendlyError } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatBS, formatNPR } from '../lib/format'
import { useDates } from '../lib/useDates'
import { addDays, daysText } from '../lib/membership'
import { usePhotoUrls } from '../lib/photos'
import { reminderText } from '../lib/messages'
import Avatar from '../components/Avatar'
import BarChart from '../components/BarChart'
import ContactButtons from '../components/ContactButtons'
import Spinner from '../components/Spinner'
import { Alert } from '../components/ui'

const LIST_COLS = 'id, full_name, member_code, phone, photo_url, plan_name, end_date, days_left, balance_due, status'

const compactNPR = (v) => (v >= 100000 ? `${+(v / 100000).toFixed(1)}L` : v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(v))
const monthLabel = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { month: 'short' })

export default function Dashboard() {
  const { profile, gym, isAdmin } = useAuth()
  const { fmt, mode } = useDates()
  const [stats, setStats] = useState(null)
  const [expiring, setExpiring] = useState([])
  const [expired, setExpired] = useState([])
  const [error, setError] = useState('')
  const [seeding, setSeeding] = useState(false)
  const [seedMsg, setSeedMsg] = useState('')

  const load = useCallback(async () => {
    const { data: s, error: sErr } = await supabase.rpc('dashboard_stats')
    if (sErr) { setError(friendlyError(sErr)); setStats({}); return }
    const [ex, ed] = await Promise.all([
      supabase.from('member_overview').select(LIST_COLS).eq('status', 'expiring').order('end_date').limit(30),
      supabase.from('member_overview').select(LIST_COLS).eq('status', 'expired')
        .gte('end_date', addDays(s.today, -30)).order('end_date', { ascending: false }).limit(30),
    ])
    setError('')
    setStats(s)
    setExpiring(ex.data || [])
    setExpired(ed.data || [])
  }, [])

  useEffect(() => { load() }, [load])

  const photos = usePhotoUrls(useMemo(
    () => [...expiring, ...expired, ...(stats?.birthdays || [])].map((m) => m.photo_url),
    [expiring, expired, stats],
  ))

  async function seed() {
    setSeeding(true); setSeedMsg('')
    const { data, error } = await supabase.rpc('seed_sample_data')
    setSeeding(false)
    if (error) return setSeedMsg(friendlyError(error))
    setSeedMsg(`Loaded ${data.members} sample members.`)
    load()
  }

  if (!stats) return <div className="flex justify-center py-20"><Spinner /></div>

  const today = stats.today
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kathmandu' }).format(new Date()))
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const monthly = (stats.monthly || []).map((m) => ({ ...m, label: monthLabel(m.month) }))
  const revChange = isAdmin && stats.revenue_last_month > 0
    ? Math.round(((stats.revenue_month - stats.revenue_last_month) / stats.revenue_last_month) * 100) : null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{greeting}, {profile?.full_name?.split(' ')[0] || 'there'}</h1>
          <p className="text-sm text-slate-500">
            {new Date(`${today}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            {' · '}{formatBS(today)} BS
          </p>
        </div>
        <Link to="/members/new" className="btn-primary"><UserPlus size={16} /> Add member</Link>
      </div>

      <Alert>{error}</Alert>

      {isAdmin && stats.total === 0 && (
        <div className="card flex flex-wrap items-center gap-4 p-5">
          <Sparkles className="text-brand-600" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">No members yet</div>
            <div className="text-sm text-slate-500">Add your first member, or load 14 sample members to try the app.</div>
          </div>
          <button className="btn-secondary" onClick={seed} disabled={seeding}>{seeding ? 'Loading…' : 'Load sample data'}</button>
          {seedMsg && <div className="w-full text-sm text-slate-600 dark:text-slate-300">{seedMsg}</div>}
        </div>
      )}

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat to="/members" icon={Users} label="Total members" value={stats.total} />
        <Stat to="/members?status=active" icon={CheckCircle2} tone="green" label="Active" value={stats.active} />
        <Stat to="/members?status=expiring" icon={Clock} tone="orange" label="Expiring this week" value={stats.expiring} />
        <Stat to="/members?status=expired" icon={XCircle} tone="red" label="Expired" value={stats.expired} />
        <Stat to="/attendance" icon={CalendarCheck} label="Today's check-ins" value={stats.checkins_today} />
        {isAdmin && (
          <Stat to="/payments" icon={Wallet} label="Revenue this month" value={formatNPR(stats.revenue_month)} small
            note={revChange == null ? null : (
              <span className="flex items-center gap-1">
                {revChange >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                {revChange >= 0 ? '+' : ''}{revChange}% vs last month
              </span>
            )} />
        )}
        <Stat to="/payments?tab=dues" icon={AlertCircle} tone={stats.dues_total > 0 ? 'red' : undefined} label="Dues pending"
          value={formatNPR(stats.dues_total)} small note={`${stats.dues_members} member${stats.dues_members === 1 ? '' : 's'}`} />
      </div>

      {/* Lists */}
      <div className="grid gap-4 lg:grid-cols-3">
        <MemberList title="Expiring in next 7 days" icon={Clock} tone="orange" items={expiring} photos={photos}
          more={stats.expiring > expiring.length ? '/members?status=expiring' : null}
          empty="No memberships ending this week."
          detail={(m) => `${m.plan_name} · ends ${fmt(m.end_date)} · ${daysText(m.days_left)}`}
          message={(m) => reminderText('expiring', m, gym, fmt)} />
        <MemberList title="Expired recently" icon={XCircle} tone="red" items={expired} photos={photos}
          more="/members?status=expired&sort=ending"
          empty="Nobody expired in the last 30 days."
          detail={(m) => `${m.plan_name} · ${daysText(m.days_left)}`}
          message={(m) => reminderText('expired', m, gym, fmt)} />
        <MemberList title="Today's birthdays" icon={Cake} tone="pink" items={stats.birthdays || []} photos={photos}
          empty="No birthdays today."
          detail={(m) => `Turns ${m.age} today · ${m.member_code}`}
          message={(m) => reminderText('birthday', m, gym, fmt)} />
      </div>

      {/* Charts: one measure per chart (never two y-axes) */}
      <div className={`grid gap-4 ${isAdmin ? 'lg:grid-cols-2' : ''}`}>
        {isAdmin && (
          <BarChart title="Monthly revenue" subtitle="Payments received, last 6 months" data={monthly.map((m) => ({ label: m.label, value: Number(m.revenue) }))}
            format={formatNPR} short={compactNPR} />
        )}
        <BarChart title="New members" subtitle={`Joined each month, last 6 months · ${monthly.reduce((a, m) => a + m.renewals, 0)} renewals in the same period`}
          data={monthly.map((m) => ({ label: m.label, value: m.new_members }))} integer
          format={(v) => `${v} new member${v === 1 ? '' : 's'}`} short={(v) => String(v)} />
      </div>
      {mode === 'both' && <p className="text-xs text-slate-500">Months on the charts are AD months.</p>}
    </div>
  )
}

const TONES = {
  green: 'text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30',
  orange: 'text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-900/30',
  red: 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/30',
  pink: 'text-pink-600 dark:text-pink-400 bg-pink-50 dark:bg-pink-900/30',
  default: 'text-brand-600 dark:text-brand-300 bg-brand-50 dark:bg-brand-900/30',
}

function Stat({ to, icon: Icon, label, value, tone, small, note }) {
  return (
    <Link to={to} className="card group flex flex-col gap-2 p-4 transition hover:border-brand-300 hover:shadow-md dark:hover:border-brand-800">
      <div className="flex items-center gap-2">
        <span className={`rounded-lg p-1.5 ${TONES[tone] || TONES.default}`}><Icon size={16} /></span>
        <span className="text-xs font-medium leading-tight text-slate-500">{label}</span>
      </div>
      <div className={`font-bold tracking-tight ${small ? 'text-xl' : 'text-3xl'}`}>{value}</div>
      {note && <div className="text-xs text-slate-500">{note}</div>}
    </Link>
  )
}

function MemberList({ title, icon: Icon, tone, items, photos, detail, message, empty, more }) {
  return (
    <div className="card flex flex-col">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <span className={`rounded-lg p-1.5 ${TONES[tone]}`}><Icon size={16} /></span>
        <h3 className="flex-1 font-semibold">{title}</h3>
        <span className="text-sm text-slate-500">{items.length}</span>
      </div>
      {items.length === 0 ? <p className="p-6 text-center text-sm text-slate-500">{empty}</p> : (
        <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {items.map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-4 py-2.5">
              <Avatar name={m.full_name} url={photos[m.photo_url]} size={36} />
              <Link to={`/members/${m.id}`} className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium hover:underline">{m.full_name}</div>
                <div className="truncate text-xs text-slate-500">{detail(m)}</div>
              </Link>
              <ContactButtons phone={m.phone} message={message(m)} />
            </div>
          ))}
        </div>
      )}
      {more && items.length > 0 && (
        <Link to={more} className="border-t border-slate-100 px-4 py-2 text-center text-sm text-brand-600 hover:underline dark:border-slate-800">View all</Link>
      )}
    </div>
  )
}
