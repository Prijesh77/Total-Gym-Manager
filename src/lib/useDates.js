import { useAuth } from '../context/AuthContext'
import { formatDate } from './format'

// Date formatter that follows the gym's "Show BS dates" setting.
export function useDates() {
  const { gym } = useAuth()
  const mode = gym?.settings?.date_display === 'both' ? 'both' : 'ad'
  return { mode, fmt: (d) => formatDate(d, mode) }
}
