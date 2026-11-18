import { useCallback, useEffect, useState } from 'react'
import { Dumbbell, UserPlus } from 'lucide-react'
import { supabase, createSignupClient, friendlyError } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Alert, Field, SectionFooter } from '../ui'
import ConfirmDialog from '../ConfirmDialog'

const emptyStaff = { full_name: '', email: '', phone: '', role: 'receptionist', password: '' }
const emptyTrainer = { full_name: '', phone: '', specialization: '' }

export default function StaffSection({ submitLabel, onDone, onBack }) {
  const { gym, user } = useAuth()
  const [staff, setStaff] = useState([])
  const [trainers, setTrainers] = useState([])
  const [form, setForm] = useState(emptyStaff)
  const [tForm, setTForm] = useState(emptyTrainer)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const [tMsg, setTMsg] = useState(null)
  const [disabling, setDisabling] = useState(null)

  const load = useCallback(async () => {
    const [{ data: s }, { data: t }] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at'),
      supabase.from('trainers').select('*').order('full_name'),
    ])
    setStaff(s || [])
    setTrainers(t || [])
  }, [])

  useEffect(() => { load() }, [load])

  async function addStaff(e) {
    e.preventDefault()
    if (form.password.length < 8) return setMsg({ type: 'error', text: 'Password must be at least 8 characters.' })
    setBusy(true); setMsg(null)
    const email = form.email.trim().toLowerCase()
    let inviteId = null
    try {
      // 1. Register the invite so the database attaches the new login to this gym with this role.
      const { data: inv, error: invErr } = await supabase.from('staff_invites')
        .insert({ gym_id: gym.id, email, full_name: form.full_name.trim(), phone: form.phone.trim() || null, role: form.role, created_by: user.id })
        .select('id').single()
      if (invErr) throw invErr
      inviteId = inv.id

      // 2. Create the login (separate client, so the admin stays signed in).
      const { data, error } = await createSignupClient().auth.signUp({
        email, password: form.password, options: { data: { full_name: form.full_name.trim() } },
      })
      if (error) throw error
      if (data.user && data.user.identities?.length === 0) throw new Error('User already registered')

      inviteId = null
      setForm(emptyStaff)
      setMsg({
        type: 'ok',
        text: data.session
          ? `${email} can now sign in with the password you set. Share it with them privately.`
          : `Account created. ${email} must click the confirmation link in their email before signing in.`,
      })
      load()
    } catch (err) {
      if (inviteId) await supabase.from('staff_invites').delete().eq('id', inviteId)
      setMsg({ type: 'error', text: friendlyError(err) })
    } finally {
      setBusy(false)
    }
  }

  async function updateStaff(id, patch) {
    const { error } = await supabase.from('profiles').update(patch).eq('id', id)
    if (error) return setMsg({ type: 'error', text: friendlyError(error) })
    load()
  }

  async function addTrainer(e) {
    e.preventDefault()
    setTMsg(null)
    const { error } = await supabase.from('trainers').insert({
      full_name: tForm.full_name.trim(), phone: tForm.phone.trim() || null, specialization: tForm.specialization.trim() || null,
    })
    if (error) return setTMsg({ type: 'error', text: friendlyError(error) })
    setTForm(emptyTrainer)
    load()
  }

  async function toggleTrainer(t) {
    const { error } = await supabase.from('trainers').update({ is_active: !t.is_active }).eq('id', t.id)
    if (error) return setTMsg({ type: 'error', text: friendlyError(error) })
    load()
  }

  const setF = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const setT = (k) => (e) => setTForm({ ...tForm, [k]: e.target.value })

  return (
    <div className="space-y-8">
      {/* ---------- Staff logins ---------- */}
      <section>
        <h3 className="mb-1 font-semibold">Staff logins</h3>
        <p className="mb-3 text-sm text-slate-500">Receptionists can add members, record payments and mark attendance. They cannot delete records or see reports.</p>

        {staff.length > 0 && <div className="mb-4 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {staff.map((s) => {
            const me = s.id === user.id
            return (
              <div key={s.id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className={`truncate font-medium ${s.is_active ? '' : 'text-slate-400 line-through'}`}>
                    {s.full_name || s.email} {me && <span className="text-xs font-normal text-slate-500">(you)</span>}
                  </div>
                  <div className="truncate text-xs text-slate-500">{s.email}{s.phone ? ` · ${s.phone}` : ''}</div>
                </div>
                <select className="input w-auto py-1.5" value={s.role} disabled={me}
                  onChange={(e) => updateStaff(s.id, { role: e.target.value })} aria-label="Role">
                  <option value="admin">Admin</option>
                  <option value="receptionist">Receptionist</option>
                </select>
                {!me && (
                  <button type="button" className="btn-secondary py-1.5"
                    onClick={() => (s.is_active ? setDisabling(s) : updateStaff(s.id, { is_active: true }))}>
                    {s.is_active ? 'Disable' : 'Enable'}
                  </button>
                )}
              </div>
            )
          })}
        </div>}

        <form onSubmit={addStaff} className="space-y-4 rounded-lg bg-slate-50 p-4 dark:bg-slate-800/50">
          <div className="flex items-center gap-2 text-sm font-semibold"><UserPlus size={16} /> Add a staff member</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name *"><input className="input" required value={form.full_name} onChange={setF('full_name')} /></Field>
            <Field label="Email *"><input className="input" type="email" required value={form.email} onChange={setF('email')} /></Field>
            <Field label="Phone"><input className="input" type="tel" value={form.phone} onChange={setF('phone')} /></Field>
            <Field label="Role">
              <select className="input" value={form.role} onChange={setF('role')}>
                <option value="receptionist">Receptionist</option>
                <option value="admin">Admin</option>
              </select>
            </Field>
            <Field label="Temporary password *" hint="At least 8 characters. Share it with them privately." className="sm:col-span-2">
              <input className="input" type="text" autoComplete="new-password" required minLength={8} value={form.password} onChange={setF('password')} />
            </Field>
          </div>
          {msg && <Alert type={msg.type}>{msg.text}</Alert>}
          <button className="btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create login'}</button>
        </form>
      </section>

      {/* ---------- Trainers ---------- */}
      <section>
        <h3 className="mb-1 font-semibold">Trainers</h3>
        <p className="mb-3 text-sm text-slate-500">Trainers don't need a login. You can assign them to members.</p>

        {trainers.length > 0 && (
          <div className="mb-4 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {trainers.map((t) => (
              <div key={t.id} className="flex items-center gap-3 p-3">
                <Dumbbell size={16} className="shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <div className={`truncate font-medium ${t.is_active ? '' : 'text-slate-400 line-through'}`}>{t.full_name}</div>
                  <div className="truncate text-xs text-slate-500">{[t.specialization, t.phone].filter(Boolean).join(' · ') || '—'}</div>
                </div>
                <button type="button" className="btn-secondary py-1.5" onClick={() => toggleTrainer(t)}>
                  {t.is_active ? 'Deactivate' : 'Activate'}
                </button>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={addTrainer} className="grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end dark:bg-slate-800/50">
          <Field label="Trainer name *"><input className="input" required value={tForm.full_name} onChange={setT('full_name')} /></Field>
          <Field label="Phone"><input className="input" type="tel" value={tForm.phone} onChange={setT('phone')} /></Field>
          <Field label="Speciality"><input className="input" value={tForm.specialization} onChange={setT('specialization')} placeholder="Strength, Yoga…" /></Field>
          <button className="btn-secondary">Add trainer</button>
          {tMsg && <div className="sm:col-span-4"><Alert type={tMsg.type}>{tMsg.text}</Alert></div>}
        </form>
      </section>

      <ConfirmDialog open={!!disabling} danger title={`Disable ${disabling?.full_name || disabling?.email}?`}
        message="They will no longer be able to use the app. You can enable them again later."
        confirmLabel="Disable"
        onCancel={() => setDisabling(null)}
        onConfirm={async () => { await updateStaff(disabling.id, { is_active: false }); setDisabling(null) }} />

      {onDone && <SectionFooter onBack={onBack} type="button" onClick={onDone} submitLabel={submitLabel || 'Continue'} />}
    </div>
  )
}
