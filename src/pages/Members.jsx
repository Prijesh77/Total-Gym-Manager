import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Filter, Search, UserPlus, X } from 'lucide-react'
import { supabase, friendlyError } from '../lib/supabase'
import { formatNPR } from '../lib/format'
import { useDates } from '../lib/useDates'
import { GENDERS } from '../lib/constants'
import { MEMBER_STATUSES, STATUS } from '../lib/status'
import { usePhotoUrls } from '../lib/photos'
import { daysText } from '../lib/membership'
import StatusBadge from '../components/StatusBadge'
import Avatar from '../components/Avatar'
import ContactButtons from '../components/ContactButtons'
import Spinner from '../components/Spinner'
import { Alert } from '../components/ui'

const PAGE = 25
const SORTS = {
  name: { label: 'Name A–Z', col: 'full_name', asc: true },
  newest: { label: 'Newest first', col: 'member_code', asc: false },
  ending: { label: 'Ending soonest', col: 'end_date', asc: true },
  due: { label: 'Highest due', col: 'balance_due', asc: false },
}

// Build the search/filter part of a member_overview query (shared by list and counts).
function applyFilters(q, { search, plan, gender, trainer, due }) {
  const s = search.trim().replace(/[,()%*\\]/g, ' ').trim()
  if (s) {
    const digits = s.replace(/\D/g, '')
    const parts = [`full_name.ilike.%${s}%`, `member_code.ilike.%${s}%`]
    if (digits.length >= 3) parts.push(`phone.ilike.%${digits}%`)
    q = q.or(parts.join(','))
  }
  if (plan) q = q.eq('plan_id', plan)
  if (gender) q = q.eq('gender', gender)
  if (trainer === 'none') q = q.is('trainer_id', null)
  else if (trainer) q = q.eq('trainer_id', trainer)
  if (due) q = q.gt('balance_due', 0)
  return q
}

