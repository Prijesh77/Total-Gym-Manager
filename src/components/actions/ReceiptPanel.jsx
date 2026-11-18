import { CheckCircle2, Download, Printer } from 'lucide-react'
import { downloadReceiptPdf } from '../../lib/receipt'
import Receipt from '../Receipt'

// Shown inside a dialog after a renewal / plan change / payment is saved.
export default function ReceiptPanel({ title, data, onDone }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 font-semibold text-green-700 dark:text-green-400">
        <CheckCircle2 size={20} /> {title}
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" onClick={() => downloadReceiptPdf(data)}><Download size={16} /> PDF</button>
        <button className="btn-secondary" onClick={() => window.print()}><Printer size={16} /> Print</button>
        <button className="btn-primary ml-auto" onClick={onDone}>Done</button>
      </div>
      <Receipt data={data} />
    </div>
  )
}
