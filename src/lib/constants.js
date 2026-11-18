export const PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'esewa', label: 'eSewa' },
  { value: 'khalti', label: 'Khalti' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'card', label: 'Card' },
]
export const methodLabel = (v) => PAYMENT_METHODS.find((m) => m.value === v)?.label || v

export const GENDERS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
]

export const FITNESS_GOALS = [
  { value: 'weight_loss', label: 'Weight loss' },
  { value: 'muscle_gain', label: 'Muscle gain' },
  { value: 'general_fitness', label: 'General fitness' },
]
export const goalLabel = (v) => FITNESS_GOALS.find((g) => g.value === v)?.label || '—'

export const RELATIONS = ['Father', 'Mother', 'Spouse', 'Brother', 'Sister', 'Son', 'Daughter', 'Friend', 'Other']

// Same rule as the database trigger: digits only, drop a leading 977.
export function normalizePhone(p) {
  const d = String(p || '').replace(/\D/g, '')
  return d.length > 10 && d.startsWith('977') ? d.slice(3) : d
}
