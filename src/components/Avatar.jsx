const COLORS = ['bg-rose-500', 'bg-amber-500', 'bg-emerald-500', 'bg-sky-500', 'bg-violet-500', 'bg-pink-500', 'bg-teal-500', 'bg-indigo-500']

export default function Avatar({ name = '', url, size = 40, className = '' }) {
  const initials = name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
  const color = COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]
  const style = { width: size, height: size, fontSize: size * 0.38 }
  return url
    ? <img src={url} alt={name} style={style} className={`shrink-0 rounded-full object-cover ${className}`} />
    : <div style={style} className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${color} ${className}`}>{initials || '?'}</div>
}
