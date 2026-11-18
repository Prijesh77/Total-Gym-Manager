import { useEffect, useRef, useState } from 'react'
import { Camera, Trash2, Upload, User } from 'lucide-react'
import Modal from './Modal'
import { resizeImage } from '../lib/image'

// Photo from file upload or webcam. Calls onChange(blob | null).
// currentUrl: an already-saved photo to show until it is replaced; onClear: user removed it.
export default function PhotoPicker({ value, onChange, currentUrl, onClear }) {
  const [preview, setPreview] = useState(null)
  const [camOpen, setCamOpen] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!value) return setPreview(currentUrl || null)
    const u = URL.createObjectURL(value)
    setPreview(u)
    return () => URL.revokeObjectURL(u)
  }, [value, currentUrl])

  async function pickFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) return setError('Please choose an image file.')
    try { setError(''); onChange(await resizeImage(file)) } catch (err) { setError(err.message) }
  }

  return (
    <div className="flex items-center gap-4">
      <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        {preview ? <img src={preview} alt="Member" className="h-full w-full object-cover" /> : <User size={40} className="text-slate-400" />}
      </div>
      <div className="flex flex-wrap gap-2">
        <label className="btn-secondary cursor-pointer px-3 py-1.5">
          <Upload size={14} /> Upload
          <input type="file" accept="image/*" className="hidden" onChange={pickFile} />
        </label>
        <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setCamOpen(true)}>
          <Camera size={14} /> Webcam
        </button>
        {preview && (
          <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => { onChange(null); onClear?.() }}>
            <Trash2 size={14} /> Remove
          </button>
        )}
        <p className="w-full text-xs text-slate-500">{error || 'Optional. On a phone, "Upload" lets you take a photo with the camera.'}</p>
      </div>
      {camOpen && <WebcamModal onClose={() => setCamOpen(false)} onCapture={async (blob) => { setCamOpen(false); onChange(await resizeImage(blob)) }} />}
    </div>
  )
}

function WebcamModal({ onClose, onCapture }) {
  const videoRef = useRef(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let stream
    let cancelled = false
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 } }, audio: false })
      .then((s) => {
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return }
        stream = s
        videoRef.current.srcObject = s
        videoRef.current.play().then(() => setReady(true)).catch(() => setReady(true))
      })
      .catch(() => setError('Could not open the camera. Allow camera access in the browser, or use Upload instead.'))
    if (!navigator.mediaDevices) setError('This browser cannot use the camera here. Use Upload instead.')
    return () => { cancelled = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [])

  function capture() {
    const v = videoRef.current
    const canvas = document.createElement('canvas')
    const size = Math.min(v.videoWidth, v.videoHeight) // square crop from the centre
    canvas.width = size
    canvas.height = size
    canvas.getContext('2d').drawImage(v, (v.videoWidth - size) / 2, (v.videoHeight - size) / 2, size, size, 0, 0, size, size)
    canvas.toBlob((b) => b && onCapture(b), 'image/jpeg', 0.9)
  }

  return (
    <Modal open onClose={onClose} title="Take photo" size="sm">
      {error ? <p className="text-sm text-red-600">{error}</p> : (
        <div className="space-y-4">
          <div className="aspect-square overflow-hidden rounded-xl bg-black">
            <video ref={videoRef} playsInline muted className="h-full w-full -scale-x-100 object-cover" />
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="button" className="btn-primary" onClick={capture} disabled={!ready}><Camera size={16} /> Capture</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
