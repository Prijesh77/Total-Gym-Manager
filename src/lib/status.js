import { npToday } from './format'
import { daysBetween } from './membership'

// Colours/labels for member status. Mirrors public.membership_display_status().
export const STATUS = {
  active:    { label: 'Active',        cls: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300', bar: 'bg-green-500' },
  expiring:  { label: 'Expiring soon', cls: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300', bar: 'bg-orange-500' },
  expired:   { label: 'Expired',       cls: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300', bar: 'bg-red-500' },
  frozen:    { label: 'Frozen',        cls: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200', bar: 'bg-slate-400' },
  none:      { label: 'No plan',       cls: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400', bar: 'bg-slate-300' },
  // only used in membership history
  upcoming:  { label: 'Upcoming',      cls: 'bg-brand-100 text-brand-800 dark:bg-brand-900/40 dark:text-brand-300', bar: 'bg-brand-500' },
  replaced:  { label: 'Changed plan',  cls: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400', bar: 'bg-slate-300' },
  cancelled: { label: 'Cancelled',     cls: 'bg-slate-100 text-slate-500 line-through dark:bg-slate-800 dark:text-slate-400', bar: 'bg-slate-300' },
}

export const MEMBER_STATUSES = ['active', 'expiring', 'expired', 'frozen', 'none']

// Same rule as the database, for a single membership row.
export function membershipStatus(ms, today = npToday()) {
  if (!ms) return 'none'
  if (ms.status === 'replaced' || ms.status === 'cancelled') return ms.status
  if (ms.status === 'frozen' && (!ms.freeze_until || ms.freeze_until > today)) return 'frozen'
  if (ms.end_date < today) return 'expired'
  if (ms.start_date > today) return 'upcoming'
  return daysBetween(today, ms.end_date) <= 7 ? 'expiring' : 'active'
}
