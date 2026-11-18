// Phone numbers are stored as local digits (e.g. 9841234567).
export const telLink = (phone) => `tel:${phone}`

export function waLink(phone, text = '') {
  const digits = String(phone || '').replace(/\D/g, '')
  const intl = digits.length === 10 ? `977${digits}` : digits
  return `https://wa.me/${intl}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}

// Nepali mobile numbers start with 97/98 and have 10 digits; landlines can't get WhatsApp.
export const isMobile = (phone) => /^9[78]\d{8}$/.test(String(phone || ''))
