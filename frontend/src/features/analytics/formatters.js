export function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds || 0)))
  if (sec === 0) return '0m'
  if (sec < 60) return `${sec}s`
  const hours = Math.floor(sec / 3600)
  const mins = Math.floor((sec % 3600) / 60)
  if (hours === 0) return `${mins}m`
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`
}

export function formatJobDuration(seconds) {
  const sec = Math.max(0, Number(seconds || 0))
  if (sec < 60) return `${sec.toFixed(1)}s`
  const mins = Math.floor(sec / 60)
  const rem = Math.round(sec % 60)
  return `${mins}m ${String(rem).padStart(2, '0')}s`
}

export function formatShortDate(unixSeconds) {
  if (!unixSeconds) return '—'
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(unixSeconds * 1000))
  } catch {
    return '—'
  }
}

export function formatIsoShort(isoStr) {
  if (!isoStr) return ''
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(isoStr))
  } catch {
    return ''
  }
}

export function toneForPercent(pct) {
  const n = Number(pct || 0)
  if (n >= 88) return 'danger'
  if (n >= 70) return 'warning'
  return 'accent'
}
