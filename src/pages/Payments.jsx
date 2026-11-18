import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Search, Wallet } from 'lucide-react'
import { supabase, friendlyError } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatNPR, npToday } from '../lib/format'
import { useDates } from '../lib/useDates'
import { PAYMENT_METHODS, methodLabel } from '../lib/constants'
import { addDays, addMonths } from '../lib/membership'
import { PaymentModal } from '../components/actions/MemberActions'
import StatusBadge from '../components/StatusBadge'
import ContactButtons from '../components/ContactButtons'
import Spinner from '../components/Spinner'
import { Alert } from '../components/ui'

const LIMIT = 2000

function ranges(today) {
  const monthStart = `${today.slice(0, 8)}01`
  const lastMonthStart = addMonths(monthStart, -1)
  return {
    today: { label: 'Today', from: today, to: today },
    week: { label: 'Last 7 days', from: addDays(today, -6), to: today },
    month: { label: 'This month', from: monthStart, to: today },
    lastMonth: { label: 'Last month', from: lastMonthStart, to: addDays(monthStart, -1) },
  }
}

export default function Payments() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'dues' ? 'dues' : 'collections'
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Payments</h1>
      <div className="flex w-fit gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
        {[['collections', 'Collections'], ['dues', 'Dues']].map(([id, label]) => (
          <button key={id} onClick={() => setParams(id === 'dues' ? { tab: 'dues' } : {}, { replace: true })}
            className={`rounded-md px-4 py-2 text-sm font-medium ${tab === id ? 'bg-white shadow-sm dark:bg-slate-800' : 'text-slate-500'}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'collections' ? <Collections /> : <Dues />}
    </div>
  )
}

function Collections() {
  const { isAdmin } = useAuth()
  const { fmt } = useDates()
  const today = npToday()
  const R = useMemo(() => ranges(today), [today])
  const [from, setFrom] = useState(R.month.from)
  const [to, setTo] = useState(today)
  const [method, setMethod] = useState('')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState(null)
  const [staff, setStaff] = useState({})
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('profiles').select('id, full_name, email').then(({ data }) =>
      setStaff(Object.fromEntries((data || []).map((s) => [s.id, s.full_name || s.email]))))
  }, [])

  useEffect(() => {
    if (!from || !to) return
    setRows(null)
    let q = supabase.from('payments').select('*, members(id, full_name, member_code)')
      .gte('paid_on', from).lte('paid_on', to)
      .order('paid_on', { ascending: false }).order('created_at', { ascending: false }).limit(LIMIT)
    if (method) q = q.eq('method', method)
    q.then(({ data, error }) => {
      if (error) setError(friendlyError(error))
      else setError('')
      setRows(data || [])
    })
  }, [from, to, method])

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase()
    if (!s || !rows) return rows
    return rows.filter((p) => `${p.members?.full_name} ${p.members?.member_code} ${p.receipt_no}`.toLowerCase().includes(s))
  }, [rows, search])

  const total = shown?.reduce((a, p) => a + Number(p.amount), 0) ?? 0
  const byMethod = useMemo(() => {
    const out = {}
    for (const p of shown || []) out[p.method] = (out[p.method] || 0) + Number(p.amount)
    return out
  }, [shown])
  const rangeKey = Object.entries(R).find(([, r]) => r.from === from && r.to === to)?.[0]

  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap gap-2">
          {Object.entries(R).map(([k, r]) => (
            <button key={k} onClick={() => { setFrom(r.from); setTo(r.to) }}
              className={`rounded-full border px-3 py-1 text-sm ${rangeKey === k
                ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 dark:border-slate-700'}`}>{r.label}</button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <input className="input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
          <input className="input" type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} aria-label="To" />
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Method">
            <option value="">All methods</option>
            {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Member or receipt no." aria-label="Search payments" />
          </div>
        </div>
      </div>

      <Alert>{error}</Alert>

      {!shown ? <div className="flex justify-center py-12"><Spinner /></div> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="card p-4 sm:col-span-2">
              <div className="text-sm text-slate-500">Collected · {fmt(from)}{from !== to ? ` – ${fmt(to)}` : ''}</div>
              <div className="text-2xl font-bold">{formatNPR(total)}</div>
              <div className="text-xs text-slate-500">{shown.length} payment{shown.length === 1 ? '' : 's'}</div>
            </div>
            {isAdmin && PAYMENT_METHODS.filter((m) => byMethod[m.value]).map((m) => (
              <div key={m.value} className="card p-4">
                <div className="text-sm text-slate-500">{m.label}</div>
                <div className="text-lg font-semibold">{formatNPR(byMethod[m.value])}</div>
              </div>
            ))}
          </div>

          {rows.length >= LIMIT && <Alert type="warn">Showing the latest {LIMIT} payments. Pick a shorter date range to see all.</Alert>}

          {shown.length === 0 ? <div className="card p-10 text-center text-slate-500">No payments in this period.</div> : (
            <div className="card divide-y divide-slate-100 dark:divide-slate-800">
              {shown.map((p) => (
                <div key={p.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      {p.members
                        ? <Link to={`/members/${p.members.id}`} className="font-medium hover:underline">{p.members.full_name}</Link>
                        : <span className="text-slate-400">Deleted member</span>}
                      <span className="font-mono text-xs text-slate-500">{p.members?.member_code}</span>
                    </div>
                    <div className="truncate text-xs text-slate-500">
                      {fmt(p.paid_on)} · {p.receipt_no} · {methodLabel(p.method)}{p.note ? ` · ${p.note}` : ''}{staff[p.created_by] ? ` · by ${staff[p.created_by]}` : ''}
                    </div>
                  </div>
                  <div className="whitespace-nowrap font-semibold">{formatNPR(p.amount)}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Dues() {
  const { fmt } = useDates()
  const [rows, setRows] = useState(null)
  const [paying, setPaying] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    supabase.from('member_overview')
      .select('id, full_name, member_code, phone, plan_name, end_date, status, balance_due')
      .gt('balance_due', 0).order('balance_due', { ascending: false })
      .then(({ data, error }) => { if (error) setError(friendlyError(error)); setRows(data || []) })
  }, [])

  useEffect(() => { load() }, [load])

  if (!rows) return <div className="flex justify-center py-12"><Spinner /></div>
  const total = rows.reduce((a, r) => a + Number(r.balance_due), 0)

  return (
    <div className="space-y-4">
      <Alert>{error}</Alert>
      <div className="card p-4">
        <div className="text-sm text-slate-500">Total dues pending</div>
        <div className="text-2xl font-bold text-red-600 dark:text-red-400">{formatNPR(total)}</div>
        <div className="text-xs text-slate-500">{rows.length} member{rows.length === 1 ? '' : 's'}</div>
      </div>

      {rows.length === 0 ? <div className="card p-10 text-center text-slate-500">No dues. Everyone has paid in full.</div> : (
        <div className="card divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/members/${m.id}`} className="font-medium hover:underline">{m.full_name}</Link>
                  <StatusBadge status={m.status} />
                </div>
                <div className="text-xs text-slate-500">{m.member_code} · {m.phone}{m.plan_name ? ` · ${m.plan_name} until ${fmt(m.end_date)}` : ''}</div>
              </div>
              <div className="whitespace-nowrap font-semibold text-red-600 dark:text-red-400">{formatNPR(m.balance_due)}</div>
              <ContactButtons phone={m.phone} />
              <button className="btn-primary px-3 py-1.5" onClick={() => setPaying(m)}><Wallet size={14} /> Collect</button>
            </div>
          ))}
        </div>
      )}

      {paying && <PaymentModal open member={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); load() }} />}
    </div>
  )
}
