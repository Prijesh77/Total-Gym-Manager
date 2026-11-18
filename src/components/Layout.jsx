import { Suspense, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import {
  LayoutDashboard, Users, UserPlus, CalendarCheck, ClipboardList, Wallet, BarChart3,
  Settings, LogOut, Menu, X, Moon, Sun, Dumbbell, Bell,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import Spinner from './Spinner'

export const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/members', label: 'Members', icon: Users, end: true },
  { to: '/members/new', label: 'Add Member', icon: UserPlus },
  { to: '/attendance', label: 'Attendance', icon: CalendarCheck },
  { to: '/reminders', label: 'Reminders', icon: Bell },
  { to: '/plans', label: 'Plans', icon: ClipboardList },
  { to: '/payments', label: 'Payments', icon: Wallet },
  { to: '/reports', label: 'Reports', icon: BarChart3, adminOnly: true },
  { to: '/settings', label: 'Settings', icon: Settings, adminOnly: true },
]

const linkCls = ({ isActive }) =>
  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
    isActive
      ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
  }`

const plainBtn = 'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'

export default function Layout() {
  const { gym, profile, isAdmin, signOut } = useAuth()
  const { dark, toggle } = useTheme()
  const [open, setOpen] = useState(false)
  const items = NAV.filter((n) => !n.adminOnly || isAdmin)

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 py-5">
        {gym?.logo_url
          ? <img src={gym.logo_url} alt="" className="h-9 w-9 rounded-lg object-cover" />
          : <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white"><Dumbbell size={20} /></div>}
        <div className="min-w-0">
          <div className="truncate font-semibold">{gym?.name || 'Gym Manager'}</div>
          <div className="text-xs capitalize text-slate-500">{profile?.role}</div>
        </div>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3">
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)} className={linkCls}>
            <Icon size={18} /> {label}
          </NavLink>
        ))}
      </nav>
      <div className="space-y-1 border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="truncate px-3 pb-1 text-xs text-slate-500">{profile?.full_name || profile?.email}</div>
        <button onClick={toggle} className={plainBtn}>
          {dark ? <Sun size={18} /> : <Moon size={18} />} {dark ? 'Light mode' : 'Dark mode'}
        </button>
        <button onClick={signOut} className={plainBtn}>
          <LogOut size={18} /> Sign out
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 hidden w-64 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-900">
        {sidebar}
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-white shadow-xl dark:bg-slate-900">
            <button className="absolute right-3 top-5 p-1 text-slate-500" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden dark:border-slate-800 dark:bg-slate-900/90">
          <button onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={22} /></button>
          <span className="font-semibold">{gym?.name || 'Gym Manager'}</span>
        </header>
        <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
          <Suspense fallback={<div className="flex justify-center py-20"><Spinner /></div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
