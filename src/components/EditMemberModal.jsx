import { useEffect, useState } from 'react'
import { supabase, friendlyError } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { npToday } from '../lib/format'
import { FITNESS_GOALS, GENDERS, RELATIONS, normalizePhone } from '../lib/constants'
import { forgetPhoto } from '../lib/photos'
import Modal from './Modal'
import PhotoPicker from './PhotoPicker'
import { Alert, Field } from './ui'

const FIELDS = ['full_name', 'gender', 'date_of_birth', 'phone', 'email', 'address', 'emergency_name', 'emergency_relation',
  'emergency_phone', 'height_cm', 'weight_kg', 'fitness_goal', 'medical_notes', 'trainer_id', 'shift']

export default function EditMemberModal({ open, member, photoUrl, onClose, onSaved }) {
  const { gym } = useAuth()
  const [form, setForm] = useState({})
  const [photo, setPhoto] = useState(null)
  const [removePhoto, setRemovePhoto] = useState(false)
  const [trainers, setTrainers] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !member) return
    setForm(Object.fromEntries(FIELDS.map((k) => [k, member[k] ?? ''])))
    setPhoto(null); setRemovePhoto(false); setError('')
    supabase.from('trainers').select('id, full_name, is_active').order('full_name').then(({ data }) => setTrainers(data || []))
  }, [open, member])

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function save(e) {
    e.preventDefault()
    if (!form.full_name.trim()) return setError('Full name is required.')
    const phone = normalizePhone(form.phone)
    if (phone.length < 7) return setError('Enter a valid phone number.')
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email.trim())) return setError('Email address looks wrong.')
    setBusy(true); setError('')
    const nn = (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v ?? null)
    const patch = Object.fromEntries(FIELDS.map((k) => [k, nn(form[k])]))
    patch.phone = phone
    patch.emergency_phone = patch.emergency_phone ? normalizePhone(patch.emergency_phone) : null

    try {
      const path = `${gym.id}/${member.id}.jpg`
      if (photo) {
        const up = await supabase.storage.from('member-photos').upload(path, photo, { upsert: true, contentType: 'image/jpeg' })
        if (up.error) throw up.error
        patch.photo_url = path
        forgetPhoto(path)
      } else if (removePhoto && member.photo_url) {
        patch.photo_url = null
      }
      const { error } = await supabase.from('members').update(patch).eq('id', member.id)
      if (error) throw error
      // Removing the file itself is admin-only in storage; the link is cleared either way.
      if (removePhoto && !photo && member.photo_url) {
        await supabase.storage.from('member-photos').remove([member.photo_url])
        forgetPhoto(member.photo_url)
      }
      onSaved()
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={`Edit ${member?.full_name || 'member'}`} size="lg">
      <form onSubmit={save} className="space-y-6">
        <PhotoPicker value={photo} onChange={(b) => { setPhoto(b); if (b) setRemovePhoto(false) }}
          currentUrl={removePhoto ? null : photoUrl} onClear={() => setRemovePhoto(true)} />

        <Section title="Personal">
          <Field label="Full name *" className="sm:col-span-2"><input className="input" value={form.full_name || ''} onChange={set('full_name')} /></Field>
          <Field label="Phone *"><input className="input" type="tel" value={form.phone || ''} onChange={set('phone')} /></Field>
          <Field label="Email"><input className="input" type="email" value={form.email || ''} onChange={set('email')} /></Field>
          <Field label="Gender">
            <select className="input" value={form.gender || ''} onChange={set('gender')}>
              <option value="">Not set</option>
              {GENDERS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
            </select>
          </Field>
          <Field label="Date of birth"><input className="input" type="date" max={npToday()} value={form.date_of_birth || ''} onChange={set('date_of_birth')} /></Field>
          <Field label="Address" className="sm:col-span-2"><input className="input" value={form.address || ''} onChange={set('address')} /></Field>
        </Section>

        <Section title="Emergency contact">
          <Field label="Name" className="sm:col-span-2"><input className="input" value={form.emergency_name || ''} onChange={set('emergency_name')} /></Field>
          <Field label="Relation">
            <select className="input" value={form.emergency_relation || ''} onChange={set('emergency_relation')}>
              <option value="">Select…</option>
              {[...new Set([...RELATIONS, form.emergency_relation].filter(Boolean))].map((r) => <option key={r}>{r}</option>)}
            </select>
          </Field>
          <Field label="Phone"><input className="input" type="tel" value={form.emergency_phone || ''} onChange={set('emergency_phone')} /></Field>
        </Section>

        <Section title="Health & training">
          <Field label="Height (cm)"><input className="input" type="number" step="0.1" value={form.height_cm ?? ''} onChange={set('height_cm')} /></Field>
          <Field label="Weight (kg)"><input className="input" type="number" step="0.1" value={form.weight_kg ?? ''} onChange={set('weight_kg')} /></Field>
          <Field label="Fitness goal">
            <select className="input" value={form.fitness_goal || ''} onChange={set('fitness_goal')}>
              <option value="">Not set</option>
              {FITNESS_GOALS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
            </select>
          </Field>
          <Field label="Trainer">
            <select className="input" value={form.trainer_id || ''} onChange={set('trainer_id')}>
              <option value="">No trainer</option>
              {trainers.filter((t) => t.is_active || t.id === form.trainer_id).map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
            </select>
          </Field>
          <Field label="Shift">
            <select className="input" value={form.shift || ''} onChange={set('shift')}>
              <option value="">Any time</option>
              {(gym.shifts || []).map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Medical notes / injuries" className="sm:col-span-2">
            <textarea className="input" rows={2} value={form.medical_notes || ''} onChange={set('medical_notes')} />
          </Field>
        </Section>

        <Alert>{error}</Alert>
        <div className="flex justify-end gap-3">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>
  )
}

const Section = ({ title, children }) => (
  <div>
    <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
    <div className="grid gap-3 sm:grid-cols-2">{children}</div>
  </div>
)
