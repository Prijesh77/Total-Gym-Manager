export default function Spinner({ full }) {
  const el = <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
  return full ? <div className="flex min-h-screen items-center justify-center">{el}</div> : el
}
