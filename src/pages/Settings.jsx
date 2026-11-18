import { useState } from 'react'
import { Bell, Building2, Clock, SlidersHorizontal, Users } from 'lucide-react'
import GymDetailsSection from '../components/setup/GymDetailsSection'
import TimingsSection from '../components/setup/TimingsSection'
import StaffSection from '../components/setup/StaffSection'
import PreferencesSection from '../components/setup/PreferencesSection'
import RemindersSection from '../components/setup/RemindersSection'

const TABS = [
  { id: 'gym', label: 'Gym details', icon: Building2, el: <GymDetailsSection /> },
  { id: 'timings', label: 'Timings', icon: Clock, el: <TimingsSection /> },
  { id: 'staff', label: 'Staff & trainers', icon: Users, el: <StaffSection /> },
  { id: 'reminders', label: 'Reminders', icon: Bell, el: <RemindersSection /> },
  { id: 'prefs', label: 'Preferences', icon: SlidersHorizontal, el: <PreferencesSection /> },
]

export default function Settings() {
  const [tab, setTab] = useState('gym')
  const current = TABS.find((t) => t.id === tab)

  return (
    <div>
      <h1 className="mb-6 text-2xl font-bold">Settings</h1>
      <div className="mb-4 flex gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => setTab(id)}
            className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition ${tab === id
              ? 'bg-white shadow-sm dark:bg-slate-800' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>
      {/* key forces a fresh form (and fresh data) when switching tabs */}
      <div className="card p-5 sm:p-8" key={tab}>{current.el}</div>
    </div>
  )
}
