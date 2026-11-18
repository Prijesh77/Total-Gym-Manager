import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isConfigured = Boolean(url && key && !url.includes('your-project-ref'))

export const supabase = isConfigured ? createClient(url, key) : null

// A throwaway client used by the admin to create staff logins.
// It keeps no session, so the admin stays signed in as themselves.
export const createSignupClient = () =>
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'staff-signup' },
  })

// Turn Supabase/Postgres errors into messages staff can understand.
export function friendlyError(error) {
  const msg = error?.message || String(error || 'Something went wrong')
  if (msg.includes('SIGNUPS_CLOSED') || msg.includes('Database error saving new user'))
    return 'Sign-ups are closed for this gym. Ask your admin to add you as staff.'
  if (msg.includes('Invalid login credentials')) return 'Wrong email or password.'
  if (msg.includes('Email not confirmed')) return 'Please confirm your email first (check your inbox).'
  if (msg.includes('members_gym_id_phone_key')) return 'A member with this phone number already exists.'
  if (msg.includes('INVALID_PHONE')) return 'Please enter a valid phone number.'
  if (msg.includes('staff_invites_email_open')) return 'This email has already been added as staff.'
  if (msg.includes('User already registered')) return 'This email already has an account.'
  if (msg.includes('SAMPLE_EXISTS')) return 'Sample data not loaded: this gym already has members.'
  // Our own database errors look like "CODE: human message" -> show the human part.
  const own = msg.match(/^[A-Z_]{4,}: (.+)$/)
  if (own) return own[1].charAt(0).toUpperCase() + own[1].slice(1) + '.'
  return msg
}
