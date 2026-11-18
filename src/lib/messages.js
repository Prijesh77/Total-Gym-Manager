import { formatNPR } from './format'
import { waLink } from './contact'

// Default WhatsApp texts. A gym can override them in gym.settings.templates (Reminders settings).
export const DEFAULT_TEMPLATES = {
  expiring: 'Namaste {name}, your {plan} membership at {gym} expires on {date}. Please renew to continue. Thank you!',
  expired: 'Namaste {name}, your {plan} membership at {gym} expired on {date}. Please renew to continue your training. Thank you!',
  due: 'Namaste {name}, you have a pending balance of {due} at {gym}. Please clear it on your next visit. Thank you!',
  birthday: 'Happy Birthday {name}! Wishing you a healthy and strong year ahead. From all of us at {gym}.',
}

export const TEMPLATE_FIELDS = ['{name}', '{plan}', '{date}', '{due}', '{gym}', '{id}']

export function fillTemplate(tpl, vars) {
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null && vars[k] !== '' ? String(vars[k]) : m))
}

// kind: 'expiring' | 'expired' | 'due' | 'birthday'
export function reminderText(kind, member, gym, fmt) {
  const tpl = gym?.settings?.templates?.[kind] || DEFAULT_TEMPLATES[kind]
  return fillTemplate(tpl, {
    name: (member.full_name || '').split(' ')[0],
    plan: member.plan_name || 'gym',
    date: member.end_date ? fmt(member.end_date) : '',
    due: formatNPR(member.balance_due || 0),
    gym: gym?.name || 'our gym',
    id: member.member_code,
  })
}

export const reminderLink = (kind, member, gym, fmt) => waLink(member.phone, reminderText(kind, member, gym, fmt))
