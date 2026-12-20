import { useCallback, useEffect, useState } from 'react'
import { apiFetch, formatBytes } from '../../api/client.js'

export function useStudioOverview({ onNotify, onRefreshProjects } = {}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyAction, setBusyAction] = useState('')

  const refresh = useCallback(async ({ silent = false, force = false } = {}) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const res = await apiFetch(`/api/analytics/overview${force ? '?force=true' : ''}`)
      setData(res)
    } catch (err) {
      setError(err.message || 'Could not load Studio Dashboard.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const clearCaches = useCallback(
    async (targets, label = 'Caches') => {
      if (!targets?.length) return
      setBusyAction('clear_cache')
      try {
        const res = await apiFetch('/api/analytics/clear-cache', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targets }),
        })
        const freed = formatBytes(res.freed_bytes || 0)
        const skipNote = res.skipped_active ? ` (${res.skipped_active} active job temp skipped)` : ''
        onNotify?.(`${label} cleaned — freed ${freed}${skipNote}`, 'success')
        await refresh({ silent: true })
        onRefreshProjects?.()
      } catch (err) {
        onNotify?.(err.message || 'Cache cleanup failed.', 'error')
      } finally {
        setBusyAction('')
      }
    },
    [onNotify, onRefreshProjects, refresh]
  )

  const deleteFile = useCallback(
    async (relPath) => {
      setBusyAction(`del:${relPath}`)
      try {
        const res = await apiFetch(`/api/analytics/file?path=${encodeURIComponent(relPath)}`, {
          method: 'DELETE',
        })
        onNotify?.(`Deleted file — freed ${formatBytes(res.freed_bytes || 0)}`, 'success')
        await refresh({ silent: true })
        onRefreshProjects?.()
      } catch (err) {
        onNotify?.(err.message || 'Failed to delete file.', 'error')
      } finally {
        setBusyAction('')
      }
    },
    [onNotify, onRefreshProjects, refresh]
  )

  const updatePrefs = useCallback(
    async (patch) => {
      setBusyAction('prefs')
      try {
        const prefs = await apiFetch('/api/analytics/prefs', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        })
        setData((prev) => (prev ? { ...prev, prefs } : prev))
        onNotify?.('Cache hygiene setting updated', 'success')
        await refresh({ silent: true })
      } catch (err) {
        onNotify?.(err.message || 'Could not save hygiene preference.', 'error')
      } finally {
        setBusyAction('')
      }
    },
    [onNotify, refresh]
  )

  return { data, loading, error, busyAction, refresh, clearCaches, deleteFile, updatePrefs }
}

export function useProjectAnalytics(projectPath, { onNotify, onRefreshProjects } = {}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyAction, setBusyAction] = useState('')

  const refresh = useCallback(
    async ({ silent = false } = {}) => {
      if (!projectPath) return
      if (!silent) setLoading(true)
      setError('')
      try {
        const res = await apiFetch(`/api/analytics/project?path=${encodeURIComponent(projectPath)}`)
        setData(res)
      } catch (err) {
        setError(err.message || 'Could not load Project Dashboard.')
      } finally {
        setLoading(false)
      }
    },
    [projectPath]
  )

  useEffect(() => {
    refresh()
  }, [refresh])

  const clearProjectCache = useCallback(
    async (targets, label = 'Project cache') => {
      if (!projectPath || !targets?.length) return
      setBusyAction('clear_cache')
      try {
        const res = await apiFetch('/api/analytics/clear-cache', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targets, project_path: projectPath }),
        })
        onNotify?.(`${label} cleaned — freed ${formatBytes(res.freed_bytes || 0)}`, 'success')
        await refresh({ silent: true })
        onRefreshProjects?.()
      } catch (err) {
        onNotify?.(err.message || 'Could not clear project cache.', 'error')
      } finally {
        setBusyAction('')
      }
    },
    [projectPath, onNotify, onRefreshProjects, refresh]
  )

  const deleteFile = useCallback(
    async (relPath) => {
      setBusyAction(`del:${relPath}`)
      try {
        const res = await apiFetch(`/api/analytics/file?path=${encodeURIComponent(relPath)}`, {
          method: 'DELETE',
        })
        onNotify?.(`Deleted file — freed ${formatBytes(res.freed_bytes || 0)}`, 'success')
        await refresh({ silent: true })
        onRefreshProjects?.()
      } catch (err) {
        onNotify?.(err.message || 'Failed to delete file.', 'error')
      } finally {
        setBusyAction('')
      }
    },
    [onNotify, onRefreshProjects, refresh]
  )

  return { data, loading, error, busyAction, refresh, clearProjectCache, deleteFile }
}

export function useLiveTelemetry(enabled = true) {
  const [telemetry, setTelemetry] = useState(null)

  useEffect(() => {
    if (!enabled) return undefined
    let active = true

    const poll = async () => {
      if (!active || document.visibilityState !== 'visible') return
      try {
        const res = await apiFetch('/api/analytics/telemetry')
        if (active) setTelemetry(res)
      } catch {
        // Ignore transient poll errors
      }
    }

    poll()
    const timer = window.setInterval(poll, 2000)
    const onVis = () => {
      if (document.visibilityState === 'visible') poll()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [enabled])

  return telemetry
}
