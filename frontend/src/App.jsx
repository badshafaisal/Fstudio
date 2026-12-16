import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, RotateCw } from 'lucide-react'
import { API_URL } from './api/client.js'
import { useTheme } from './hooks/useTheme.js'
import { useStoredToggle } from './hooks/useStoredToggle.js'
import { triggerFullAppRestart } from './core/appRestart.js'
import RestartOverlay from './core/RestartOverlay.jsx'
import { useModuleRegistry } from './core/moduleRuntime.jsx'
import ModuleSlot from './core/ModuleSlot.jsx'
import { AppShell, StatusBar, TopHeader } from './components/layout'
import { Button, ConfirmDialog, Modal, Toast } from './components/ui'
import ToolsSidebar from './features/tools/ToolsSidebar.jsx'
import ProjectHub from './features/projects/ProjectHub.jsx'
import ProjectWorkspace from './features/projects/ProjectWorkspace.jsx'
import SettingsModal from './features/settings/SettingsModal.jsx'
import StudioManagerModal from './features/manager/StudioManagerModal.jsx'

function getProjectFromUrl() {
  try {
    return new URLSearchParams(window.location.search).get('project') || ''
  } catch {
    return ''
  }
}

function setProjectInUrl(projectPath, replace = false) {
  try {
    const url = new URL(window.location.href)
    if (projectPath) url.searchParams.set('project', projectPath)
    else url.searchParams.delete('project')
    const nextUrl = `${url.pathname}${url.search}${url.hash}`
    if (replace) window.history.replaceState({ project: projectPath }, '', nextUrl)
    else window.history.pushState({ project: projectPath }, '', nextUrl)
  } catch {
    // Ignore history errors
  }
}

function findFileInNodes(nodes = [], targetPath) {
  if (!targetPath) return null
  for (const node of nodes) {
    if (node.type === 'file' && node.path === targetPath) return node
    if (node.type === 'folder' && node.children?.length) {
      const found = findFileInNodes(node.children, targetPath)
      if (found) return found
    }
  }
  return null
}

