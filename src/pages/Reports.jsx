import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3, FileDown, FileSpreadsheet, Users, Wallet } from 'lucide-react'
import NepaliDate from 'nepali-date-converter'
import { supabase, friendlyError } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatNPR, npToday } from '../lib/format'
import { useDates } from '../lib/useDates'
import { addDays, addMonths, daysBetween } from '../lib/membership'
import { PAYMENT_METHODS, methodLabel } from '../lib/constants'
import { STATUS } from '../lib/status'
import { fetchAll } from '../lib/fetchAll'
import { downloadCsv, downloadPdfReport } from '../lib/export'
import BarChart from '../components/BarChart'
import StatusBadge from '../components/StatusBadge'
import Spinner from '../components/Spinner'
import { Alert } from '../components/ui'

const TABS = [
  { id: 'revenue', label: 'Revenue', icon: Wallet },
  { id: 'members', label: 'Joins & renewals', icon: Users },
  { id: 'dues', label: 'Dues', icon: BarChart3 },
]

const localIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const npDateOf = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date(ts))
const monthKey = (iso) => iso.slice(0, 7)
const monthName = (key) => new Date(`${key}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—')
const num = (v) => Math.round(Number(v) * 100) / 100

function presets(today) {
  const m0 = `${today.slice(0, 8)}01`
  const bs = new NepaliDate(new Date(`${today}T00:00:00`))
  const fyStart = localIso(new NepaliDate(bs.getMonth() >= 3 ? bs.getYear() : bs.getYear() - 1, 3, 1).toJsDate())
  return [
    { id: 'month', label: 'This month', from: m0, to: today },
    { id: 'last', label: 'Last month', from: addMonths(m0, -1), to: addDays(m0, -1) },
    { id: '3m', label: 'Last 3 months', from: addMonths(m0, -2), to: today },
    { id: 'fy', label: 'This fiscal year', from: fyStart, to: today },
    { id: 'year', label: 'This year (AD)', from: `${today.slice(0, 4)}-01-01`, to: today },
  ]
}

export default function Reports() {
  const { gym } = useAuth()
  const { fmt } = useDates()
  const today = npToday()
  const P = useMemo(() => presets(today), [today])
  const [tab, setTab] = useState('revenue')
  const [from, setFrom] = useState(P[0].from)
  const [to, setTo] = useState(P[0].to)
  const active = P.find((p) => p.from === from && p.to === to)
  const period = `${fmt(from)} – ${fmt(to)}`

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Reports</h1>
        <p className="text-sm text-slate-500">Admin only. Export any report to Excel (CSV) or PDF.</p>
      </div>

      <div className="flex w-fit gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => setTab(id)}
            className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${tab === id ? 'bg-white shadow-sm dark:bg-slate-800' : 'text-slate-500'}`}>
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>

      {tab !== 'dues' && (
        <div className="card flex flex-wrap items-center gap-2 p-3">
          {P.map((p) => (
            <button key={p.id} onClick={() => { setFrom(p.from); setTo(p.to) }}
              className={`rounded-full border px-3 py-1 text-sm ${active?.id === p.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 dark:border-slate-700'}`}>
              {p.label}
            </button>
          ))}
          <div className="flex items-center gap-2 sm:ml-auto">
            <input type="date" className="input w-auto py-1.5" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} aria-label="From" />
            <span className="text-slate-400">–</span>
            <input type="date" className="input w-auto py-1.5" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} aria-label="To" />
          </div>
        </div>
      )}

      {tab === 'revenue' && <Revenue key={from + to} from={from} to={to} period={period} gym={gym} fmt={fmt} />}
      {tab === 'members' && <MembersReport key={from + to} from={from} to={to} period={period} gym={gym} fmt={fmt} today={today} />}
      {tab === 'dues' && <Dues gym={gym} fmt={fmt} today={today} />}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Shared bits                                                        */
/* ------------------------------------------------------------------ */

function Exports({ onCsv, onPdf, disabled }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="flex flex-wrap gap-2">
      <button className="btn-secondary" disabled={disabled} onClick={onCsv}><FileSpreadsheet size={16} /> Excel (CSV)</button>
      <button className="btn-secondary" disabled={disabled || busy} onClick={async () => { setBusy(true); try { await onPdf() } finally { setBusy(false) } }}>
        <FileDown size={16} /> {busy ? 'Making PDF…' : 'PDF'}
      </button>
    </div>
  )
}

