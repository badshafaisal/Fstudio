export const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'

export async function apiFetch(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, options)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.detail || `Request failed (${res.status})`)
  }
  return data
}

export function rawFileUrl(itemOrPath, source = 'project') {
  const isObj = Boolean(itemOrPath && typeof itemOrPath === 'object')
  const relPath = isObj ? itemOrPath.path : itemOrPath
  const resolvedSource = isObj ? itemOrPath.source || source : source
  if (!relPath) return ''
  const endpoint = resolvedSource === 'inbox' ? '/api/inbox/raw' : '/api/projects/raw'
  return `${API_URL}${endpoint}?path=${encodeURIComponent(relPath)}`
}

export function isProxyVideo(item) {
  const lower = (item?.name || item?.path || '').toLowerCase()
  return lower.endsWith('.mov') || lower.endsWith('.mkv') || lower.endsWith('.avi')
}

export function videoStreamUrl(item) {
  if (!item?.path) return ''
  if (isProxyVideo(item)) {
    const endpoint = item.source === 'inbox' ? '/api/inbox/preview' : '/api/files/preview'
    return `${API_URL}${endpoint}?path=${encodeURIComponent(item.path)}`
  }
  return rawFileUrl(item)
}

export function mediaThumbUrl(item) {
  if (!item?.path) return ''
  const endpoint = item.source === 'inbox' ? '/api/inbox/thumb' : '/api/files/thumb'
  return `${API_URL}${endpoint}?path=${encodeURIComponent(item.path)}`
}

export function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}