export default function Members() {
  const navigate = useNavigate()
  const { fmt } = useDates()
  const [params, setParams] = useSearchParams()
  const f = {
    search: params.get('q') || '',
    status: params.get('status') || '',
    plan: params.get('plan') || '',
    gender: params.get('gender') || '',
    trainer: params.get('trainer') || '',
    due: params.get('due') === '1',
    sort: SORTS[params.get('sort')] ? params.get('sort') : 'name',
    page: Math.max(0, Number(params.get('page') || 0)),
  }
  const [searchText, setSearchText] = useState(f.search)
  const [rows, setRows] = useState(null)
  const [total, setTotal] = useState(0)
  const [counts, setCounts] = useState({})
  const [plans, setPlans] = useState([])
  const [trainers, setTrainers] = useState([])
  const [showFilters, setShowFilters] = useState(Boolean(f.plan || f.gender || f.trainer || f.due))
  const [error, setError] = useState('')

  // Always build from the latest URL, so a delayed search update never undoes a filter clicked meanwhile.
  const paramsRef = useRef(params)
  paramsRef.current = params
  const update = (patch) => {
    const next = new URLSearchParams(paramsRef.current)
    for (const [k, v] of Object.entries(patch)) {
      if (v === '' || v === false || v == null || (k === 'page' && v === 0)) next.delete(k)
      else next.set(k, v === true ? '1' : String(v))
    }
    if (!('page' in patch)) next.delete('page')
    paramsRef.current = next
    setParams(next, { replace: true })
  }

  // debounce typing into the URL
  useEffect(() => {
    const t = setTimeout(() => { if (searchText !== f.search) update({ q: searchText }) }, 300)
    return () => clearTimeout(t)
  }, [searchText]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    Promise.all([
      supabase.from('plans').select('id, name').order('sort_order'),
      supabase.from('trainers').select('id, full_name').order('full_name'),
    ]).then(([p, t]) => { setPlans(p.data || []); setTrainers(t.data || []) })
  }, [])

  const filterKey = JSON.stringify(f)
  useEffect(() => {
    let cancelled = false
    async function load() {
      const sort = SORTS[f.sort]
      let q = supabase.from('member_overview')
        .select('id, member_code, full_name, phone, gender, photo_url, plan_name, end_date, days_left, status, balance_due, trainer_name', { count: 'exact' })
      q = applyFilters(q, f)
      if (f.status) q = q.eq('status', f.status)
      q = q.order(sort.col, { ascending: sort.asc, nullsFirst: false }).order('full_name')
        .range(f.page * PAGE, f.page * PAGE + PAGE - 1)

      const countQs = MEMBER_STATUSES.map((s) =>
        applyFilters(supabase.from('member_overview').select('id', { count: 'exact', head: true }), f).eq('status', s))

      const [res, ...cs] = await Promise.all([q, ...countQs])
      if (cancelled) return
      if (res.error) { setError(friendlyError(res.error)); setRows([]); return }
      setError('')
      setRows(res.data)
      setTotal(res.count || 0)
      setCounts(Object.fromEntries(MEMBER_STATUSES.map((s, i) => [s, cs[i].count || 0])))
    }
    load()
    return () => { cancelled = true }
  }, [filterKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const photos = usePhotoUrls(useMemo(() => (rows || []).map((r) => r.photo_url), [rows]))
  const allCount = Object.values(counts).reduce((a, b) => a + b, 0)
  const pages = Math.ceil(total / PAGE)
  const activeFilters = [f.plan, f.gender, f.trainer, f.due].filter(Boolean).length

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Members</h1>
          <p className="text-sm text-slate-500">{allCount} member{allCount === 1 ? '' : 's'}{f.search || activeFilters ? ' matching' : ''}</p>
        </div>
        <Link to="/members/new" className="btn-primary"><UserPlus size={16} /> Add member</Link>
      </div>

      {/* Search + filter toggle */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-10 pr-9" value={searchText} onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search name, phone or Member ID" aria-label="Search members" />
          {searchText && (
            <button className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700" onClick={() => setSearchText('')} aria-label="Clear search">
              <X size={16} />
            </button>
          )}
        </div>
        <button className={`btn-secondary ${activeFilters ? 'border-brand-500 text-brand-700 dark:text-brand-300' : ''}`} onClick={() => setShowFilters(!showFilters)}>
          <Filter size={16} /> <span className="hidden sm:inline">Filters</span>{activeFilters ? ` (${activeFilters})` : ''}
        </button>
      </div>

      {showFilters && (
        <div className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <select className="input" value={f.plan} onChange={(e) => update({ plan: e.target.value })} aria-label="Plan">
            <option value="">All plans</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="input" value={f.gender} onChange={(e) => update({ gender: e.target.value })} aria-label="Gender">
            <option value="">All genders</option>
            {GENDERS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
          </select>
          <select className="input" value={f.trainer} onChange={(e) => update({ trainer: e.target.value })} aria-label="Trainer">
            <option value="">All trainers</option>
            <option value="none">No trainer</option>
            {trainers.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
          </select>
          <select className="input" value={f.sort} onChange={(e) => update({ sort: e.target.value === 'name' ? '' : e.target.value })} aria-label="Sort">
            {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.due} onChange={(e) => update({ due: e.target.checked })} /> Only with dues
          </label>
          {activeFilters > 0 && (
            <button className="text-left text-sm text-brand-600 hover:underline sm:col-span-2 lg:col-span-5"
              onClick={() => update({ plan: '', gender: '', trainer: '', due: false })}>Clear filters</button>
          )}
        </div>
      )}

      {/* Status chips */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {[['', 'All', allCount], ...MEMBER_STATUSES.map((s) => [s, STATUS[s].label, counts[s] || 0])].map(([s, label, n]) => (
          <button key={s || 'all'} onClick={() => update({ status: s })}
            className={`flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition ${f.status === s
              ? 'border-brand-600 bg-brand-600 text-white'
              : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`}>
            {s && <span className={`h-2 w-2 rounded-full ${STATUS[s].bar}`} />}
            {label} <span className="opacity-70">{n}</span>
          </button>
        ))}
      </div>

      <Alert>{error}</Alert>

      {!rows ? <div className="flex justify-center py-16"><Spinner /></div> : rows.length === 0 ? (
        <div className="card p-10 text-center text-slate-500">
          {f.search || f.status || activeFilters ? 'No members match these filters.' : 'No members yet.'}
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="card hidden overflow-hidden md:block">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
                <tr>
                  <th className="px-4 py-3">Member</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Ends</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Due</th>
                  <th className="px-4 py-3"><span className="sr-only">Contact</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((m) => (
                  <tr key={m.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50" onClick={() => navigate(`/members/${m.id}`)}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={m.full_name} url={photos[m.photo_url]} size={36} />
                        <div className="min-w-0">
                          <Link to={`/members/${m.id}`} className="block truncate font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{m.full_name}</Link>
                          <div className="font-mono text-xs text-slate-500">{m.member_code}{m.trainer_name ? ` · ${m.trainer_name}` : ''}</div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">{m.phone}</td>
                    <td className="px-4 py-3">{m.plan_name || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {fmt(m.end_date)}
                      {m.days_left != null && m.status !== 'frozen' && <div className="text-xs text-slate-500">{daysText(m.days_left)}</div>}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={m.status} /></td>
                    <td className={`whitespace-nowrap px-4 py-3 text-right ${m.balance_due > 0 ? 'font-semibold text-red-600 dark:text-red-400' : 'text-slate-400'}`}>
                      {m.balance_due > 0 ? formatNPR(m.balance_due) : '—'}
                    </td>
                    <td className="px-4 py-3"><ContactButtons phone={m.phone} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="space-y-2 md:hidden">
            {rows.map((m) => (
              <Link key={m.id} to={`/members/${m.id}`} className="card flex items-center gap-3 p-3">
                <Avatar name={m.full_name} url={photos[m.photo_url]} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{m.full_name}</span>
                    <StatusBadge status={m.status} />
                  </div>
                  <div className="truncate text-xs text-slate-500">{m.member_code} · {m.phone}</div>
                  <div className="mt-0.5 flex justify-between gap-2 text-xs">
                    <span className="truncate text-slate-500">{m.plan_name ? `${m.plan_name} · ${m.status === 'frozen' ? 'frozen' : daysText(m.days_left)}` : 'No plan'}</span>
                    {m.balance_due > 0 && <span className="shrink-0 font-semibold text-red-600 dark:text-red-400">Due {formatNPR(m.balance_due)}</span>}
                  </div>
                </div>
              </Link>
            ))}
          </div>

          {pages > 1 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-500">{f.page * PAGE + 1}–{Math.min(total, (f.page + 1) * PAGE)} of {total}</span>
              <div className="flex gap-2">
                <button className="btn-secondary px-3" disabled={f.page === 0} onClick={() => update({ page: f.page - 1 })} aria-label="Previous page"><ChevronLeft size={16} /></button>
                <button className="btn-secondary px-3" disabled={f.page + 1 >= pages} onClick={() => update({ page: f.page + 1 })} aria-label="Next page"><ChevronRight size={16} /></button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
