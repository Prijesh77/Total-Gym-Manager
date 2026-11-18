import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Building2, Check, ClipboardList, Clock, Dumbbell, PartyPopper, Users } from 'lucide-react'
import { supabase, friendlyError } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { formatNPR } from '../lib/format'
import { skipSetupForSession } from '../lib/setupSkip'
import { Alert, SectionFooter } from '../components/ui'
import GymDetailsSection from '../components/setup/GymDetailsSection'
import PlansSection from '../components/setup/PlansSection'
import TimingsSection from '../components/setup/TimingsSection'
import StaffSection from '../components/setup/StaffSection'

const STEPS = [
  { title: 'Gym details', icon: Building2, intro: 'Tell us about your gym. This appears on receipts and messages to members.' },
  { title: 'Membership plans', icon: ClipboardList, intro: 'Set the plans you sell. You can change these any time from the Plans page.' },
  { title: 'Timings & shifts', icon: Clock, intro: 'When is the gym open?' },
  { title: 'Staff & trainers', icon: Users, intro: 'Optional. Add receptionist logins and trainers now, or skip and do it later from Settings.' },
  { title: 'Finish', icon: PartyPopper, intro: "You're all set." },
]

export default function Setup() {
  const { gym } = useAuth()
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const next = () => { setStep((s) => Math.min(s + 1, STEPS.length - 1)); window.scrollTo(0, 0) }
  const back = () => { setStep((s) => Math.max(s - 1, 0)); window.scrollTo(0, 0) }

  const skip = () => {
    skipSetupForSession()
    navigate('/', { replace: true })
  }

  const current = STEPS[step]

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white"><Dumbbell size={20} /></div>
            <div>
              <h1 className="text-lg font-bold leading-tight">Set up your gym</h1>
              <p className="text-xs text-slate-500">Step {step + 1} of {STEPS.length}</p>
            </div>
          </div>
          {step < STEPS.length - 1 && (
            <button className="text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200" onClick={skip}>Finish later</button>
          )}
        </div>

        {/* Stepper */}
        <ol className="mb-6 flex items-center">
          {STEPS.map((s, i) => {
            const done = i < step
            const active = i === step
            return (
              <li key={s.title} className={`flex items-center ${i < STEPS.length - 1 ? 'flex-1' : ''}`}>
                <button type="button" disabled={i > step} onClick={() => setStep(i)} title={s.title}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-sm font-semibold transition ${
                    done ? 'border-brand-600 bg-brand-600 text-white'
                      : active ? 'border-brand-600 bg-white text-brand-700 dark:bg-slate-900 dark:text-brand-300'
                        : 'border-slate-300 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-900'}`}>
                  {done ? <Check size={16} /> : i + 1}
                </button>
                <span className={`ml-2 hidden text-sm md:inline ${active ? 'font-semibold' : 'text-slate-500'}`}>{s.title}</span>
                {i < STEPS.length - 1 && <div className={`mx-2 h-0.5 flex-1 ${done ? 'bg-brand-600' : 'bg-slate-200 dark:bg-slate-800'}`} />}
              </li>
            )
          })}
        </ol>

        <div className="card p-5 sm:p-8">
          <div className="mb-6 flex items-start gap-3">
            <current.icon className="mt-0.5 shrink-0 text-brand-600" size={22} />
            <div>
              <h2 className="text-xl font-semibold">{current.title}</h2>
              <p className="text-sm text-slate-500">{current.intro}</p>
            </div>
          </div>

          {step === 0 && <GymDetailsSection submitLabel="Save & continue" onDone={next} />}
          {step === 1 && <PlansSection submitLabel="Save & continue" onDone={next} onBack={back} />}
          {step === 2 && <TimingsSection submitLabel="Save & continue" onDone={next} onBack={back} />}
          {step === 3 && <StaffSection submitLabel="Continue" onDone={next} onBack={back} />}
          {step === 4 && <FinishStep gym={gym} onBack={back} />}
        </div>
      </div>
    </div>
  )
}

function FinishStep({ gym, onBack }) {
  const { refreshGym } = useAuth()
  const navigate = useNavigate()
  const [summary, setSummary] = useState(null)
  const [withSample, setWithSample] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([
      supabase.from('plans').select('name, price').eq('is_active', true).order('sort_order'),
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
      supabase.from('trainers').select('id', { count: 'exact', head: true }).eq('is_active', true),
      supabase.from('members').select('id', { count: 'exact', head: true }),
    ]).then(([plans, staff, trainers, members]) =>
      setSummary({ plans: plans.data || [], staff: staff.count || 0, trainers: trainers.count || 0, members: members.count || 0 }))
  }, [])

  async function finish() {
    setBusy(true); setError('')
    try {
      if (withSample) {
        const { error } = await supabase.rpc('seed_sample_data')
        if (error) throw error
      }
      const { error } = await supabase.from('gyms').update({ setup_completed: true }).eq('id', gym.id)
      if (error) throw error
      await refreshGym()
      navigate('/', { replace: true })
    } catch (err) {
      setError(friendlyError(err))
      setBusy(false)
    }
  }

  const row = (label, value) => (
    <div className="flex justify-between gap-4 py-2 text-sm">
      <span className="text-slate-500">{label}</span><span className="text-right font-medium">{value}</span>
    </div>
  )

  return (
    <div className="space-y-6">
      {summary && (
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 px-4 dark:divide-slate-800 dark:border-slate-800">
          {row('Gym', gym.name)}
          {row('Address', gym.address || '—')}
          {row('Plans', summary.plans.map((p) => `${p.name} (${formatNPR(p.price)})`).join(', ') || '—')}
          {row('Shifts', (gym.shifts || []).map((s) => `${s.name} ${s.start}–${s.end}`).join(', '))}
          {gym.closed_days?.length > 0 && row('Closed on', gym.closed_days.join(', '))}
          {row('Staff logins', summary.staff)}
          {row('Trainers', summary.trainers)}
        </div>
      )}

      {summary && summary.members === 0 && (
        <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-slate-50 p-4 dark:bg-slate-800/50">
          <input type="checkbox" className="mt-1" checked={withSample} onChange={(e) => setWithSample(e.target.checked)} />
          <span>
            <span className="font-medium">Add 14 sample members so I can try the app</span>
            <span className="block text-sm text-slate-500">Includes active, expiring, expired and frozen members, part-payments and check-ins. Uses your plans.</span>
          </span>
        </label>
      )}

      <Alert>{error}</Alert>
      <SectionFooter onBack={onBack} type="button" onClick={finish} busy={busy} submitLabel="Go to dashboard" />
    </div>
  )
}
