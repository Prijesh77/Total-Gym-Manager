import NepaliDate from 'nepali-date-converter'

// Nepali number grouping: 1,00,000
const npr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })

export const formatNPR = (n) => `Rs. ${npr.format(Number(n || 0))}`

const toDate = (d) => (typeof d === 'string' && d.length === 10 ? new Date(`${d}T00:00:00`) : new Date(d))

// Bikram Sambat, e.g. "02 Mangsir 2083". Returns '' outside the supported range.
export const formatBS = (d) => {
  if (!d) return ''
  try { return new NepaliDate(toDate(d)).format('DD MMMM YYYY') } catch { return '' }
}

// mode: 'ad' (default) or 'both' -> "18 Nov 2026 (02 Mangsir 2083)"
export const formatDate = (d, mode = 'ad') => {
  if (!d) return '—'
  const ad = toDate(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  if (mode !== 'both') return ad
  const bs = formatBS(d)
  return bs ? `${ad} (${bs} BS)` : ad
}

// Today's date in Nepal (YYYY-MM-DD), independent of the device timezone.
export const npToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date())
