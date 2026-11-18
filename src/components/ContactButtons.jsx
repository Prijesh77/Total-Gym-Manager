import { MessageCircle, Phone } from 'lucide-react'
import { isMobile, telLink, waLink } from '../lib/contact'

// message: optional pre-filled WhatsApp text
export default function ContactButtons({ phone, message = '' }) {
  const stop = (e) => e.stopPropagation()
  return (
    <div className="flex justify-end gap-1">
      <a href={telLink(phone)} onClick={stop} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-brand-600 dark:hover:bg-slate-800" title="Call" aria-label="Call">
        <Phone size={16} />
      </a>
      {isMobile(phone) && (
        <a href={waLink(phone, message)} target="_blank" rel="noreferrer" onClick={stop} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-green-600 dark:hover:bg-slate-800" title="WhatsApp" aria-label="WhatsApp">
          <MessageCircle size={16} />
        </a>
      )}
    </div>
  )
}
