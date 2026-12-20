import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { API_URL } from '../api/client.js'

const FAST_POLL_MS = 1200
const IDLE_POLL_MS = 4500

export function useGlobalJobs({ onRefreshProjects, onNotify }) {
  const [jobs, setJobs] = useState([])
  const [activeByModule, setActiveByModule] = useState({})
  const [overallPercent, setOverallPercent] = useState(0)
  const [diskFreeGb, setDiskFreeGb] = useState(null)
  const [diskLow, setDiskLow] = useState(false)

  const prevStatusRef = useRef(new Map())
  const initializedRef = useRef(false)
  const activeCountRef = useRef(0)

  const fetchJobs = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/system/jobs`)
      if (!res.ok) return
      const data = await res.json()
      const list = Array.isArray(data.jobs) ? data.jobs : []

      // Detect newly completed or failed jobs across ANY tool even after navigating away
      let shouldRefreshTree = false
      const prevMap = prevStatusRef.current
      if (initializedRef.current) {
        for (const j of list) {
          const prevStatus = prevMap.get(j.job_id)
          if (prevStatus && prevStatus !== j.status) {
            if (j.status === 'completed') {
              shouldRefreshTree = true
              onNotify?.(`${j.module_label}: Completed "${j.title}"`, 'success')
            } else if (j.status === 'error') {
              onNotify?.(`${j.module_label} failed: ${j.error || j.title}`, 'error')
            }
          }
        }
      }
      const nextMap = new Map()
      for (const j of list) nextMap.set(j.job_id, j.status)
      prevStatusRef.current = nextMap
      initializedRef.current = true

      activeCountRef.current = Number(data.active_count || 0)
      setJobs(list)
      setActiveByModule(data.active_by_module || {})
      setOverallPercent(Number(data.overall_percent || 0))
      setDiskFreeGb(data.disk_free_gb ?? null)
      setDiskLow(Boolean(data.disk_low))

      if (shouldRefreshTree) {
        onRefreshProjects?.()
      }
    } catch {
      // Ignore transient offline errors during restart
    }
  }, [onNotify, onRefreshProjects])

  useEffect(() => {
    let alive = true
    let timer = null

    const schedule = () => {
      if (!alive) return
      const delay = activeCountRef.current > 0 ? FAST_POLL_MS : IDLE_POLL_MS
      timer = setTimeout(async () => {
        if (!alive) return
        if (document.visibilityState === 'visible') {
          await fetchJobs()
        }
        schedule()
      }, delay)
    }

    fetchJobs().then(schedule)
    const onVis = () => {
      if (document.visibilityState === 'visible') fetchJobs()
    }
    document.addEventListener('visibilitychange', onVis)

    return () => {
      alive = false
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [fetchJobs])

  const cancelJob = useCallback(
    async (jobId) => {
      try {
        const res = await fetch(`${API_URL}/api/system/jobs/${encodeURIComponent(jobId)}/cancel`, {
          method: 'POST',
        })
        if (res.ok) {
          onNotify?.('Cancelled background task', 'info')
          await fetchJobs()
        }
      } catch {
        // Ignore
      }
    },
    [fetchJobs, onNotify]
  )

  const clearFinished = useCallback(async () => {
    try {
      await fetch(`${API_URL}/api/system/jobs/clear`, { method: 'DELETE' })
      await fetchJobs()
    } catch {
      // Ignore
    }
  }, [fetchJobs])

  const activeJobs = useMemo(() => jobs.filter((j) => j.active), [jobs])
  const finishedJobs = useMemo(() => jobs.filter((j) => !j.active), [jobs])

  return {
    jobs,
    activeJobs,
    finishedJobs,
    activeCount: activeJobs.length,
    overallPercent,
    activeByModule,
    diskFreeGb,
    diskLow,
    cancelJob,
    clearFinished,
    refreshJobs: fetchJobs,
  }
}
