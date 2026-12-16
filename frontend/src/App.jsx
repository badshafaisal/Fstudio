import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { API_URL } from './api/client.js'
import { useTheme } from './hooks/useTheme.js'
import { AppShell, StatusBar, TopHeader } from './components/layout'
import { Button, Modal, Toast } from './components/ui'
import ToolsSidebar from './features/tools/ToolsSidebar.jsx'
import ProjectHub from './features/projects/ProjectHub.jsx'
import ProjectWorkspace from './features/projects/ProjectWorkspace.jsx'
import SettingsModal from './features/settings/SettingsModal.jsx'
import DownloaderModal from './features/downloader/DownloaderModal.jsx'
import { useDownloader } from './features/downloader/useDownloader.js'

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
    if (projectPath) {
      url.searchParams.set('project', projectPath)
    } else {
      url.searchParams.delete('project')
    }
    const nextUrl = `${url.pathname}${url.search}${url.hash}`
    if (replace) {
      window.history.replaceState({ project: projectPath }, '', nextUrl)
    } else {
      window.history.pushState({ project: projectPath }, '', nextUrl)
    }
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
  const initialProject = getProjectFromUrl()
  const [health, setHealth] = useState(null)
  const [updateInfo, setUpdateInfo] = useState(null)
  const [updating, setUpdating] = useState(false)
  const [updateDialog, setUpdateDialog] = useState(null)
  const [toasts, setToasts] = useState([])

  const [tree, setTree] = useState([])
  const [treeLoaded, setTreeLoaded] = useState(false)
  const [projectsRoot, setProjectsRoot] = useState({ name: 'StudioOS_Projects', path: '' })
  const [activeProjectPath, setActiveProjectPath] = useState(initialProject)
  const [activeFolder, setActiveFolder] = useState(() => {
    if (!initialProject) return ''
    try {
      const saved = sessionStorage.getItem(`studioos:folder:${initialProject}`)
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
  const [downloaderOpen, setDownloaderOpen] = useState(false)
  const [aiChatOpen, setAiChatOpen] = useState(() => {
    try {
      return localStorage.getItem('studioos:ai-drawer-open:v1') === '1'
    } catch {
      return false
    }
  })
  const [inboxVersion, setInboxVersion] = useState(0)
  const [aiSettingsVersion, setAiSettingsVersion] = useState(0)
  const restoredFileRef = useRef(false)

  useEffect(() => {
    try {
      localStorage.setItem('studioos:ai-drawer-open:v1', aiChatOpen ? '1' : '0')
    } catch {
      // Ignore
    }
  }, [aiChatOpen])

  const handleSelectTool = useCallback((toolId) => {
    if (toolId === 'ai_chat') {
      setAiChatOpen((prev) => !prev)
      return
    }
    setActiveTool(toolId)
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
          name: data.root_name || 'StudioOS_Projects',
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

  const {
    jobs: downloadJobs,
    activeJobs: activeDownloadJobs,
    refreshJobs: loadDownloadJobs,
  } = useDownloader({
    onJobCompleted: (job) => {
      loadProjects()
      if (job?.title) {
        notify(`Saved: ${job.title}`, 'success')
      }
    },
  })

  useEffect(() => {
    loadStatus()
    loadProjects()
  }, [loadStatus, loadProjects])

  // Persist active subfolder & selected file across page reloads
  useEffect(() => {
    if (!activeProjectPath) return
    try {
      if (activeFolder) {
        sessionStorage.setItem(`studioos:folder:${activeProjectPath}`, activeFolder)
      }
      if (selectedFile?.path && selectedFile.source !== 'inbox') {
        sessionStorage.setItem(`studioos:file:${activeProjectPath}`, selectedFile.path)
      } else if (restoredFileRef.current && !selectedFile) {
        sessionStorage.removeItem(`studioos:file:${activeProjectPath}`)
      }
    } catch {
      // Ignore
    }
  }, [activeProjectPath, activeFolder, selectedFile])

  // Restore last selected file once tree loads
  useEffect(() => {
    if (!treeLoaded || !currentProject || restoredFileRef.current) return
    restoredFileRef.current = true
    try {
      const savedFilePath = sessionStorage.getItem(`studioos:file:${currentProject.path}`)
      if (savedFilePath) {
        const match = findFileInNodes(currentProject.children, savedFilePath)
        if (match) setSelectedFile(match)
      }
    } catch {
      // Ignore
    }
  }, [treeLoaded, currentProject])

  // Browser Back / Forward navigation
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

  // Return cleanly to Hub if opened project no longer exists on disk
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

  const handleSelectGalleryFile = useCallback((file) => {
    setSelectedFile(file)
  }, [])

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
          message: `StudioOS has been updated successfully.${syncedText}`,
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

  return (
    <>
      <AppShell
        header={
          <TopHeader
            currentProject={currentProject}
            activeFolder={activeFolder}
            selectedFile={selectedFile}
            projectsRoot={projectsRoot}
            activeDownloadJobs={activeDownloadJobs}
            health={health}
            theme={theme}
            onChangeTheme={setTheme}
            onBackToHub={handleBackToHub}
            onOpenDownloader={() => setDownloaderOpen(true)}
            aiChatOpen={aiChatOpen}
            onToggleAiChat={() => setAiChatOpen((o) => !o)}
          />
        }
        sidebar={
          <ToolsSidebar
            currentProject={currentProject}
            projectsCount={topLevelProjects.length}
            projectsRoot={projectsRoot}
            activeTool={activeTool}
            aiChatOpen={aiChatOpen}
            onSelectTool={handleSelectTool}
            onBackToHub={handleBackToHub}
            updateInfo={updateInfo}
            updating={updating}
            onUpdate={handleUpdate}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        }
        footer={
          <StatusBar
            currentProject={currentProject}
            activeFolder={activeFolder}
            projectsRoot={projectsRoot}
            activeDownloadJobs={activeDownloadJobs}
            health={health}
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
            setSelectedFile={handleSelectGalleryFile}
            activeTool={activeTool}
            onSelectTool={handleSelectTool}
            aiChatOpen={aiChatOpen}
            onCloseAiChat={() => setAiChatOpen(false)}
            aiSettingsVersion={aiSettingsVersion}
            droppedFile={droppedFile}
            onDropFile={setDroppedFile}
            downloadJobs={downloadJobs}
            onRefreshJobs={loadDownloadJobs}
            onRefreshProjects={loadProjects}
            onOpenSettings={() => setSettingsOpen(true)}
            inboxVersion={inboxVersion}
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

      {/* Global URL Downloader Modal */}
      <DownloaderModal
        open={downloaderOpen}
        onClose={() => setDownloaderOpen(false)}
        currentProject={currentProject}
        projects={topLevelProjects}
        projectsRootName={projectsRoot.name}
        jobs={downloadJobs}
        onRefreshJobs={loadDownloadJobs}
      />

      {/* Preferences & Appearance Modal */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onChangeTheme={setTheme}
        onSaved={(updatedPrefs) => {
          setInboxVersion((v) => v + 1)
          setAiSettingsVersion((v) => v + 1)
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
            <div className="flex justify-end pt-1">
              <Button variant="secondary" size="md" onClick={() => setUpdateDialog(null)}>
                OK
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Toast toasts={toasts} onDismiss={dismissToast} />
    </>
  )
}
