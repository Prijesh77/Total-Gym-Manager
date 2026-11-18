// Date maths shared by plans, registration and renewals.
// Mirrors public.compute_end_date() in the database: end date is the LAST valid day.

const parse = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}
const iso = (dt) => dt.toISOString().slice(0, 10)

export function addDays(dateStr, n) {
  const dt = parse(dateStr)
  dt.setUTCDate(dt.getUTCDate() + n)
  return iso(dt)
}

// Like Postgres "date + interval 'n months'": Jan 31 + 1 month = Feb 28/29.
export function addMonths(dateStr, n) {
  const dt = parse(dateStr)
  const day = dt.getUTCDate()
  const target = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + n, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day, lastDay))
  return iso(target)
}

export function computeEndDate(start, value, unit) {
  const v = Number(value)
  if (!start || !(v > 0)) return null
  return unit === 'months' ? addDays(addMonths(start, v), -1) : addDays(start, v - 1)
}

export function durationLabel(value, unit) {
  const v = Number(value)
  if (unit === 'months') {
    if (v === 12) return '1 year'
    if (v % 12 === 0) return `${v / 12} years`
    return v === 1 ? '1 month' : `${v} months`
  }
  return v === 1 ? '1 day' : `${v} days`
}

export function daysBetween(a, b) {
  return Math.round((parse(b) - parse(a)) / 86400000)
}

export function daysText(d) {
  if (d == null) return ''
  if (d < 0) return `expired ${-d} day${d === -1 ? '' : 's'} ago`
  if (d === 0) return 'last day today'
  return `${d} day${d === 1 ? '' : 's'} left`
}

// Same as public.plan_change_credit(): value of the unused days (today included), admission excluded.
export function planChangeCredit(ms, today) {
  if (!ms || ms.end_date < today) return 0
  const from = ms.start_date > today ? ms.start_date : today
  const span = daysBetween(ms.start_date, ms.end_date) + 1
  const left = daysBetween(from, ms.end_date) + 1
  return Math.round((Math.max(Number(ms.total_amount) - Number(ms.admission_fee), 0) * left) / span)
}

// Discount (Rs. or %), total, paid and due for a payment form.
export function computeMoney(gross, form, credit = 0) {
  const dv = Number(form.discount_value || 0)
  const discount = Math.round(form.discount_type === 'percent' ? (gross * dv) / 100 : dv)
  const appliedCredit = Math.min(credit, Math.max(gross - discount, 0))
  const total = gross - discount - appliedCredit
  const paid = form.paid_touched ? Number(form.amount_paid || 0) : Math.max(total, 0)
  return { gross, discount, credit: appliedCredit, total, paid, due: total - paid }
}

export function moneyError(m, form) {
  if (form.discount_type === 'percent' && Number(form.discount_value) > 100) return 'Discount cannot be more than 100%.'
  if (m.discount < 0 || m.total < 0) return 'Discount cannot be more than the price.'
  if (m.paid < 0 || m.paid > m.total) return `Amount paid must be between Rs. 0 and the total.`
  return ''
}
