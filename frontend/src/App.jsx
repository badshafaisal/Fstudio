import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Cpu, FileCode2, FolderKanban, X } from 'lucide-react'
import Sidebar from './components/Sidebar.jsx'
import ProjectHub from './components/ProjectHub.jsx'
import SettingsModal from './components/SettingsModal.jsx'

const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'

function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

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
    // Ignore history API errors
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
  const initialProject = getProjectFromUrl()
  const [health, setHealth] = useState(null)
  const [updateInfo, setUpdateInfo] = useState(null)
  const [updating, setUpdating] = useState(false)
  const [updateDialog, setUpdateDialog] = useState(null)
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
      // Ignore storage errors
    }
    return initialProject
  })
  const [selectedFile, setSelectedFile] = useState(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const dialogRef = useRef(null)
  const restoredFileRef = useRef(false)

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

  useEffect(() => {
    loadStatus()
    loadProjects()
  }, [loadStatus, loadProjects])

  // Persist active subfolder & selected file per project across page reloads
  useEffect(() => {
    if (!activeProjectPath) return
    try {
      if (activeFolder) {
        sessionStorage.setItem(`studioos:folder:${activeProjectPath}`, activeFolder)
      }
      if (selectedFile?.path) {
        sessionStorage.setItem(`studioos:file:${activeProjectPath}`, selectedFile.path)
      } else if (restoredFileRef.current) {
        sessionStorage.removeItem(`studioos:file:${activeProjectPath}`)
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeProjectPath, activeFolder, selectedFile])

  // Restore last selected file once tree loads on reload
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
      // Ignore storage errors
    }
  }, [treeLoaded, currentProject])

  // Support browser Back / Forward buttons cleanly
  useEffect(() => {
    const onPopState = () => {
      const nextProject = getProjectFromUrl()
      setActiveProjectPath(nextProject)
      setActiveFolder(nextProject)
      setSelectedFile(null)
      restoredFileRef.current = false
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  // If the opened project was deleted externally on disk, return safely to Project Hub
  useEffect(() => {
    if (treeLoaded && activeProjectPath && !currentProject) {
      setActiveProjectPath('')
      setActiveFolder('')
      setSelectedFile(null)
      setProjectInUrl('', true)
    }
  }, [treeLoaded, activeProjectPath, currentProject])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (updateDialog) {
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [updateDialog])

  const handleOpenProject = useCallback((projectPath) => {
    setActiveProjectPath(projectPath)
    setActiveFolder(projectPath)
    setSelectedFile(null)
    restoredFileRef.current = true
    setProjectInUrl(projectPath)
  }, [])

  const handleBackToHub = useCallback(() => {
    setActiveProjectPath('')
    setActiveFolder('')
    setSelectedFile(null)
    restoredFileRef.current = true
    setProjectInUrl('')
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
    <div className="h-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Top Studio Header */}
      <header className="h-11 shrink-0 border-b border-zinc-800 bg-zinc-900/80 px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={handleBackToHub}
            title="Return to Projects Hub"
            className="flex items-center gap-1.5 font-semibold text-sm text-zinc-100 hover:text-emerald-300 cursor-pointer shrink-0"
          >
            <FolderKanban className="w-4 h-4 text-emerald-400" />
            <span>StudioOS</span>
          </button>
          <span className="text-zinc-700">/</span>
          <span className="text-xs text-zinc-400 truncate" title={projectsRoot.path}>
            {currentProject
              ? selectedFile
                ? selectedFile.path
                : activeFolder || currentProject.name
              : 'All Projects'}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {health && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] border border-zinc-800 bg-zinc-950 text-xs text-emerald-400 uppercase">
              <Cpu className="w-3 h-3" />
              {health.compute_device} ({health.cuda_devices})
            </span>
          )}
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 flex overflow-hidden">
        <Sidebar
          apiUrl={API_URL}
          currentProject={currentProject}
          projectsCount={topLevelProjects.length}
          projectsRoot={projectsRoot}
          activeFolder={activeFolder}
          setActiveFolder={setActiveFolder}
          selectedFile={selectedFile}
          setSelectedFile={setSelectedFile}
          onRefresh={loadProjects}
          onBackToHub={handleBackToHub}
          updateInfo={updateInfo}
          updating={updating}
          onUpdate={handleUpdate}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        {!treeLoaded && activeProjectPath ? (
          <main className="flex-1 p-6 flex items-center justify-center">
            <p className="text-xs text-zinc-500">Loading project...</p>
          </main>
        ) : currentProject ? (
          <main className="flex-1 p-6 overflow-y-auto flex items-center justify-center">
            {selectedFile ? (
              <div className="w-full max-w-lg rounded-[3px] border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium text-zinc-100">
                  <FileCode2 className="w-4 h-4 text-sky-400" />
                  <span className="truncate">{selectedFile.name}</span>
                </div>
                <div className="rounded-[2px] border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-300 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Project Path</span>
                    <span className="font-mono">{selectedFile.path}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Detected Type</span>
                    <span className="uppercase text-emerald-400">{selectedFile.kind}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">File Size</span>
                    <span>{formatBytes(selectedFile.size)}</span>
                  </div>
                </div>
                <p className="text-xs text-zinc-500">
                  Media player &amp; live script editor will mount here in Step 12.
                </p>
              </div>
            ) : (
              <div className="text-center max-w-sm space-y-2">
                <p className="text-sm text-zinc-300">
                  Active folder: <span className="text-emerald-400">{activeFolder || currentProject.name}</span>
                </p>
                <p className="text-xs text-zinc-500">
                  Create nested subfolders, add scripts, or upload media inside this project using the sidebar on the left.
                </p>
              </div>
            )}
          </main>
        ) : (
          <ProjectHub
            apiUrl={API_URL}
            projects={topLevelProjects}
            projectsRoot={projectsRoot}
            onOpenProject={handleOpenProject}
            onRefresh={loadProjects}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
      </div>

      {/* Preferences Modal */}
      <SettingsModal
        apiUrl={API_URL}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={() => {
          setActiveProjectPath('')
          setActiveFolder('')
          setSelectedFile(null)
          setProjectInUrl('', true)
          loadProjects()
        }}
      />

      {/* Update Status Popup */}
      <dialog
        ref={dialogRef}
        onClose={() => setUpdateDialog(null)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setUpdateDialog(null)
        }}
        className="m-auto w-full max-w-xs rounded-[3px] border border-zinc-800 bg-zinc-900 text-zinc-100 p-0 shadow-2xl backdrop:bg-black/70"
      >
        {updateDialog && (
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                {updateDialog.kind === 'error' ? (
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span>{updateDialog.title}</span>
              </div>
              <button
                onClick={() => setUpdateDialog(null)}
                aria-label="Close"
                className="p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <p className="text-xs text-zinc-300 leading-relaxed">{updateDialog.message}</p>

            <div className="flex justify-end pt-1">
              <button
                onClick={() => setUpdateDialog(null)}
                className="px-3 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-100 cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  )
}
