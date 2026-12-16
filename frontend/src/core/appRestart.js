import { API_URL } from '../api/client.js'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function fetchWithTimeout(url, options = {}, timeoutMs = 2500) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: ctrl.signal, cache: 'no-store' })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Trigger a full Fstudio restart (backend + frontend + launcher) and reload the browser
 * only once the NEW backend (different boot_id) and Vite server are both responding.
 */
export async function triggerFullAppRestart({
  reason = 'user',
  prevBootId = '',
  onStatus,
  timeoutMs = 45000,
} = {}) {
  onStatus?.('Stopping backend & frontend servers...')
  const res = await fetchWithTimeout(
    `${API_URL}/api/system/restart`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    },
    5000
  )
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.detail || `Restart request failed (${res.status})`)
  }

  const oldBootId = data.boot_id || prevBootId || ''
  const deadline = Date.now() + timeoutMs
  let sawDown = false

  await sleep(1200)
  onStatus?.('Waiting for Fstudio launcher to restart...')

  while (Date.now() < deadline) {
    try {
      const hr = await fetchWithTimeout(`${API_URL}/api/system/health`, {}, 2000)
      if (hr.ok) {
        const hd = await hr.json().catch(() => ({}))
        const isNewBoot = oldBootId ? hd.boot_id && hd.boot_id !== oldBootId : sawDown
        if (isNewBoot) {
          onStatus?.('Backend online — waiting for UI server...')
          const feDeadline = Math.min(deadline, Date.now() + 10000)
          while (Date.now() < feDeadline) {
            try {
              const fr = await fetchWithTimeout(`${window.location.origin}/`, { method: 'GET' }, 2000)
              if (fr.ok) {
                onStatus?.('Back online! Reloading...')
                await sleep(250)
                window.location.reload()
                return { restarted: true }
              }
            } catch {
              // Vite still starting
            }
            await sleep(500)
          }
          window.location.reload()
          return { restarted: true }
        }
      }
    } catch {
      sawDown = true
      onStatus?.('Relaunching backend & frontend in terminal...')
    }
    await sleep(800)
  }

  return { restarted: false, timedOut: true }
}
