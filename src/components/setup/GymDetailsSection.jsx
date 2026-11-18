import { useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { supabase, friendlyError } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Alert, Field, SectionFooter } from '../ui'

const MAX_LOGO_BYTES = 2 * 1024 * 1024

export default function GymDetailsSection({ submitLabel = 'Save changes', onDone, onBack }) {
  const { gym, refreshGym } = useAuth()
  const [form, setForm] = useState({
    name: gym.name === 'My Gym' ? '' : gym.name || '',
    address: gym.address || '',
    phone: gym.phone || '',
    email: gym.email || '',
    pan_vat: gym.pan_vat || '',
  })
  const [logoFile, setLogoFile] = useState(null)
  const [logoPreview, setLogoPreview] = useState(gym.logo_url)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  function pickLogo(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) return setMsg({ type: 'error', text: 'Please choose an image file.' })
    if (file.size > MAX_LOGO_BYTES) return setMsg({ type: 'error', text: 'Logo must be smaller than 2 MB.' })
    setMsg(null)
    setLogoFile(file)
    setLogoPreview(URL.createObjectURL(file))
  }

  async function save(e) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    try {
      let logo_url = logoPreview ? gym.logo_url : null
      if (logoFile) {
        const ext = (logoFile.name.split('.').pop() || 'png').toLowerCase()
        const path = `${gym.id}/logo-${Date.now()}.${ext}`
        const { error: upErr } = await supabase.storage.from('gym-assets').upload(path, logoFile, { upsert: true, contentType: logoFile.type })
        if (upErr) throw upErr
        logo_url = supabase.storage.from('gym-assets').getPublicUrl(path).data.publicUrl
      }
      const payload = {
        name: form.name.trim(),
        address: form.address.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        pan_vat: form.pan_vat.trim() || null,
        logo_url,
      }
      const { error } = await supabase.from('gyms').update(payload).eq('id', gym.id)
      if (error) throw error
      await refreshGym()
      setLogoFile(null)
      if (onDone) onDone()
      else setMsg({ type: 'ok', text: 'Gym details saved.' })
    } catch (err) {
      setMsg({ type: 'error', text: friendlyError(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="flex items-center gap-4">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
          {logoPreview ? <img src={logoPreview} alt="Gym logo" className="h-full w-full object-cover" /> : <ImagePlus className="text-slate-400" />}
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="btn-secondary cursor-pointer">
            {logoPreview ? 'Change logo' : 'Upload logo'}
            <input type="file" accept="image/*" className="hidden" onChange={pickLogo} />
          </label>
          {logoPreview && (
            <button type="button" className="btn-secondary" onClick={() => { setLogoFile(null); setLogoPreview(null) }}>
              <Trash2 size={16} /> Remove
            </button>
          )}
          <p className="w-full text-xs text-slate-500">PNG or JPG, under 2 MB. Shown on the sidebar and receipts.</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Gym name *" className="sm:col-span-2">
          <input className="input" required value={form.name} onChange={set('name')} placeholder="Himalayan Fitness Center" />
        </Field>
        <Field label="Address" className="sm:col-span-2">
          <input className="input" value={form.address} onChange={set('address')} placeholder="New Baneshwor, Kathmandu" />
        </Field>
        <Field label="Phone">
          <input className="input" type="tel" value={form.phone} onChange={set('phone')} placeholder="01-4XXXXXX / 98XXXXXXXX" />
        </Field>
        <Field label="Email">
          <input className="input" type="email" value={form.email} onChange={set('email')} placeholder="info@yourgym.com.np" />
        </Field>
        <Field label="PAN / VAT number" hint="Optional. Printed on receipts.">
          <input className="input" value={form.pan_vat} onChange={set('pan_vat')} inputMode="numeric" />
        </Field>
      </div>

      {msg && <Alert type={msg.type}>{msg.text}</Alert>}
      <SectionFooter onBack={onBack} busy={busy} submitLabel={submitLabel} />
    </form>
  )
}
