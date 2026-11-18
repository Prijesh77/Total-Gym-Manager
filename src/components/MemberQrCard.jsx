import { useEffect, useState } from 'react'
import { Download, Printer, QrCode } from 'lucide-react'
import QRCode from 'qrcode'

// Each member's QR simply encodes their Member ID (e.g. GYM-0001), so any scanner shows something readable.
export default function MemberQrCard({ member, gym }) {
  const [qr, setQr] = useState('')

  useEffect(() => {
    QRCode.toDataURL(member.member_code, { width: 360, margin: 1, errorCorrectionLevel: 'M' }).then(setQr)
  }, [member.member_code])

  async function cardImage() {
    // 600x340 ID card: QR on the left, details on the right
    const c = document.createElement('canvas')
    c.width = 600; c.height = 340
    const x = c.getContext('2d')
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 600, 340)
    x.fillStyle = '#1b5df5'; x.fillRect(0, 0, 600, 56)
    x.fillStyle = '#ffffff'; x.font = 'bold 24px Inter, Arial, sans-serif'
    x.fillText(gym?.name || 'Gym', 24, 37)
    const img = new Image()
    img.src = qr
    await img.decode()
    x.drawImage(img, 24, 80, 236, 236)
    x.fillStyle = '#0f172a'; x.font = 'bold 26px Inter, Arial, sans-serif'
    wrap(x, member.full_name, 284, 120, 290, 32)
    x.font = 'bold 30px monospace'; x.fillStyle = '#1b5df5'
    x.fillText(member.member_code, 284, 220)
    x.font = '16px Inter, Arial, sans-serif'; x.fillStyle = '#64748b'
    x.fillText('Show this code at the front desk', 284, 260)
    x.fillText('to check in.', 284, 282)
    return c.toDataURL('image/png')
  }

  async function download() {
    const a = document.createElement('a')
    a.href = await cardImage()
    a.download = `${member.member_code}-card.png`
    a.click()
  }

  async function print() {
    const src = await cardImage()
    const w = window.open('', '_blank', 'width=700,height=500')
    if (!w) return
    w.document.write(`<!doctype html><title>${member.member_code}</title><style>body{margin:0;display:flex;justify-content:center;padding:24px}img{width:86mm;border:1px solid #ddd;border-radius:8px}</style><img src="${src}" onload="setTimeout(()=>{print();close()},100)">`)
    w.document.close()
  }

  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center gap-2 font-semibold"><QrCode size={16} className="text-slate-400" /> Check-in QR</div>
      <div className="flex items-center gap-4">
        {qr ? <img src={qr} alt={`QR code for ${member.member_code}`} className="h-28 w-28 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700" />
          : <div className="h-28 w-28 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />}
        <div className="space-y-2">
          <div className="font-mono text-lg font-bold">{member.member_code}</div>
          <p className="text-xs text-slate-500">Members can show this on their phone or on a printed card.</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary px-3 py-1.5" onClick={download} disabled={!qr}><Download size={14} /> Card</button>
            <button className="btn-secondary px-3 py-1.5" onClick={print} disabled={!qr}><Printer size={14} /> Print</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function wrap(ctx, text, x, y, maxW, lh) {
  const words = text.split(' ')
  let line = ''
  let lines = 0
  for (const w of words) {
    const test = line ? `${line} ${w}` : w
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, y + lines * lh)
      line = w
      if (++lines === 2) return
    } else line = test
  }
  ctx.fillText(line, x, y + lines * lh)
}
