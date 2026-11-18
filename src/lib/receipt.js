import { formatDate, formatNPR } from './format'
import { methodLabel } from './constants'
import { urlToDataUrl } from './image'

// Shared receipt shape used by the on-screen receipt and the PDF:
// { gym, member, membership, payment|null, balanceDue, staffName, dateMode }

export function receiptLines(r) {
  const ms = r.membership
  const lines = [{ label: `${ms.plan_name} (${formatDate(ms.start_date, r.dateMode)} – ${formatDate(ms.end_date, r.dateMode)})`, amount: ms.plan_price }]
  if (Number(ms.admission_fee) > 0) lines.push({ label: 'Admission fee', amount: ms.admission_fee })
  if (Number(ms.discount) > 0) lines.push({ label: 'Discount', amount: -ms.discount })
  return lines
}

export async function downloadReceiptPdf(r) {
  const { jsPDF } = await import('jspdf') // loaded only when needed
  const doc = new jsPDF({ unit: 'mm', format: 'a5' })
  const W = doc.internal.pageSize.getWidth()
  const M = 12
  let y = 14

  // Header: logo + gym details
  let textX = M
  if (r.gym.logo_url) {
    try {
      const data = await urlToDataUrl(r.gym.logo_url)
      doc.addImage(data, M, y - 2, 16, 16)
      textX = M + 20
    } catch { /* logo is optional */ }
  }
  doc.setFont('helvetica', 'bold').setFontSize(14).text(r.gym.name || '', textX, y + 3)
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(90)
  const info = [r.gym.address, [r.gym.phone, r.gym.email].filter(Boolean).join('  ·  '), r.gym.pan_vat ? `PAN/VAT: ${r.gym.pan_vat}` : null].filter(Boolean)
  info.forEach((t, i) => doc.text(t, textX, y + 8 + i * 4))
  y += Math.max(18, 8 + info.length * 4 + 2)

  doc.setDrawColor(200).line(M, y, W - M, y)
  y += 7
  doc.setTextColor(0).setFont('helvetica', 'bold').setFontSize(11).text(r.payment ? 'PAYMENT RECEIPT' : 'MEMBERSHIP INVOICE', W / 2, y, { align: 'center' })
  y += 8

  // Receipt + member info (two columns)
  const kv = (label, value, x, yy) => {
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(110).text(label, x, yy)
    doc.setFont('helvetica', 'bold').setTextColor(0).text(String(value ?? '—'), x, yy + 4.5)
  }
  kv('Receipt no.', r.payment?.receipt_no || '—', M, y)
  kv('Date', formatDate(r.payment?.paid_on || r.membership.start_date, r.dateMode), W / 2, y)
  y += 11
  kv('Member', r.member.full_name, M, y)
  kv('Member ID', r.member.member_code, W / 2, y)
  y += 11
  kv('Phone', r.member.phone, M, y)
  if (r.payment) kv('Payment method', methodLabel(r.payment.method), W / 2, y)
  y += 13

  // Line items
  doc.setFillColor(243, 245, 248).rect(M, y - 4.5, W - 2 * M, 7, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(8.5).text('Description', M + 2, y)
  doc.text('Amount', W - M - 2, y, { align: 'right' })
  y += 8
  doc.setFont('helvetica', 'normal')
  for (const l of receiptLines(r)) {
    const wrapped = doc.splitTextToSize(l.label, W - 2 * M - 40)
    doc.text(wrapped, M + 2, y)
    doc.text(l.amount < 0 ? `- ${formatNPR(-l.amount)}` : formatNPR(l.amount), W - M - 2, y, { align: 'right' })
    y += wrapped.length * 4 + 3
  }
  doc.setDrawColor(220).line(M, y - 1, W - M, y - 1)
  y += 4

  const total = (label, value, bold, color) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(bold ? 10 : 9).setTextColor(...(color || [0, 0, 0]))
    doc.text(label, W - M - 45, y, { align: 'right' })
    doc.text(value, W - M - 2, y, { align: 'right' })
    y += 6
  }
  total('Total', formatNPR(r.membership.total_amount), true)
  total('Paid now', formatNPR(r.payment?.amount || 0))
  total('Balance due', formatNPR(r.balanceDue), true, r.balanceDue > 0 ? [200, 30, 30] : [20, 130, 60])

  // Footer
  y = doc.internal.pageSize.getHeight() - 22
  doc.setTextColor(110).setFont('helvetica', 'normal').setFontSize(8.5)
  if (r.staffName) doc.text(`Received by: ${r.staffName}`, M, y)
  doc.text('Thank you! Stay strong.', W / 2, y + 8, { align: 'center' })
  doc.setFontSize(7).text('This is a computer-generated receipt.', W / 2, y + 12, { align: 'center' })

  doc.save(`${r.payment?.receipt_no || r.member.member_code}-${r.member.full_name.replace(/\s+/g, '_')}.pdf`)
}
