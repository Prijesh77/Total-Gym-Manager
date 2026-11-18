// "Finish later" on the setup wizard: skip it for this browser session only.
const KEY = 'setup-skipped'

export const setupSkipped = () => {
  try { return sessionStorage.getItem(KEY) === '1' } catch { return false }
}

export const skipSetupForSession = () => {
  try { sessionStorage.setItem(KEY, '1') } catch { /* ignore */ }
}
