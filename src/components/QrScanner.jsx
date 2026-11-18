import { useEffect, useRef, useState } from 'react'

// Camera QR scanner. Calls onScan(text) once per new code; paused while `paused` is true.
// Uses the browser's BarcodeDetector when available, otherwise jsQR (loaded on demand).
export default function QrScanner({ onScan, paused }) {
  const videoRef = useRef(null)
  const pausedRef = useRef(paused)
  const lastRef = useRef({ text: '', at: 0 })
  const [error, setError] = useState('')
  const [facing, setFacing] = useState('environment')

  pausedRef.current = paused
  const onScanRef = useRef(onScan)
  onScanRef.current = onScan

  useEffect(() => {
    let stream
    let raf
    let stopped = false
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) return setError('This browser cannot use the camera. Type the Member ID instead.')
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false })
      } catch {
        return setError('Could not open the camera. Allow camera access in the browser settings, or type the Member ID.')
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop())
      const v = videoRef.current
      v.srcObject = stream
      await v.play().catch(() => {})

      let detect
      if ('BarcodeDetector' in window) {
        try {
          const bd = new window.BarcodeDetector({ formats: ['qr_code'] })
          detect = async () => (await bd.detect(v))[0]?.rawValue
        } catch { /* fall back below */ }
      }
      if (!detect) {
        const jsQR = (await import('jsqr')).default
        detect = async () => {
          const w = v.videoWidth, h = v.videoHeight
          if (!w || !h) return null
          const scale = Math.min(1, 640 / Math.max(w, h))
          canvas.width = w * scale; canvas.height = h * scale
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
          return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data
        }
      }

      const tick = async () => {
        if (stopped) return
        if (!pausedRef.current && v.readyState >= 2) {
          const text = await detect().catch(() => null)
          const now = Date.now()
          // ignore the same code for 4s so one card doesn't check in twice
          if (text && (text !== lastRef.current.text || now - lastRef.current.at > 4000)) {
            lastRef.current = { text, at: now }
            onScanRef.current(text)
          }
        }
        raf = setTimeout(() => requestAnimationFrame(tick), 150)
      }
      tick()
    }
    setError('')
    start()
    return () => { stopped = true; clearTimeout(raf); stream?.getTracks().forEach((t) => t.stop()) }
  }, [facing]) // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p className="rounded-lg bg-red-50 p-4 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">{error}</p>

  return (
    <div className="space-y-2">
      <div className="relative aspect-square overflow-hidden rounded-xl bg-black sm:aspect-video">
        <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className={`h-3/5 w-3/5 max-w-[260px] rounded-2xl border-4 sm:h-4/5 sm:w-auto sm:aspect-square ${paused ? 'border-slate-400/50' : 'border-white/80'}`} />
        </div>
      </div>
      <button type="button" className="text-sm text-brand-600 hover:underline" onClick={() => setFacing(facing === 'environment' ? 'user' : 'environment')}>
        Switch camera
      </button>
    </div>
  )
}
