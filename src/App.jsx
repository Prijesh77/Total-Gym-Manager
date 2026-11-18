import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import { isConfigured } from './lib/supabase'
import Layout from './components/Layout'
import Spinner from './components/Spinner'
import Login from './pages/Login'
import ConfigMissing from './pages/ConfigMissing'
import AccountProblem from './pages/AccountProblem'
import { setupSkipped } from './lib/setupSkip'

// Pages load on demand so the first screen opens quickly on phones.
const Setup = lazy(() => import('./pages/Setup'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Settings = lazy(() => import('./pages/Settings'))
const Plans = lazy(() => import('./pages/Plans'))
const AddMember = lazy(() => import('./pages/AddMember'))
const Members = lazy(() => import('./pages/Members'))
const MemberProfile = lazy(() => import('./pages/MemberProfile'))
const Payments = lazy(() => import('./pages/Payments'))
const Attendance = lazy(() => import('./pages/Attendance'))
const Reminders = lazy(() => import('./pages/Reminders'))
const Reports = lazy(() => import('./pages/Reports'))

function RequireAuth({ children }) {
  const { user, profile, gym, isAdmin, loading, error } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner full />
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />
  if (error) return <AccountProblem message={error} />
  if (!profile || !gym) return <Spinner full />
  // First-time admin goes through the setup wizard.
  if (isAdmin && !gym.setup_completed && !setupSkipped() && location.pathname !== '/setup')
    return <Navigate to="/setup" replace />
  return children
}

function AdminOnly({ children }) {
  const { isAdmin } = useAuth()
  return isAdmin ? children : <Navigate to="/" replace />
}

export default function App() {
  const { user, loading } = useAuth()
  if (!isConfigured) return <ConfigMissing />

  return (
    <Suspense fallback={<Spinner full />}>
    <Routes>
      <Route path="/login" element={loading ? <Spinner full /> : user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/setup" element={<RequireAuth><AdminOnly><Setup /></AdminOnly></RequireAuth>} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="members" element={<Members />} />
        <Route path="members/new" element={<AddMember />} />
        <Route path="members/:id" element={<MemberProfile />} />
        <Route path="attendance" element={<Attendance />} />
        <Route path="reminders" element={<Reminders />} />
        <Route path="plans" element={<Plans />} />
        <Route path="payments" element={<Payments />} />
        <Route path="reports" element={<AdminOnly><Reports /></AdminOnly>} />
        <Route path="settings" element={<AdminOnly><Settings /></AdminOnly>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  )
}
