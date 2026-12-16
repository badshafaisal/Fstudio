import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { API_URL, apiFetch } from '../../api/client.js'

const ACTIVE_JOB_STATES = new Set([
  'queued',
  'running',
  'downloading',
  'installing',
  'migrating',
  'extracting',
])

export function useStudioManager({ open, onModulesChanged, onNotify }) {
  const [modulesData, setModulesData] = useState(null)
  const [modelsData, setModelsData] = useState(null)
  const [storageData, setStorageData] = useState(null)
  const [coreUpdate, setCoreUpdate] = useState(null)
  const [coreRestartNeeded, setCoreRestartNeeded] = useState(false)
  const [jobs, setJobs] = useState([])
  const [loading, setLoading] = useState(false)
  const [busyAction, setBusyAction] = useState('')
  const [error, setError] = useState('')
  const prevDoneRef = useRef(new Set())
  const syncedCatalogOnceRef = useRef(false)

  const loadModules = useCallback(async () => {
    const data = await apiFetch('/api/manager/modules')
    setModulesData(data)
    return data
  }, [])

  const loadModels = useCallback(async () => {
    const data = await apiFetch('/api/manager/models')
    setModelsData(data)
    return data
  }, [])

  const loadStorage = useCallback(async () => {
    const data = await apiFetch('/api/manager/storage')
    setStorageData(data)
    return data
  }, [])

  const loadCoreUpdate = useCallback(async () => {
    try {
      const data = await apiFetch('/api/system/update-status')
      setCoreUpdate(data)
      return data
    } catch {
      return null
    }
  }, [])

  const loadJobs = useCallback(async () => {
    const data = await apiFetch('/api/manager/jobs')
    const list = data.jobs || []
    setJobs(list)
    let modulesTouched = false
    let modelsTouched = false
    for (const j of list) {
      if (j.status === 'completed' && !prevDoneRef.current.has(j.job_id)) {
        prevDoneRef.current.add(j.job_id)
        if (j.kind === 'module_install' || j.kind === 'module_uninstall') {
          modulesTouched = true
          onNotify?.(j.detail || `${j.title} finished`, 'success')
        } else {
          modelsTouched = true
          onNotify?.(j.detail || `${j.title} finished`, 'success')
        }
      } else if (j.status === 'error' && !prevDoneRef.current.has(j.job_id)) {
        prevDoneRef.current.add(j.job_id)
        if (j.kind === 'module_install' || j.kind === 'module_uninstall') {
          modulesTouched = true
        }
        onNotify?.(j.error || `${j.title} failed`, 'error')
      }
    }
    if (modulesTouched) {
      Promise.all([loadModules(), loadModels(), loadStorage()]).catch(() => {})
      onModulesChanged?.()
    } else if (modelsTouched) {
      Promise.all([loadModels(), loadStorage()]).catch(() => {})
    }
    return list
  }, [loadModules, loadModels, loadStorage, onModulesChanged, onNotify])

  const refreshAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [, , , jobRes] = await Promise.all([
        loadModules(),
        loadModels(),
        loadStorage(),
        apiFetch('/api/manager/jobs'),
        loadCoreUpdate(),
      ])
      const list = jobRes.jobs || []
      for (const j of list) {
        if (j.status === 'completed' || j.status === 'error') prevDoneRef.current.add(j.job_id)
      }
      setJobs(list)
    } catch (err) {
      setError(err.message || 'Failed to load Studio Manager data.')
    } finally {
      setLoading(false)
    }
  }, [loadModules, loadModels, loadStorage, loadCoreUpdate])

  useEffect(() => {
    if (!open) return
    refreshAll()
    if (!syncedCatalogOnceRef.current) {
      syncedCatalogOnceRef.current = true
      apiFetch('/api/manager/modules/refresh-catalog', { method: 'POST' })
        .then(() => loadModules())
        .catch(() => {})
    }
  }, [open, refreshAll, loadModules])

  const activeJobs = useMemo(
    () => jobs.filter((j) => ACTIVE_JOB_STATES.has(j.status)),
    [jobs]
  )

  // Poll jobs every 1s only while Studio Manager is open and at least one job is active
  useEffect(() => {
    if (!open || activeJobs.length === 0) return
    const timer = setInterval(() => {
      loadJobs().catch(() => {})
    }, 1000)
    return () => clearInterval(timer)
  }, [open, activeJobs.length, loadJobs])

  const runAction = useCallback(
    async (key, fn, successMsg = '') => {
      setBusyAction(key)
      setError('')
      try {
        const res = await fn()
        if (successMsg) onNotify?.(successMsg, 'success')
        return res
      } catch (err) {
        const msg = err.message || 'Operation failed'
        setError(msg)
        onNotify?.(msg, 'error')
        throw err
      } finally {
        setBusyAction('')
      }
    },
    [onNotify]
  )

  const installModule = useCallback(
    (payload) =>
      runAction(`install:${payload.module_id}`, async () => {
        const job = await apiFetch('/api/manager/modules/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        await loadJobs()
        return job
      }),
    [runAction, loadJobs]
  )

  const uploadModuleZip = useCallback(
    (file) =>
      runAction('upload_module', async () => {
        const form = new FormData()
        form.append('file', file)
        const res = await fetch(`${API_URL}/api/manager/modules/install-upload`, {
          method: 'POST',
          body: form,
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.detail || `Upload failed (${res.status})`)
        await loadJobs()
        return data
      }),
    [runAction, loadJobs]
  )

  const uninstallModule = useCallback(
    (payload) =>
      runAction(`uninstall:${payload.module_id}`, async () => {
        const job = await apiFetch('/api/manager/modules/uninstall', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        await loadJobs()
        return job
      }),
    [runAction, loadJobs]
  )

  const toggleModule = useCallback(
    (module_id, enabled) =>
      runAction(`toggle:${module_id}`, async () => {
        try {
          await apiFetch('/api/manager/modules/toggle', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ module_id, enabled }),
          })
        } finally {
          await loadModules().catch(() => {})
          onModulesChanged?.()
        }
      }),
    [runAction, loadModules, onModulesChanged]
  )

  const refreshCatalog = useCallback(
    () =>
      runAction(
        'refresh_catalog',
        async () => {
          const res = await apiFetch('/api/manager/modules/refresh-catalog', { method: 'POST' })
          await loadModules()
          return res
        },
        'Module catalog refreshed'
      ),
    [runAction, loadModules]
  )

  const checkAllUpdates = useCallback(
    () =>
      runAction(
        'check_updates',
        async () => {
          await Promise.all([
            loadCoreUpdate(),
            apiFetch('/api/manager/modules/refresh-catalog', { method: 'POST' }).catch(() => null),
          ])
          await loadModules()
          onModulesChanged?.()
        },
        'Checked for Core & tool updates'
      ),
    [runAction, loadCoreUpdate, loadModules, onModulesChanged]
  )

  const applyCoreUpdate = useCallback(
    () =>
      runAction('core_update', async () => {
        const res = await apiFetch('/api/system/update', { method: 'POST' })
        if (res.restart_required) setCoreRestartNeeded(true)
        await Promise.all([loadCoreUpdate(), loadModules()])
        onModulesChanged?.()
        onNotify?.(res.message || (res.updated ? 'Core updated!' : 'Already up to date.'), 'success')
        return res
      }),
    [runAction, loadCoreUpdate, loadModules, onModulesChanged, onNotify]
  )

  const updateAllModules = useCallback(
    (force = false) =>
      runAction('update_all', async () => {
        const res = await apiFetch('/api/manager/modules/update-all', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ force }),
        })
        await loadJobs()
        const q = res.queued?.length || 0
        const s = res.skipped?.length || 0
        if (q > 0) onNotify?.(`Queued ${q} tool update${q === 1 ? '' : 's'}${s ? ` (${s} skipped)` : ''}`, 'info')
        else if (s > 0) onNotify?.(res.skipped[0]?.reason || 'No compatible updates queued', 'warning')
        return res
      }),
    [runAction, loadJobs, onNotify]
  )

  const installModel = useCallback(
    (model_id, opts = {}) =>
      runAction(`model_install:${model_id}`, async () => {
        const job = await apiFetch('/api/manager/models/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model_id, ...opts }),
        })
        await loadJobs()
        return job
      }),
    [runAction, loadJobs]
  )

  const importExternalModel = useCallback(
    (payload) =>
      runAction('model_import', async () => {
        const job = await apiFetch('/api/manager/models/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        await loadJobs()
        return job
      }),
    [runAction, loadJobs]
  )

  const deleteModel = useCallback(
    (category, folder_name) =>
      runAction(
        `model_del:${category}/${folder_name}`,
        async () => {
          const res = await apiFetch('/api/manager/models/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ category, folder_name }),
          })
          await Promise.all([loadModels(), loadStorage()])
          return res
        },
        `Deleted ${folder_name}`
      ),
    [runAction, loadModels, loadStorage]
  )

  const migrateLegacyModels = useCallback(
    () =>
      runAction('migrate_legacy', async () => {
        const res = await apiFetch('/api/manager/models/migrate-legacy', { method: 'POST' })
        await loadJobs()
        return res
      }),
    [runAction, loadJobs]
  )

  const setModelsDirectory = useCallback(
    (path) =>
      runAction(
        'set_models_dir',
        async () => {
          const res = await apiFetch('/api/manager/models/directory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path }),
          })
          await Promise.all([loadModels(), loadStorage()])
          return res
        },
        'Models folder updated'
      ),
    [runAction, loadModels, loadStorage]
  )

  const openFolder = useCallback(
    (scope, category = '', folder_name = '') =>
      runAction(`open:${scope}`, () =>
        apiFetch('/api/manager/open-folder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scope, category, folder_name }),
        })
      ),
    [runAction]
  )

  const clearCaches = useCallback(
    (targets) =>
      runAction(
        'clear_cache',
        async () => {
          const res = await apiFetch('/api/manager/storage/clear', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targets }),
          })
          await Promise.all([loadStorage(), loadModels()])
          return res
        },
        'Selected caches cleared'
      ),
    [runAction, loadStorage, loadModels]
  )

  const cancelJob = useCallback(
    async (job_id) => {
      await apiFetch(`/api/manager/jobs/cancel/${encodeURIComponent(job_id)}`, { method: 'POST' })
      await loadJobs()
    },
    [loadJobs]
  )

  const clearJobs = useCallback(async () => {
    await apiFetch('/api/manager/jobs/clear', { method: 'DELETE' })
    await loadJobs()
  }, [loadJobs])

  const restartBackend = useCallback(
    () =>
      runAction('restart', async () => {
        await apiFetch('/api/manager/restart', { method: 'POST' })
        onNotify?.('Restarting Fstudio backend...', 'info')
        setTimeout(() => window.location.reload(), 2500)
      }),
    [runAction, onNotify]
  )

  return {
    modulesData,
    modelsData,
    storageData,
    coreUpdate,
    coreRestartNeeded,
    jobs,
    activeJobs,
    loading,
    busyAction,
    error,
    setError,
    refreshAll,
    loadModels,
    installModule,
    uploadModuleZip,
    uninstallModule,
    toggleModule,
    refreshCatalog,
    checkAllUpdates,
    applyCoreUpdate,
    updateAllModules,
    installModel,
    importExternalModel,
    deleteModel,
    migrateLegacyModels,
    setModelsDirectory,
    openFolder,
    clearCaches,
    cancelJob,
    clearJobs,
    restartBackend,
  }
}