function Cards({ items }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map(([label, value, note]) => (
        <div key={label} className="card p-4">
          <div className="text-xs font-medium text-slate-500">{label}</div>
          <div className="mt-1 text-2xl font-bold tracking-tight">{value}</div>
          {note && <div className="text-xs text-slate-500">{note}</div>}
        </div>
      ))}
    </div>
  )
}

function Table({ title, head, rows, align = {}, foot, max }) {
  const shown = max ? rows.slice(0, max) : rows
  const cls = (i) => (align[i] === 'right' ? 'text-right' : '')
  return (
    <div className="card overflow-hidden">
      {title && <div className="border-b border-slate-100 px-4 py-3 font-semibold dark:border-slate-800">{title}</div>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
            <tr>{head.map((h, i) => <th key={h} className={`whitespace-nowrap px-4 py-2 ${cls(i)}`}>{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {shown.length === 0
              ? <tr><td colSpan={head.length} className="px-4 py-6 text-center text-slate-500">Nothing in this period.</td></tr>
              : shown.map((r, j) => <tr key={j}>{r.map((c, i) => <td key={i} className={`whitespace-nowrap px-4 py-2 ${cls(i)}`}>{c}</td>)}</tr>)}
          </tbody>
          {foot && rows.length > 0 && (
            <tfoot className="bg-slate-50 font-semibold dark:bg-slate-800/50">
              <tr>{foot.map((c, i) => <td key={i} className={`whitespace-nowrap px-4 py-2 ${cls(i)}`}>{c}</td>)}</tr>
            </tfoot>
          )}
        </table>
      </div>
      {max && rows.length > max && <div className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">Showing {max} of {rows.length}. The export includes all rows.</div>}
    </div>
  )
}

function useLoad(fn, deps) {
  const [state, setState] = useState({ data: null, error: '' })
  useEffect(() => {
    let cancelled = false
    fn().then((data) => !cancelled && setState({ data, error: '' }))
      .catch((e) => !cancelled && setState({ data: null, error: friendlyError(e) }))
    return () => { cancelled = true }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return state
}

const fileStamp = (from, to) => (from === to ? from : `${from}_to_${to}`)

/* ------------------------------------------------------------------ */
/* Revenue                                                            */
/* ------------------------------------------------------------------ */

function Revenue({ from, to, period, gym, fmt }) {
  const [plan, setPlan] = useState('')
  const [method, setMethod] = useState('')
  const { data, error } = useLoad(() => fetchAll(() => supabase.from('payments')
    .select('id, amount, method, paid_on, receipt_no, note, members(full_name, member_code, phone), memberships(plan_name, kind)')
    .gte('paid_on', from).lte('paid_on', to).order('paid_on').order('id')), [from, to])

  const plans = useMemo(() => [...new Set((data || []).map((p) => p.memberships?.plan_name || 'Other'))].sort(), [data])
  const rows = useMemo(() => (data || []).filter((p) =>
    (!plan || (p.memberships?.plan_name || 'Other') === plan) && (!method || p.method === method)), [data, plan, method])

  const r = useMemo(() => {
    const total = rows.reduce((a, p) => a + Number(p.amount), 0)
    const group = (keyFn) => {
      const m = new Map()
      for (const p of rows) { const k = keyFn(p); const g = m.get(k) || { n: 0, amount: 0 }; g.n++; g.amount += Number(p.amount); m.set(k, g) }
      return [...m.entries()].sort((a, b) => b[1].amount - a[1].amount)
    }
    const daily = daysBetween(from, to) <= 62
    const buckets = []
    if (daily) for (let d = from; d <= to; d = addDays(d, 1)) buckets.push(d)
    else for (let m = monthKey(from); m <= monthKey(to); m = monthKey(addMonths(`${m}-01`, 1))) buckets.push(m)
    const sums = Object.fromEntries(buckets.map((b) => [b, 0]))
    for (const p of rows) sums[daily ? p.paid_on : monthKey(p.paid_on)] += Number(p.amount)
    const trend = buckets.map((b) => ({ label: daily ? String(Number(b.slice(8))) : monthName(b), value: sums[b] }))
    return {
      total, count: rows.length, daily, trend,
      byMethod: group((p) => p.method),
      byPlan: group((p) => p.memberships?.plan_name || 'Other'),
      byKind: group((p) => ({ new: 'New joins', renewal: 'Renewals', upgrade: 'Plan changes' }[p.memberships?.kind] || 'Other')),
    }
  }, [rows, from, to])

  if (error) return <Alert>{error}</Alert>
  if (!data) return <div className="flex justify-center py-16"><Spinner /></div>

  const days = daysBetween(from, to) + 1
  const breakdown = (list, label) => list.map(([k, g]) => [label(k), g.n, formatNPR(g.amount), pct(g.amount, r.total)])
  const detail = rows.map((p) => [fmt(p.paid_on), p.receipt_no, p.members?.full_name || 'Deleted member', p.members?.member_code || '',
    p.memberships?.plan_name || '', methodLabel(p.method), formatNPR(p.amount)])

  function csv() {
    downloadCsv(`revenue_${fileStamp(from, to)}.csv`,
      ['Date', 'Receipt no.', 'Member', 'Member ID', 'Phone', 'Plan', 'Type', 'Method', 'Amount (Rs.)', 'Note'],
      rows.map((p) => [p.paid_on, p.receipt_no, p.members?.full_name || 'Deleted member', p.members?.member_code || '', p.members?.phone || '',
        p.memberships?.plan_name || '', p.memberships?.kind || '', methodLabel(p.method), num(p.amount), p.note || '']))
  }
  function pdf() {
    const filters = [plan && `Plan: ${plan}`, method && `Method: ${methodLabel(method)}`].filter(Boolean).join(', ')
    return downloadPdfReport({
      gym, title: 'Revenue report', period: period + (filters ? `  ·  ${filters}` : ''), filename: `revenue_${fileStamp(from, to)}.pdf`,
      summary: [['Total collected', formatNPR(r.total)], ['Payments', String(r.count)], ['Average per day', formatNPR(Math.round(r.total / days))]],
      tables: [
        { title: 'By payment method', head: ['Method', 'Payments', 'Amount', 'Share'], body: breakdown(r.byMethod, methodLabel), align: { 1: 'right', 2: 'right', 3: 'right' } },
        { title: 'By plan', head: ['Plan', 'Payments', 'Amount', 'Share'], body: breakdown(r.byPlan, (k) => k), align: { 1: 'right', 2: 'right', 3: 'right' } },
        { title: 'By type', head: ['Type', 'Payments', 'Amount', 'Share'], body: breakdown(r.byKind, (k) => k), align: { 1: 'right', 2: 'right', 3: 'right' } },
        { title: 'All payments', head: ['Date', 'Receipt', 'Member', 'ID', 'Plan', 'Method', 'Amount'], body: detail, align: { 6: 'right' },
          foot: ['', '', '', '', '', 'Total', formatNPR(r.total)] },
      ],
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <select className="input w-auto" value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="Plan">
            <option value="">All plans</option>
            {plans.map((p) => <option key={p}>{p}</option>)}
          </select>
          <select className="input w-auto" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Payment method">
            <option value="">All methods</option>
            {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </div>
        <Exports onCsv={csv} onPdf={pdf} disabled={!rows.length} />
      </div>

      <Cards items={[
        ['Total collected', formatNPR(r.total), period],
        ['Payments', r.count],
        ['Average per day', formatNPR(Math.round(r.total / days)), `${days} day${days === 1 ? '' : 's'}`],
        ['Average payment', formatNPR(r.count ? Math.round(r.total / r.count) : 0)],
      ]} />

      <BarChart title={r.daily ? 'Revenue per day' : 'Revenue per month'} subtitle={period} data={r.trend}
        format={formatNPR} short={(v) => (v >= 100000 ? `${+(v / 100000).toFixed(1)}L` : v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(v))} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Table title="By payment method" head={['Method', 'Count', 'Amount', 'Share']} align={{ 1: 'right', 2: 'right', 3: 'right' }} rows={breakdown(r.byMethod, methodLabel)} />
        <Table title="By plan" head={['Plan', 'Count', 'Amount', 'Share']} align={{ 1: 'right', 2: 'right', 3: 'right' }} rows={breakdown(r.byPlan, (k) => k)} />
        <Table title="By type" head={['Type', 'Count', 'Amount', 'Share']} align={{ 1: 'right', 2: 'right', 3: 'right' }} rows={breakdown(r.byKind, (k) => k)} />
      </div>

      <Table title="Payments" head={['Date', 'Receipt', 'Member', 'ID', 'Plan', 'Method', 'Amount']} align={{ 6: 'right' }}
        rows={detail} max={100} foot={['', '', '', '', '', 'Total', formatNPR(r.total)]} />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* New joins vs renewals vs expired                                   */
/* ------------------------------------------------------------------ */

function MembersReport({ from, to, period, gym, fmt, today }) {
  const { data, error } = useLoad(() => fetchAll(() => supabase.from('memberships')
    .select('id, member_id, plan_name, kind, status, start_date, end_date, created_at, total_amount, members(id, full_name, member_code, phone)')
    .neq('status', 'cancelled').order('id')), [])

  const r = useMemo(() => {
    if (!data) return null
    const inRange = (d) => d >= from && d <= to
    const byMember = new Map()
    for (const ms of data) { const l = byMember.get(ms.member_id) || []; l.push(ms); byMember.set(ms.member_id, l) }

    const joins = data.filter((ms) => ms.kind === 'new' && inRange(ms.start_date))
    const renewals = data.filter((ms) => ms.kind !== 'new' && inRange(npDateOf(ms.created_at)))
    // memberships that ran out in the period (plan changes don't count - they were replaced early)
    const lastDay = to < today ? to : addDays(today, -1)
    const ended = data.filter((ms) => ['active', 'frozen'].includes(ms.status) && ms.end_date >= from && ms.end_date <= lastDay)
    const renewedAfter = (ms) => (byMember.get(ms.member_id) || []).some((o) => o.id !== ms.id && o.start_date > ms.end_date)
    const expired = ended.filter((ms) => !renewedAfter(ms))
    const renewedCount = ended.length - expired.length

    const months = []
    for (let m = monthKey(from); m <= monthKey(to); m = monthKey(addMonths(`${m}-01`, 1))) months.push(m)
    const per = Object.fromEntries(months.map((m) => [m, { joins: 0, renewals: 0, expired: 0 }]))
    for (const ms of joins) per[monthKey(ms.start_date)].joins++
    for (const ms of renewals) per[monthKey(npDateOf(ms.created_at))].renewals++
    for (const ms of expired) per[monthKey(ms.end_date)].expired++
    return { joins, renewals, expired, ended, renewedCount, months, per }
  }, [data, from, to, today])

  if (error) return <Alert>{error}</Alert>
  if (!r) return <div className="flex justify-center py-16"><Spinner /></div>

  const monthRows = r.months.map((m) => [monthName(m), r.per[m].joins, r.per[m].renewals, r.per[m].expired])
  const sum = (k) => r.months.reduce((a, m) => a + r.per[m][k], 0)
  const person = (ms) => [ms.members?.full_name || 'Deleted member', ms.members?.member_code || '', ms.members?.phone || '']
  const list = [
    ...r.joins.map((ms) => ['New join', ...person(ms), ms.plan_name, ms.start_date, ms.end_date]),
    ...r.renewals.map((ms) => [ms.kind === 'upgrade' ? 'Plan change' : 'Renewal', ...person(ms), ms.plan_name, ms.start_date, ms.end_date]),
    ...r.expired.map((ms) => ['Expired (not renewed)', ...person(ms), ms.plan_name, ms.start_date, ms.end_date]),
  ]
  const expiredRows = r.expired.sort((a, b) => b.end_date.localeCompare(a.end_date))
    .map((ms) => [ms.members ? <Link className="hover:underline" to={`/members/${ms.members.id}`}>{ms.members.full_name}</Link> : 'Deleted member',
      ms.members?.member_code, ms.members?.phone, ms.plan_name, fmt(ms.end_date)])

  function csv() {
    downloadCsv(`joins-renewals-expired_${fileStamp(from, to)}.csv`, ['Type', 'Member', 'Member ID', 'Phone', 'Plan', 'Start', 'End'], list)
  }
  function pdf() {
    return downloadPdfReport({
      gym, title: 'New joins, renewals and expired', period, filename: `joins-renewals-expired_${fileStamp(from, to)}.pdf`,
      summary: [['New joins', String(r.joins.length)], ['Renewals & plan changes', String(r.renewals.length)],
        ['Expired, not renewed', String(r.expired.length)], ['Renewal rate', pct(r.renewedCount, r.ended.length)]],
      tables: [
        { title: 'By month', head: ['Month', 'New joins', 'Renewals', 'Expired'], body: monthRows, align: { 1: 'right', 2: 'right', 3: 'right' },
          foot: ['Total', sum('joins'), sum('renewals'), sum('expired')] },
        { title: 'Details', head: ['Type', 'Member', 'ID', 'Phone', 'Plan', 'Start', 'End'], body: list.map((l) => [...l.slice(0, 5), fmt(l[5]), fmt(l[6])]) },
      ],
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Exports onCsv={csv} onPdf={pdf} disabled={!list.length} /></div>
      <Cards items={[
        ['New joins', r.joins.length, 'Started in this period'],
        ['Renewals', r.renewals.length, 'Incl. plan changes'],
        ['Expired, not renewed', r.expired.length, 'Ended in this period'],
        ['Renewal rate', pct(r.renewedCount, r.ended.length), `${r.renewedCount} of ${r.ended.length} that ended`],
      ]} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Table title="By month" head={['Month', 'New joins', 'Renewals', 'Expired']} align={{ 1: 'right', 2: 'right', 3: 'right' }}
          rows={monthRows} foot={['Total', sum('joins'), sum('renewals'), sum('expired')]} />
        <BarChart title="New joins per month" subtitle={period} integer data={r.months.map((m) => ({ label: monthName(m), value: r.per[m].joins }))}
          format={(v) => `${v} new member${v === 1 ? '' : 's'}`} short={String} />
      </div>
      <Table title="Expired and not renewed" head={['Member', 'ID', 'Phone', 'Plan', 'Ended']} rows={expiredRows} max={100} />
      <p className="text-xs text-slate-500">
        Renewals are counted on the day they were sold. "Expired" means the membership ended in this period and the member has no later membership.
      </p>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Dues                                                               */
/* ------------------------------------------------------------------ */

function Dues({ gym, fmt, today }) {
  const { data, error } = useLoad(() => fetchAll(() => supabase.from('member_overview')
    .select('id, full_name, member_code, phone, plan_name, end_date, status, total_billed, total_paid, balance_due')
    .gt('balance_due', 0).order('balance_due', { ascending: false }).order('id')), [])

  if (error) return <Alert>{error}</Alert>
  if (!data) return <div className="flex justify-center py-16"><Spinner /></div>

  const total = data.reduce((a, m) => a + Number(m.balance_due), 0)
  const lapsed = data.filter((m) => ['expired', 'none'].includes(m.status))
  const lapsedTotal = lapsed.reduce((a, m) => a + Number(m.balance_due), 0)

  function csv() {
    downloadCsv(`dues_${today}.csv`, ['Member', 'Member ID', 'Phone', 'Plan', 'Status', 'Ends', 'Billed (Rs.)', 'Paid (Rs.)', 'Due (Rs.)'],
      data.map((m) => [m.full_name, m.member_code, m.phone, m.plan_name || '', STATUS[m.status]?.label || m.status, m.end_date || '',
        num(m.total_billed), num(m.total_paid), num(m.balance_due)]))
  }
  function pdf() {
    return downloadPdfReport({
      gym, title: 'Dues report', period: `As of ${fmt(today)}`, filename: `dues_${today}.pdf`,
      summary: [['Total dues', formatNPR(total)], ['Members with dues', String(data.length)], ['Of which expired members', `${lapsed.length} (${formatNPR(lapsedTotal)})`]],
      tables: [{
        title: 'Members with dues', head: ['Member', 'ID', 'Phone', 'Plan', 'Status', 'Ends', 'Due'],
        body: data.map((m) => [m.full_name, m.member_code, m.phone, m.plan_name || '', STATUS[m.status]?.label || m.status, fmt(m.end_date), formatNPR(m.balance_due)]),
        align: { 6: 'right' }, foot: ['', '', '', '', '', 'Total', formatNPR(total)],
      }],
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">Current balances as of {fmt(today)}.</p>
        <Exports onCsv={csv} onPdf={pdf} disabled={!data.length} />
      </div>
      <Cards items={[
        ['Total dues', formatNPR(total)],
        ['Members with dues', data.length],
        ['Owed by expired members', formatNPR(lapsedTotal), `${lapsed.length} member${lapsed.length === 1 ? '' : 's'}: harder to collect`],
        ['Average due', formatNPR(data.length ? Math.round(total / data.length) : 0)],
      ]} />
      <Table head={['Member', 'ID', 'Phone', 'Plan', 'Status', 'Ends', 'Billed', 'Paid', 'Due']} align={{ 6: 'right', 7: 'right', 8: 'right' }}
        rows={data.map((m) => [<Link key={m.id} className="font-medium hover:underline" to={`/members/${m.id}`}>{m.full_name}</Link>, m.member_code, m.phone,
          m.plan_name || '—', <StatusBadge key="s" status={m.status} />, fmt(m.end_date), formatNPR(m.total_billed), formatNPR(m.total_paid),
          <span key="d" className="font-semibold text-red-600 dark:text-red-400">{formatNPR(m.balance_due)}</span>])}
        foot={['Total', '', '', '', '', '', '', '', formatNPR(total)]} />
    </div>
  )
}
