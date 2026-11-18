import { supabase } from './supabase'
import { npToday } from './format'

export const CHECKIN_COLS = 'id, full_name, member_code, phone, photo_url, plan_name, end_date, days_left, status, balance_due, freeze_until'

// Pull a Member ID out of whatever a QR / barcode scanner returned.
export function parseMemberCode(text) {
  const m = String(text || '').toUpperCase().match(/[A-Z0-9]{2,6}-\d{3,}/)
  return m ? m[0] : null
}

export async function findByCode(code) {
  const { data } = await supabase.from('member_overview').select(CHECKIN_COLS).eq('member_code', code).maybeSingle()
  return data
}

/**
 * Try to check a member in.
 * allow: { expired, frozen, again } - staff confirmed they want to go ahead anyway.
 * Returns one of:
 *   { type: 'ok', member, at }
 *   { type: 'blocked', member }                     expired and the gym blocks expired check-ins
 *   { type: 'confirm', reason: 'expired'|'frozen'|'again', member, at? }
 *   { type: 'error', message }
 */
export async function tryCheckIn(member, gym, allow = {}) {
  const today = npToday()
  const lapsed = member.status === 'expired' || member.status === 'none'

  if (lapsed && gym?.settings?.block_expired_checkin) return { type: 'blocked', member }

  if (!allow.again) {
    const { data: prev } = await supabase.from('attendance').select('check_in_time')
      .eq('member_id', member.id).eq('check_in_date', today).order('check_in_time', { ascending: false }).limit(1)
    if (prev?.length) return { type: 'confirm', reason: 'again', member, at: prev[0].check_in_time }
  }
  if (lapsed && !allow.expired) return { type: 'confirm', reason: 'expired', member }
  if (member.status === 'frozen' && !allow.frozen) return { type: 'confirm', reason: 'frozen', member }

  const { data, error } = await supabase.from('attendance')
    .insert({ member_id: member.id, status_at_checkin: member.status })
    .select('check_in_time').single()
  if (error) return { type: 'error', message: error.message }
  return { type: 'ok', member, at: data.check_in_time }
}

export const timeOf = (ts) => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kathmandu' })
