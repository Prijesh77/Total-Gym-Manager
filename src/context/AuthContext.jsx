import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [gym, setGym] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const loadProfile = useCallback(async (user) => {
    setError(null)
    if (!user) { setProfile(null); setGym(null); return }
    const { data: prof, error: pErr } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle()
    if (pErr) { setError(pErr.message); return }
    if (!prof) { setProfile(null); setError('No staff profile found for this account. Ask your admin to add you.'); return }
    if (!prof.is_active) { setProfile(null); setError('Your account has been deactivated. Contact your gym admin.'); return }
    const { data: g, error: gErr } = await supabase.from('gyms').select('*').eq('id', prof.gym_id).single()
    if (gErr) { setError(gErr.message); return }
    setProfile(prof)
    setGym(g)
  }, [])

  useEffect(() => {
    if (!supabase) { setLoading(false); return }
    let mounted = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return
      setSession(data.session)
      await loadProfile(data.session?.user)
      if (mounted) setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // Defer: awaiting Supabase calls inside this callback can deadlock the client.
        setTimeout(() => loadProfile(s?.user), 0)
      }
    })
    return () => { mounted = false; sub.subscription.unsubscribe() }
  }, [loadProfile])

  const refreshGym = useCallback(async () => {
    if (!profile) return
    const { data } = await supabase.from('gyms').select('*').eq('id', profile.gym_id).single()
    if (data) setGym(data)
  }, [profile])

  const value = {
    session,
    user: session?.user ?? null,
    profile,
    gym,
    role: profile?.role ?? null,
    isAdmin: profile?.role === 'admin',
    loading,
    error,
    refreshGym,
    signOut: () => supabase.auth.signOut(),
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
