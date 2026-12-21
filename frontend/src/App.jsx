import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { API_URL } from './api/client.js'
import { useTheme } from './hooks/useTheme.js'
import { useStoredToggle } from './hooks/useStoredToggle.js'
import { useGlobalJobs } from './hooks/useGlobalJobs.js'
import { triggerFullAppRestart } from './core/appRestart.js'
import RestartOverlay from './core/RestartOverlay.jsx'
import {
  RestartConfirmModal,
  UpdateStatusModal,
  findFileInNodes,
  getProjectFromUrl,
  runCoreUpdateRequest,
  setProjectInUrl,
} from './core/AppDialogs.jsx'
import { useModuleRegistry } from './core/moduleRuntime.jsx'
import ModuleSlot from './core/ModuleSlot.jsx'
import { AppShell, GlobalJobsBar, StatusBar, TopHeader } from './components/layout'
import { Toast } from './components/ui'
import ToolsSidebar from './features/tools/ToolsSidebar.jsx'
import StudioDashboard from './features/analytics/StudioDashboard.jsx'
import { useScreenTimeTracker } from './features/analytics/useScreenTimeTracker.js'
import ProjectHub from './features/projects/ProjectHub.jsx'
import ProjectWorkspace from './features/projects/ProjectWorkspace.jsx'
import SettingsModal from './features/settings/SettingsModal.jsx'
import StudioManagerModal from './features/manager/StudioManagerModal.jsx'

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
  const [projectsRoot, setProjectsRoot] = useState({ name: 'Fstudio_Projects', path: '', cloudMounts: [] })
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
  const [hubView, setHubView] = useState('projects')
  const [droppedFile, setDroppedFile] = useState(null)

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [managerTab, setManagerTab] = useState('')
  const [restartConfirm, setRestartConfirm] = useState(null) // null | { reason, activeJobs }
  const [restartState, setRestartState] = useState(null) // null | { phase, message }
  const [openModalModuleId, setOpenModalModuleId] = useState(null)
  const [activeJobsByModule, setActiveJobsByModule] = useState({})
  const [jobsDrawerOpen, setJobsDrawerOpen] = useState(false)
  const [settingsVersion, setSettingsVersion] = useState(0)

  const [rightDrawerOpen, setRightDrawerOpen] = useStoredToggle('fstudio:right-drawer-open:v1', false)
  const [mediaDrawerOpen, setMediaDrawerOpen] = useStoredToggle('fstudio:media-drawer-open:v1', false)
  const restoredFileRef = useRef(false)

  // If the currently open tool/modal was uninstalled or disabled, fall back safely to Media Bin
  useEffect(() => {
    if (modulesLoading) return
    if (activeTool !== 'media_bin' && activeTool !== 'project_dashboard' && !getModule(activeTool)) {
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
      if (toolId === 'media_bin' || toolId === 'project_dashboard') {
        setActiveTool(toolId)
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
          cloudMounts: data.cloud_mounts || [],
        })
        setTreeLoaded(true)
      }
    } catch {
      // Backend might still be booting
    }
  }, [])

  const globalJobs = useGlobalJobs({ onRefreshProjects: loadProjects, onNotify: notify })

  useScreenTimeTracker({
    projectPath: currentProject?.path || '',
    toolId: currentProject ? activeTool : hubView === 'dashboard' ? 'dashboard' : 'workspace',
  })

  const mergedActiveByModule = useMemo(
    () => ({ ...activeJobsByModule, ...globalJobs.activeByModule }),
    [activeJobsByModule, globalJobs.activeByModule]
  )

  const handleJumpToJobTool = useCallback(
    (moduleId) => {
      setJobsDrawerOpen(false)
      if (moduleId === 'manager') setManagerTab('models')
      else handleSelectTool(moduleId)
    },
    [handleSelectTool]
  )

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

  const handleOpenProject = useCallback((projectPath, initialTool = 'media_bin', initialFolder = '') => {
    setActiveProjectPath(projectPath)
    setActiveFolder(initialFolder || projectPath)
    setSelectedFile(null)
    setActiveTool(initialTool || 'media_bin')
    setDroppedFile(null)
    restoredFileRef.current = true
    setProjectInUrl(projectPath)
  }, [])

  const handleCompressGlobalFile = useCallback((file) => {
    if (!file?.project_path) return
    setActiveProjectPath(file.project_path)
    setActiveFolder(file.folder_path || file.project_path)
    setSelectedFile(null)
    setDroppedFile({ name: file.name, path: file.path, kind: file.kind, size: file.size_bytes, type: 'file' })
    setActiveTool('video_to_audio')
    restoredFileRef.current = true
    setProjectInUrl(file.project_path)
  }, [])

  const handleBackToHub = useCallback((nextHubView = 'projects') => {
    setActiveProjectPath('')
    setActiveFolder('')
    setSelectedFile(null)
    setActiveTool('media_bin')
    setHubView(typeof nextHubView === 'string' ? nextHubView : 'projects')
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
      const dialog = await runCoreUpdateRequest()
      setUpdateDialog(dialog)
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
    currentProject &&
      activeTool !== 'media_bin' &&
      activeTool !== 'project_dashboard' &&
      getModule(activeTool)?.ui_slots?.deck
  )

  return (
    <>
      <AppShell
        header={
          <TopHeader
            currentProject={currentProject}
            activeFolder={activeFolder}
            activeTool={activeTool}
            hubView={hubView}
            selectedFile={selectedFile}
            projectsRoot={projectsRoot}
            headerActions={headerActions}
            activeJobsByModule={mergedActiveByModule}
            showFoldersToggle={hasActiveDeck}
            mediaDrawerOpen={mediaDrawerOpen}
            onToggleMediaDrawer={() => setMediaDrawerOpen((o) => !o)}
            rightDrawerOpen={Boolean(rightDrawerModule && rightDrawerOpen)}
            onHeaderAction={handleHeaderAction}
            health={health}
            theme={theme}
            onChangeTheme={setTheme}
            onBackToHub={() => handleBackToHub('projects')}
          />
        }
        sidebar={
          <ToolsSidebar
            currentProject={currentProject}
            projectsCount={topLevelProjects.length}
            projectsRoot={projectsRoot}
            hubView={hubView}
            onSelectHubView={setHubView}
            activeTool={activeTool}
            rightDrawerOpen={Boolean(rightDrawerModule && rightDrawerOpen)}
            rightDrawerModuleId={rightDrawerModule?.id || ''}
            onSelectTool={handleSelectTool}
            onBackToHub={() => handleBackToHub('projects')}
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
          <>
            <GlobalJobsBar
              jobs={globalJobs.jobs}
              activeJobs={globalJobs.activeJobs}
              finishedJobs={globalJobs.finishedJobs}
              overallPercent={globalJobs.overallPercent}
              expanded={jobsDrawerOpen}
              onToggleExpand={() => setJobsDrawerOpen((o) => !o)}
              onCancelJob={globalJobs.cancelJob}
              onClearFinished={globalJobs.clearFinished}
              onOpenTool={handleJumpToJobTool}
            />
            <StatusBar
              currentProject={currentProject}
              activeFolder={activeFolder}
              projectsRoot={projectsRoot}
              activeJobCount={Math.max(totalActiveJobs, globalJobs.activeCount)}
              failedJobCount={globalJobs.finishedJobs.filter((j) => j.status === 'error').length}
              totalJobCount={globalJobs.jobs.length}
              overallPercent={globalJobs.overallPercent}
              diskFreeGb={globalJobs.diskFreeGb}
              diskLow={globalJobs.diskLow}
              jobsDrawerOpen={jobsDrawerOpen}
              onToggleJobsDrawer={() => setJobsDrawerOpen((o) => !o)}
              onOpenDashboard={() => (currentProject ? setActiveTool('project_dashboard') : setHubView('dashboard'))}
              health={health}
              onOpenAbout={() => setManagerTab('about')}
            />
          </>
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
        ) : hubView === 'dashboard' ? (
          <StudioDashboard
            canCompress={Boolean(getModule('video_to_audio'))}
            onOpenProject={(path) => handleOpenProject(path, 'media_bin')}
            onInspectProjectStorage={(path) => handleOpenProject(path, 'project_dashboard')}
            onOpenFileInProject={(file) => handleOpenProject(file.project_path, 'media_bin', file.folder_path)}
            onCompressFileInProject={handleCompressGlobalFile}
            onRefreshProjects={loadProjects}
            onOpenManager={(tab = 'storage') => setManagerTab(typeof tab === 'string' ? tab : 'storage')}
            onNotify={notify}
          />
        ) : (
          <ProjectHub
            projects={topLevelProjects}
            projectsRoot={projectsRoot}
            cloudMounts={projectsRoot.cloudMounts || []}
            onOpenProject={(path) => handleOpenProject(path, 'media_bin')}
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

      <UpdateStatusModal
        dialog={updateDialog}
        onClose={() => setUpdateDialog(null)}
        onRestartNow={() => handleRestartApp('update', { skipConfirm: true })}
      />

      <RestartConfirmModal
        restartConfirm={restartConfirm}
        onClose={() => setRestartConfirm(null)}
        onConfirm={() => executeRestart(restartConfirm?.reason || 'user')}
      />

      <RestartOverlay state={restartState} onDismiss={() => setRestartState(null)} />
      <Toast toasts={toasts} onDismiss={dismissToast} />
    </>
  )
}