export default function App() {
  const { theme, setTheme } = useTheme()
  const {
    installedModules,
    globalModalModules,
    rightDrawerModule,
    headerActions,
    getModule,
    restartRequired,
    loading: modulesLoading,
    refreshModules,
  } = useModuleRegistry()

  const initialProject = getProjectFromUrl()
  const [health, setHealth] = useState(null)
  const [updateInfo, setUpdateInfo] = useState(null)
  const [updating, setUpdating] = useState(false)
  const [updateDialog, setUpdateDialog] = useState(null)
  const [toasts, setToasts] = useState([])

  const [tree, setTree] = useState([])
  const [treeLoaded, setTreeLoaded] = useState(false)
  const [projectsRoot, setProjectsRoot] = useState({ name: 'Fstudio_Projects', path: '' })
  const [activeProjectPath, setActiveProjectPath] = useState(initialProject)
  const [activeFolder, setActiveFolder] = useState(() => {
    if (!initialProject) return ''
    try {
      const saved = sessionStorage.getItem(`fstudio:folder:${initialProject}`)
      if (saved && (saved === initialProject || saved.startsWith(`${initialProject}/`))) {
        return saved
      }
    } catch {
      // Ignore
    }
    return initialProject
  })
  const [selectedFile, setSelectedFile] = useState(null)
  const [activeTool, setActiveTool] = useState('media_bin')
  const [droppedFile, setDroppedFile] = useState(null)

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [managerTab, setManagerTab] = useState('')
  const [restartConfirm, setRestartConfirm] = useState(null) // null | { reason, activeJobs }
  const [restartState, setRestartState] = useState(null) // null | { phase, message }
  const [openModalModuleId, setOpenModalModuleId] = useState(null)
  const [activeJobsByModule, setActiveJobsByModule] = useState({})
  const [settingsVersion, setSettingsVersion] = useState(0)

  const [rightDrawerOpen, setRightDrawerOpen] = useStoredToggle('fstudio:right-drawer-open:v1', false)
  const [mediaDrawerOpen, setMediaDrawerOpen] = useStoredToggle('fstudio:media-drawer-open:v1', false)
  const restoredFileRef = useRef(false)

  // If the currently open tool/modal was uninstalled or disabled, fall back safely to Media Bin
  useEffect(() => {
    if (modulesLoading) return
    if (activeTool !== 'media_bin' && !getModule(activeTool)) {
      setActiveTool('media_bin')
    }
    if (openModalModuleId && !getModule(openModalModuleId)) {
      setOpenModalModuleId(null)
    }
    const activeIds = new Set(installedModules.map((m) => m.id))
    setActiveJobsByModule((prev) => {
      const keys = Object.keys(prev)
      if (keys.every((k) => activeIds.has(k))) return prev
      const next = {}
      for (const k of keys) if (activeIds.has(k)) next[k] = prev[k]
      return next
    })
  }, [modulesLoading, activeTool, openModalModuleId, installedModules, getModule])

  const reportModuleJobs = useCallback((moduleId, info) => {
    setActiveJobsByModule((prev) => {
      const count = typeof info === 'number' ? info : Number(info?.count || 0)
      const percent = typeof info === 'object' ? Number(info?.percent || 0) : 0
      const cur = prev[moduleId]
      if (cur && cur.count === count && cur.percent === percent) return prev
      return { ...prev, [moduleId]: { count, percent } }
    })
  }, [])

  const totalActiveJobs = useMemo(
    () => Object.values(activeJobsByModule).reduce((sum, v) => sum + (v?.count || 0), 0),
    [activeJobsByModule]
  )

  const handleSelectTool = useCallback(
    (toolId) => {
      if (toolId === 'media_bin') {
        setActiveTool('media_bin')
        return
      }
      const mod = getModule(toolId)
      if (!mod) {
        setManagerTab('modules')
        return
      }
      if (mod.ui_slots?.sidebar?.mode === 'drawer' || (mod.ui_slots?.right_drawer && !mod.ui_slots?.deck)) {
        setRightDrawerOpen((prev) => !prev)
        return
      }
      if (mod.ui_slots?.global_modal && !mod.ui_slots?.deck) {
        setOpenModalModuleId(mod.id)
        return
      }
      setActiveTool(toolId)
    },
    [getModule]
  )

  const handleHeaderAction = useCallback((action) => {
    const mod = action.module
    if (!mod) return
    if (mod.ui_slots?.right_drawer && !mod.ui_slots?.global_modal) {
      setRightDrawerOpen((o) => !o)
    } else if (mod.ui_slots?.global_modal) {
      setOpenModalModuleId(mod.id)
    } else {
      setActiveTool(mod.id)
    }
  }, [])

  const notify = useCallback((message, kind = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setToasts((prev) => [...prev, { id, message, kind }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 4000)
  }, [])

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const topLevelProjects = useMemo(
    () => tree.filter((item) => item.type === 'folder'),
    [tree]
  )

  const currentProject = useMemo(
    () =>
      activeProjectPath
        ? topLevelProjects.find((item) => item.path === activeProjectPath) || null
        : null,
    [activeProjectPath, topLevelProjects]
  )

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/projects/tree`)
      if (res.ok) {
        const data = await res.json()
        setTree(data.items || [])
        setProjectsRoot({
          name: data.root_name || 'Fstudio_Projects',
          path: data.root || '',
        })
        setTreeLoaded(true)
      }
    } catch {
      // Backend might still be booting
    }
  }, [])

  const loadStatus = useCallback(() => {
    fetch(`${API_URL}/api/system/health`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data && setHealth(data))
      .catch(() => {})

    fetch(`${API_URL}/api/system/update-status`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data && setUpdateInfo(data))
      .catch(() => {})
  }, [])

  useEffect(() => {
    loadStatus()
    loadProjects()
  }, [loadStatus, loadProjects])

  useEffect(() => {
    if (!activeProjectPath) return
    try {
      if (activeFolder) {
        sessionStorage.setItem(`fstudio:folder:${activeProjectPath}`, activeFolder)
      }
      if (selectedFile?.path && selectedFile.source !== 'inbox') {
        sessionStorage.setItem(`fstudio:file:${activeProjectPath}`, selectedFile.path)
      } else if (restoredFileRef.current && !selectedFile) {
        sessionStorage.removeItem(`fstudio:file:${activeProjectPath}`)
      }
    } catch {
      // Ignore
    }
  }, [activeProjectPath, activeFolder, selectedFile])

  useEffect(() => {
    if (!treeLoaded || !currentProject || restoredFileRef.current) return
    restoredFileRef.current = true
    try {
      const savedFilePath = sessionStorage.getItem(`fstudio:file:${currentProject.path}`)
      if (savedFilePath) {
        const match = findFileInNodes(currentProject.children, savedFilePath)
        if (match) setSelectedFile(match)
      }
    } catch {
      // Ignore
    }
  }, [treeLoaded, currentProject])

  useEffect(() => {
    const onPopState = () => {
      const nextProject = getProjectFromUrl()
      setActiveProjectPath(nextProject)
      setActiveFolder(nextProject)
      setSelectedFile(null)
      setActiveTool('media_bin')
      restoredFileRef.current = false
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    if (treeLoaded && activeProjectPath && !currentProject) {
      setActiveProjectPath('')
      setActiveFolder('')
      setSelectedFile(null)
      setProjectInUrl('', true)
    }
  }, [treeLoaded, activeProjectPath, currentProject])

  const handleOpenProject = useCallback((projectPath) => {
    setActiveProjectPath(projectPath)
    setActiveFolder(projectPath)
    setSelectedFile(null)
    setActiveTool('media_bin')
    setDroppedFile(null)
    restoredFileRef.current = true
    setProjectInUrl(projectPath)
  }, [])

  const handleBackToHub = useCallback(() => {
    setActiveProjectPath('')
    setActiveFolder('')
    setSelectedFile(null)
    setActiveTool('media_bin')
    setDroppedFile(null)
    restoredFileRef.current = true
    setProjectInUrl('')
  }, [])

  const executeRestart = useCallback(
    async (reason = 'user') => {
      if (restartState) return
      setRestartConfirm(null)
      setManagerTab('')
      setUpdateDialog(null)
      setRestartState({ phase: 'restarting', message: 'Requesting full restart...' })
      try {
        const result = await triggerFullAppRestart({
          reason,
          prevBootId: health?.boot_id || '',
          onStatus: (message) => setRestartState({ phase: 'restarting', message }),
        })
        if (result?.timedOut) {
          setRestartState({
            phase: 'timeout',
            message: 'Restart is taking longer than expected. Check your terminal or reload manually.',
          })
        }
      } catch (err) {
        setRestartState(null)
        notify(err.message || 'Could not restart Fstudio.', 'error')
      }
    },
    [restartState, health?.boot_id, notify]
  )

  const handleRestartApp = useCallback(
    (reason = 'user', { skipConfirm = false } = {}) => {
      if (restartState) return
      if (!skipConfirm && (totalActiveJobs > 0 || reason === 'sidebar' || reason === 'manager')) {
        setRestartConfirm({ reason, activeJobs: totalActiveJobs })
        return
      }
      executeRestart(reason)
    },
    [restartState, totalActiveJobs, executeRestart]
  )

  const handleUpdate = async () => {
    setUpdating(true)
    try {
      const res = await fetch(`${API_URL}/api/system/update`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || `Update failed (${res.status})`)

      if (data.updated) {
        const syncedText =
          Array.isArray(data.synced) && data.synced.length > 0
            ? ` Synced: ${data.synced.join(', ')}.`
            : ''
        setUpdateDialog({
          kind: 'done',
          title: 'Update Done',
          restartRequired: Boolean(data.restart_required),
          message: `Fstudio has been updated successfully.${syncedText}${
            data.restart_required ? ' Restart is recommended to load updated backend code.' : ''
          }`,
        })
      } else {
        setUpdateDialog({
          kind: 'up-to-date',
          title: 'Up to Date',
          message: 'You are already running the latest version.',
        })
      }

      loadStatus()
      loadProjects()
      refreshModules()
    } catch (err) {
      setUpdateDialog({
        kind: 'error',
        title: 'Update Failed',
        message: err.message || 'Could not complete the update.',
      })
    } finally {
      setUpdating(false)
    }
  }

  const hasActiveDeck = Boolean(
    currentProject && activeTool !== 'media_bin' && getModule(activeTool)?.ui_slots?.deck
  )

  return (
    <>
      <AppShell
        header={
          <TopHeader
            currentProject={currentProject}
            activeFolder={activeFolder}
            selectedFile={selectedFile}
            projectsRoot={projectsRoot}
            headerActions={headerActions}
            activeJobsByModule={activeJobsByModule}
            showFoldersToggle={hasActiveDeck}
            mediaDrawerOpen={mediaDrawerOpen}
            onToggleMediaDrawer={() => setMediaDrawerOpen((o) => !o)}
            rightDrawerOpen={Boolean(rightDrawerModule && rightDrawerOpen)}
            onHeaderAction={handleHeaderAction}
            health={health}
            theme={theme}
            onChangeTheme={setTheme}
            onBackToHub={handleBackToHub}
          />
        }
        sidebar={
          <ToolsSidebar
            currentProject={currentProject}
            projectsCount={topLevelProjects.length}
            projectsRoot={projectsRoot}
            activeTool={activeTool}
            rightDrawerOpen={Boolean(rightDrawerModule && rightDrawerOpen)}
            rightDrawerModuleId={rightDrawerModule?.id || ''}
            onSelectTool={handleSelectTool}
            onBackToHub={handleBackToHub}
            updateInfo={updateInfo}
            updating={updating}
            onUpdate={handleUpdate}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenManager={(tab = 'modules') => setManagerTab(typeof tab === 'string' ? tab : 'modules')}
            onRestartApp={handleRestartApp}
            restartRequired={restartRequired}
          />
        }
        footer={
          <StatusBar
            currentProject={currentProject}
            activeFolder={activeFolder}
            projectsRoot={projectsRoot}
            activeJobCount={totalActiveJobs}
            health={health} onOpenAbout={() => setManagerTab('about')}
          />
        }
      >
        {!treeLoaded && activeProjectPath ? (
          <main className="flex-1 p-6 flex items-center justify-center">
            <p className="text-xs text-ink-muted">Loading project...</p>
          </main>
        ) : currentProject ? (
          <ProjectWorkspace
            currentProject={currentProject}
            projects={topLevelProjects}
            projectsRoot={projectsRoot}
            activeFolder={activeFolder}
            setActiveFolder={setActiveFolder}
            selectedFile={selectedFile}
            setSelectedFile={setSelectedFile}
            activeTool={activeTool}
            onSelectTool={handleSelectTool}
            mediaDrawerOpen={mediaDrawerOpen}
            onCloseMediaDrawer={() => setMediaDrawerOpen(false)}
            rightDrawerOpen={rightDrawerOpen}
            onCloseRightDrawer={() => setRightDrawerOpen(false)}
            settingsVersion={settingsVersion}
            droppedFile={droppedFile}
            onDropFile={setDroppedFile}
            onRefreshProjects={loadProjects}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenManager={(tab = 'modules') => setManagerTab(typeof tab === 'string' ? tab : 'modules')}
            onReportJobs={reportModuleJobs}
            onNotify={notify}
          />
        ) : (
          <ProjectHub
            projects={topLevelProjects}
            projectsRoot={projectsRoot}
            onOpenProject={handleOpenProject}
            onRefresh={loadProjects}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
      </AppShell>

      {/* Dynamically Mounted Global Module Modals (e.g. URL Downloader) */}
      {globalModalModules.map((mod) => (
        <div
          key={mod.id}
          className={openModalModuleId === mod.id ? 'fixed bottom-4 right-4 z-50 max-w-sm' : ''}
        >
          <ModuleSlot
            module={mod}
            exportName={mod.ui_slots?.global_modal}
            compact={openModalModuleId !== mod.id}
            props={{
              open: openModalModuleId === mod.id,
              onClose: () => setOpenModalModuleId(null),
              currentProject,
              projects: topLevelProjects,
              projectsRootName: projectsRoot.name,
              onRefreshProjects: loadProjects,
              onNotify: notify,
              onReportJobs: (info) => reportModuleJobs(mod.id, info),
            }}
          />
        </div>
      ))}

      {/* Studio Manager (Install Tools, Model Manager, Storage & Runtime) */}
      <StudioManagerModal
        open={Boolean(managerTab)} initialTab={managerTab || 'modules'}
        onClose={() => { setManagerTab(''); setSettingsVersion((v) => v + 1) }}
        onModulesChanged={() => {
          refreshModules()
          loadStatus()
        }}
        onRestartApp={handleRestartApp}
        onNotify={notify}
      />

      {/* Preferences & Appearance Modal */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onChangeTheme={setTheme}
        onSaved={(updatedPrefs) => {
          setSettingsVersion((v) => v + 1)
          const projectsDirChanged =
            updatedPrefs?.projects_dir &&
            projectsRoot.path &&
            updatedPrefs.projects_dir !== projectsRoot.path
          if (projectsDirChanged) {
            setActiveProjectPath('')
            setActiveFolder('')
            setSelectedFile(null)
            setProjectInUrl('', true)
          }
          loadProjects()
          notify('Preferences saved', 'success')
        }}
      />

      {/* Update Status Popup */}
      <Modal
        open={Boolean(updateDialog)}
        onClose={() => setUpdateDialog(null)}
        title={updateDialog?.title || ''}
        icon={updateDialog?.kind === 'error' ? AlertCircle : CheckCircle2}
        iconClassName={updateDialog?.kind === 'error' ? 'text-danger' : 'text-accent'}
        maxWidth="max-w-xs"
      >
        {updateDialog && (
          <div className="p-4 space-y-3">
            <p className="text-xs text-ink-2 leading-relaxed">{updateDialog.message}</p>
            <div className="flex justify-end gap-2 pt-1">
              {updateDialog.restartRequired ? (
                <>
                  <Button variant="ghost" size="md" onClick={() => setUpdateDialog(null)}>
                    Later
                  </Button>
                  <Button
                    variant="primary"
                    size="md"
                    icon={RotateCw}
                    onClick={() => handleRestartApp('update', { skipConfirm: true })}
                  >
                    Restart Now
                  </Button>
                </>
              ) : (
                <Button variant="secondary" size="md" onClick={() => setUpdateDialog(null)}>
                  OK
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(restartConfirm)}
        onClose={() => setRestartConfirm(null)}
        onConfirm={() => executeRestart(restartConfirm?.reason || 'user')}
        tone={restartConfirm?.activeJobs > 0 ? 'warning' : 'accent'}
        icon={restartConfirm?.activeJobs > 0 ? undefined : RotateCw}
        title={restartConfirm?.activeJobs > 0 ? 'Background Jobs Running' : 'Restart Fstudio?'}
        message={
          restartConfirm?.activeJobs > 0
            ? `${restartConfirm.activeJobs} background job${restartConfirm.activeJobs === 1 ? ' is' : 's are'} still running. Restarting now will interrupt them.`
            : 'Backend, frontend, and the terminal launcher will restart and reload this page automatically.'
        }
        confirmLabel={restartConfirm?.activeJobs > 0 ? 'Restart Anyway' : 'Restart'}
        cancelLabel="Cancel"
        confirmIcon={RotateCw}
      />

      <RestartOverlay state={restartState} onDismiss={() => setRestartState(null)} />
      <Toast toasts={toasts} onDismiss={dismissToast} />
    </>
  )
}
