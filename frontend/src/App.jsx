import { useCallback, useEffect, useState } from 'react'
import { Cpu, FileCode2, FolderKanban, GitBranch, RefreshCw } from 'lucide-react'
import Sidebar from './components/Sidebar.jsx'

const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'

function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

export default function App() {
  const [health, setHealth] = useState(null)
  const [updateInfo, setUpdateInfo] = useState(null)
  const [updating, setUpdating] = useState(false)
  const [updateMsg, setUpdateMsg] = useState('')
  const [tree, setTree] = useState([])
  const [activeFolder, setActiveFolder] = useState('')
  const [selectedFile, setSelectedFile] = useState(null)

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/projects/tree`)
      if (res.ok) {
        const data = await res.json()
        setTree(data.items || [])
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

  const handleUpdate = async () => {
    setUpdating(true)
    setUpdateMsg('')
    try {
      const res = await fetch(`${API_URL}/api/system/update`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || `Update failed (${res.status})`)
      setUpdateMsg(data.message || 'Update complete')
      loadStatus()
      loadProjects()
    } catch (err) {
      setUpdateMsg(err.message)
    } finally {
      setUpdating(false)
    }
  }

  return (
    <div className="h-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Top Studio Header */}
      <header className="h-11 shrink-0 border-b border-zinc-800 bg-zinc-900/80 px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-1.5 font-semibold text-sm text-zinc-100">
            <FolderKanban className="w-4 h-4 text-emerald-400" />
            <span>StudioOS</span>
          </div>
          <span className="text-zinc-700">/</span>
          <span className="text-xs text-zinc-400 truncate">
            {selectedFile
              ? selectedFile.path
              : activeFolder
              ? `projects/${activeFolder}`
              : 'projects/'}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {updateMsg && <span className="text-xs text-zinc-400">{updateMsg}</span>}

          {health && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] border border-zinc-800 bg-zinc-950 text-xs text-emerald-400 uppercase">
              <Cpu className="w-3 h-3" />
              {health.compute_device} ({health.cuda_devices})
            </span>
          )}

          {updateInfo && (
            <span className="hidden sm:inline-flex items-center gap-1 text-xs text-zinc-400">
              <GitBranch className="w-3 h-3" />
              {updateInfo.remote_configured
                ? updateInfo.behind_count > 0
                  ? `${updateInfo.behind_count} update(s)`
                  : updateInfo.current_commit
                : 'local'}
            </span>
          )}

          <button
            onClick={handleUpdate}
            disabled={updating}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs text-zinc-200 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${updating ? 'animate-spin' : ''}`} />
            {updating ? 'Updating...' : 'Update'}
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 flex overflow-hidden">
        <Sidebar
          apiUrl={API_URL}
          tree={tree}
          activeFolder={activeFolder}
          setActiveFolder={setActiveFolder}
          selectedFile={selectedFile}
          setSelectedFile={setSelectedFile}
          onRefresh={loadProjects}
        />

        <main className="flex-1 p-6 overflow-y-auto flex items-center justify-center">
          {selectedFile ? (
            <div className="w-full max-w-lg rounded-[3px] border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium text-zinc-100">
                <FileCode2 className="w-4 h-4 text-sky-400" />
                <span className="truncate">{selectedFile.name}</span>
              </div>
              <div className="rounded-[2px] border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-300 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Relative Path</span>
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
                Media player & live script editor will mount here in Step 12.
              </p>
            </div>
          ) : (
            <div className="text-center max-w-sm space-y-2">
              <p className="text-sm text-zinc-300">
                {activeFolder
                  ? `Active folder: projects/${activeFolder}`
                  : 'Select or create a project folder on the left'}
              </p>
              <p className="text-xs text-zinc-500">
                Create unlimited nested subfolders, add script files, or upload videos directly into any folder.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
