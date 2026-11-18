// CSV (opens in Excel) and PDF exports for reports.

function saveBlob(blob, filename) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

const csvCell = (v) => {
  if (v == null) return ''
  const s = String(v)
  // quote when needed; neutralise spreadsheet formulas (=, +, -, @) in text cells
  const safe = typeof v === 'string' && /^[=+\-@]/.test(s) ? `'${s}` : s
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

// headers: ['Date', ...]; rows: [[...], ...]. Numbers stay numbers so Excel can sum them.
export function downloadCsv(filename, headers, rows) {
  const text = [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')
  // BOM so Excel reads Nepali/UTF-8 text correctly
  saveBlob(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }), filename)
}

/**
 * downloadPdfReport({ gym, title, period, summary: [[label, value]], tables: [{ title, head: [...], body: [[...]], align }], filename })
 * align: { 2: 'right' } column index -> alignment
 */
export async function downloadPdfReport({ gym, title, period, summary = [], tables = [], filename }) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const M = 14

  doc.setFont('helvetica', 'bold').setFontSize(15).text(gym?.name || 'Gym', M, 16)
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(100)
  const sub = [gym?.address, gym?.pan_vat ? `PAN/VAT: ${gym.pan_vat}` : null].filter(Boolean).join('  ·  ')
  if (sub) doc.text(sub, M, 21)
  doc.setTextColor(0).setFont('helvetica', 'bold').setFontSize(12).text(title, M, 31)
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(100)
  doc.text(`${period}   ·   Generated ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kathmandu' })}`, M, 36)
  doc.setTextColor(0)
  let y = 42

  if (summary.length) {
    autoTable(doc, {
      startY: y, body: summary, theme: 'plain', margin: { left: M, right: M },
      styles: { fontSize: 10, cellPadding: 1.5 },
      columnStyles: { 0: { textColor: 90, cellWidth: 60 }, 1: { fontStyle: 'bold' } },
    })
    y = doc.lastAutoTable.finalY + 6
  }

  for (const t of tables) {
    if (y > 260) { doc.addPage(); y = 16 }
    doc.setFont('helvetica', 'bold').setFontSize(10.5).text(t.title, M, y)
    const columnStyles = Object.fromEntries(Object.entries(t.align || {}).map(([i, a]) => [i, { halign: a }]))
    autoTable(doc, {
      startY: y + 2, head: [t.head], body: t.body, margin: { left: M, right: M },
      styles: { fontSize: 8.5, cellPadding: 1.8 },
      headStyles: { fillColor: [27, 93, 245], textColor: 255 },
      alternateRowStyles: { fillColor: [245, 247, 250] },
      columnStyles,
      // line up header/footer cells with their (right-aligned) numbers
      didParseCell: (d) => { const a = t.align?.[d.column.index]; if (a && d.section !== 'body') d.cell.styles.halign = a },
      foot: t.foot ? [t.foot] : undefined,
      footStyles: { fillColor: [235, 238, 243], textColor: 20, fontStyle: 'bold' },
    })
    y = doc.lastAutoTable.finalY + 8
  }

  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setFontSize(8).setTextColor(130).text(`Page ${i} of ${pages}`, W - M, doc.internal.pageSize.getHeight() - 8, { align: 'right' })
  }
  doc.save(filename)
}
