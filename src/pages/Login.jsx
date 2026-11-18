import { useState } from 'react'
import { Dumbbell, Moon, Sun } from 'lucide-react'
import { supabase, friendlyError } from '../lib/supabase'
import { useTheme } from '../context/ThemeContext'

export default function Login() {
  const { dark, toggle } = useTheme()
  const [mode, setMode] = useState('signin') // signin | signup
  const [form, setForm] = useState({ email: '', password: '', full_name: '', gym_name: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError(''); setInfo('')
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email: form.email.trim(), password: form.password })
        if (error) throw error
      } else {
        if (form.password.length < 8) throw new Error('Password must be at least 8 characters.')
        const { data, error } = await supabase.auth.signUp({
          email: form.email.trim(),
          password: form.password,
          options: { data: { full_name: form.full_name.trim(), gym_name: form.gym_name.trim() } },
        })
        if (error) throw error
        if (!data.session) {
          setInfo('Account created. Check your email to confirm it, then sign in.')
          setMode('signin')
        }
      }
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-50 to-slate-100 p-4 dark:from-slate-950 dark:to-slate-900">
      <button onClick={toggle} className="absolute right-4 top-4 rounded-lg p-2 text-slate-500 hover:bg-white/60 dark:hover:bg-slate-800" aria-label="Toggle theme">
        {dark ? <Sun size={20} /> : <Moon size={20} />}
      </button>
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-lg"><Dumbbell size={28} /></div>
          <h1 className="text-2xl font-bold">Gym Manager</h1>
          <p className="text-sm text-slate-500">Membership management for your gym</p>
        </div>

        <div className="card p-6 sm:p-8">
          <div className="mb-6 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm font-medium dark:bg-slate-800">
            {[['signin', 'Sign in'], ['signup', 'First-time setup']].map(([m, label]) => (
              <button key={m} type="button" onClick={() => { setMode(m); setError('') }}
                className={`rounded-md py-2 transition ${mode === m ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}>
                {label}
              </button>
            ))}
          </div>

          {mode === 'signup' && (
            <p className="mb-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-800 dark:bg-brand-900/30 dark:text-brand-200">
              Create the <b>admin</b> account for your gym. This works only once; after that, the admin adds staff from Settings.
            </p>
          )}

          <form onSubmit={submit} className="space-y-4">
            {mode === 'signup' && (
              <>
                <div>
                  <label className="label" htmlFor="full_name">Your name</label>
                  <input id="full_name" className="input" required value={form.full_name} onChange={set('full_name')} placeholder="Ram Bahadur Thapa" />
                </div>
                <div>
                  <label className="label" htmlFor="gym_name">Gym name</label>
                  <input id="gym_name" className="input" required value={form.gym_name} onChange={set('gym_name')} placeholder="Himalayan Fitness Center" />
                </div>
              </>
            )}
            <div>
              <label className="label" htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="email" className="input" required value={form.email} onChange={set('email')} />
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <input id="password" type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                className="input" required minLength={mode === 'signup' ? 8 : undefined} value={form.password} onChange={set('password')} />
            </div>

            {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">{error}</p>}
            {info && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-700 dark:bg-green-900/30 dark:text-green-300">{info}</p>}

            <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">
              {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create admin account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
