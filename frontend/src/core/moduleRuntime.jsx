import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { API_URL, apiFetch } from '../api/client'
import '../sdk/index.js'

// Vite discovers all optional tool bundles dropped into Fstudio/modules/<id>/frontend/index.{js,jsx}.
// Missing or deleted folders are simply absent from this map with zero build/runtime errors.
const DEV_MODULE_GLOB = import.meta.glob('../../../modules/*/frontend/index.{js,jsx}')

const GLOB_LOADERS = new Map()
for (const [key, loader] of Object.entries(DEV_MODULE_GLOB)) {
  const match = key.match(/modules\/([^/]+)\/frontend\/index\.jsx?$/)
  if (match?.[1]) {
    GLOB_LOADERS.set(match[1], loader)
  }
}

const bundleCache = new Map() // moduleId -> { version, promise }

export async function loadModuleBundle(mod) {
  if (!mod?.id) return null
  const cached = bundleCache.get(mod.id)
  if (cached && cached.version === (mod.installed_version || mod.version || '')) {
    return cached.promise
  }

  const run = async () => {
    const devLoader = GLOB_LOADERS.get(mod.id)
    if (devLoader) {
      return await devLoader()
    }
    if (mod.has_prod_bundle) {
      const prodRel = (mod.frontend?.prod_entry || 'frontend/dist/index.mjs').replace(/^frontend\//, '')
      const url = `${API_URL}/api/manager/modules/${encodeURIComponent(mod.id)}/asset/${prodRel}?v=${encodeURIComponent(mod.installed_version || '1')}`
      return await import(/* @vite-ignore */ url)
    }
    const err = new Error('UI bundle was just installed. Reload the browser tab once to activate it.')
    err.needsReload = true
    throw err
  }

  const promise = run().catch((err) => {
    bundleCache.delete(mod.id)
    throw err
  })
  bundleCache.set(mod.id, { version: mod.installed_version || mod.version || '', promise })
  return promise
}

export function clearModuleBundleCache(moduleId) {
  if (moduleId) bundleCache.delete(moduleId)
  else bundleCache.clear()
}

export function useModuleComponent(mod, exportName) {
  const [state, setState] = useState({ status: 'idle', Component: null, error: null, needsReload: false })

  useEffect(() => {
    if (!mod?.id || !exportName) {
      setState({ status: 'idle', Component: null, error: null, needsReload: false })
      return
    }
    let alive = true
    setState((prev) => (prev.status === 'ready' && prev.Component ? prev : { status: 'loading', Component: null, error: null, needsReload: false }))

    loadModuleBundle(mod)
      .then((ns) => {
        if (!alive) return
        const resolved = ns?.[exportName] || ns?.default?.[exportName] || null
        if (!resolved) {
          setState({
            status: 'error',
            Component: null,
            error: new Error(`Module '${mod.id}' does not export '${exportName}'.`),
            needsReload: false,
          })
          return
        }
        setState({ status: 'ready', Component: resolved, error: null, needsReload: false })
      })
      .catch((err) => {
        if (!alive) return
        setState({ status: 'error', Component: null, error: err, needsReload: Boolean(err?.needsReload) })
      })

    return () => {
      alive = false
    }
  }, [mod?.id, mod?.installed_version, mod?.has_prod_bundle, exportName])

  return state
}

const ModuleRegistryContext = createContext(null)

export function ModuleRegistryProvider({ children }) {
  const [overview, setOverview] = useState({
    core_version: '0.3.0',
    modules_dir: '',
    disk_free_bytes: 0,
    disk_total_bytes: 0,
    gpu: { eligible: false, gpu_name: '' },
    restart_required: false,
    modules: [],
  })
  const [loading, setLoading] = useState(true)

  const refreshModules = useCallback(async () => {
    try {
      const data = await apiFetch('/api/manager/modules')
      const activeIds = new Set((data.modules || []).filter((m) => m.installed && m.enabled).map((m) => m.id))
      for (const cachedId of listCachedIds()) {
        if (!activeIds.has(cachedId)) bundleCache.delete(cachedId)
      }
      setOverview(data)
    } catch {
      // Backend might be restarting; keep previous state quietly
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refreshModules()
    // Silently refresh remote module catalog once on startup so update badges appear right away
    apiFetch('/api/manager/modules/refresh-catalog', { method: 'POST' })
      .then(() => refreshModules())
      .catch(() => {})
  }, [refreshModules])

  const value = useMemo(() => {
    const allModules = overview.modules || []
    const installedModules = allModules.filter((m) => m.installed && m.enabled && !m.error)
    const sidebarModules = installedModules.filter((m) => Boolean(m.ui_slots?.sidebar))
    const headerActions = installedModules
      .filter((m) => Boolean(m.ui_slots?.header_action))
      .map((m) => ({ ...m.ui_slots.header_action, moduleId: m.id, module: m }))
      .sort((a, b) => (a.order ?? 100) - (b.order ?? 100))

    const previewActionsFor = (kind) =>
      installedModules.flatMap((m) =>
        (m.ui_slots?.preview_actions || [])
          .filter((a) => !a.kinds || a.kinds.includes(kind))
          .map((a) => ({ ...a, moduleId: m.id, module: m }))
      )

    const settingsModules = installedModules.filter((m) => Boolean(m.ui_slots?.settings_section))
    const rightDrawerModule = installedModules.find((m) => Boolean(m.ui_slots?.right_drawer)) || null
    const globalModalModules = installedModules.filter((m) => Boolean(m.ui_slots?.global_modal))
    const textEditorModule = installedModules.find((m) => Boolean(m.ui_slots?.preview_text_editor)) || null
    const getModule = (id) => installedModules.find((m) => m.id === id) || null

    return {
      overview,
      allModules,
      installedModules,
      sidebarModules,
      headerActions,
      previewActionsFor,
      settingsModules,
      rightDrawerModule,
      globalModalModules,
      textEditorModule,
      getModule,
      moduleUpdateCount: Number(overview.update_count || 0),
      restartRequired: Boolean(overview.restart_required),
      gpu: overview.gpu || { eligible: false },
      coreVersion: overview.core_version || '0.3.0',
      diskFreeBytes: overview.disk_free_bytes || 0,
      loading,
      refreshModules,
    }
  }, [overview, loading, refreshModules])

  return <ModuleRegistryContext.Provider value={value}>{children}</ModuleRegistryContext.Provider>
}

function listCachedIds() {
  return Array.from(bundleCache.keys())
}

export function useModuleRegistry() {
  const ctx = useContext(ModuleRegistryContext)
  if (!ctx) {
    throw new Error('useModuleRegistry must be used inside <ModuleRegistryProvider>')
  }
  return ctx
}
