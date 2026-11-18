import { useEffect, useRef, useState } from 'react'
import { BarChart3, Table2 } from 'lucide-react'

// Single-series bar chart (SVG). One series per chart - no legend, the title names it.
// data: [{ label, value }], format: full value for tooltip/table, short: compact axis label.
export default function BarChart({ title, subtitle, data, format = String, short = format, height = 180, integer = false }) {
  const [hover, setHover] = useState(null)
  const [table, setTable] = useState(false)
  // Draw at the real on-screen width so text stays 11px on phones too.
  const boxRef = useRef(null)
  const [W, setW] = useState(600)
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    if (el.clientWidth) setW(Math.max(240, el.clientWidth))
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [table])

  const H = height
  const pad = { top: 12, right: 8, bottom: 26, left: 44 }
  const iw = W - pad.left - pad.right
  const ih = H - pad.top - pad.bottom
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)), integer)
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max]
  const slot = iw / Math.max(data.length, 1)
  const bw = Math.min(44, slot * 0.56)
  const y = (v) => pad.top + ih - (max ? (v / max) * ih : 0)

  return (
    <div className="card p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        <button className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => setTable(!table)}
          aria-label={table ? 'Show chart' : 'Show table'} title={table ? 'Show chart' : 'Show table'}>
          {table ? <BarChart3 size={16} /> : <Table2 size={16} />}
        </button>
      </div>

      {table ? (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="py-1">Month</th><th className="py-1 text-right">{title}</th></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.map((d) => <tr key={d.label}><td className="py-1.5">{d.label}</td><td className="py-1.5 text-right font-medium">{format(d.value)}</td></tr>)}
          </tbody>
        </table>
      ) : (
        <div className="relative" ref={boxRef}>
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${title}: ${data.map((d) => `${d.label} ${format(d.value)}`).join(', ')}`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} className="stroke-slate-200 dark:stroke-slate-800" strokeWidth="1" />
                <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-slate-500 text-[11px]">{short(t)}</text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = pad.left + slot * i + slot / 2
              const top = y(d.value)
              const h = pad.top + ih - top
              const active = hover === i
              return (
                <g key={d.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                  onTouchStart={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}>
                  {/* hit target: the whole column */}
                  <rect x={pad.left + slot * i} y={pad.top} width={slot} height={ih} fill="transparent" />
                  {h > 0 && (
                    <path d={roundedTop(cx - bw / 2, top, bw, h, Math.min(4, h))}
                      className={`${active ? 'fill-brand-700 dark:fill-brand-300' : 'fill-brand-600 dark:fill-brand-400'} transition-colors`} />
                  )}
                  <text x={cx} y={H - 8} textAnchor="middle" className={`text-[11px] ${active ? 'fill-slate-900 font-semibold dark:fill-slate-100' : 'fill-slate-500'}`}>{d.label}</text>
                </g>
              )
            })}
          </svg>
          {hover != null && (
            <div className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg dark:bg-slate-100 dark:text-slate-900"
              style={{ left: `${((pad.left + slot * hover + slot / 2) / W) * 100}%`, top: `${(Math.max(y(data[hover].value) - 6, 0) / H) * 100}%` }}>
              <div className="font-semibold">{format(data[hover].value)}</div>
              <div className="opacity-70">{data[hover].label}</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// Bar with only the top corners rounded, anchored to the baseline.
function roundedTop(x, y, w, h, r) {
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`
}

// Top of the axis: 4 equal, round steps (whole numbers when integer is set).
function niceMax(v, integer) {
  if (v <= 0) return 4
  const raw = v / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / mag
  let step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n >= norm) * mag
  if (integer) step = Math.max(1, Math.ceil(step))
  return step * 4
}
