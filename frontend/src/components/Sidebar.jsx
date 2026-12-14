import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  File,
  FilePlus,
  FileText,
  Film,
  Folder,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  Image,
  Music,
  Pencil,
  RefreshCw,
  Settings,
  Subtitles,
  Trash2,
  Upload,
} from 'lucide-react'

function getFileIcon(kind) {
  switch (kind) {
    case 'video':
      return <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />
    case 'audio':
      return <Music className="w-3.5 h-3.5 text-amber-400 shrink-0" />
    case 'image':
      return <Image className="w-3.5 h-3.5 text-purple-400 shrink-0" />
    case 'subtitle':
      return <Subtitles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
    case 'text':
      return <FileText className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
    default:
      return <File className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
  }
}

function remapPath(currentPath, oldPath, newPath) {
  if (!currentPath) return currentPath
  if (currentPath === oldPath) return newPath
  if (currentPath.startsWith(`${oldPath}/`)) {
    return `${newPath}${currentPath.slice(oldPath.length)}`
  }
  return currentPath
}

function isSameOrNested(targetPath, basePath) {
  if (!targetPath || !basePath) return false
  return targetPath === basePath || targetPath.startsWith(`${basePath}/`)
}

export default function Sidebar({
  apiUrl,
  currentProject,
  projectsCount,
  projectsRoot,
  activeFolder,
  setActiveFolder,
  selectedFile,
  setSelectedFile,
  onRefresh,
  onBackToHub,
  updateInfo,
  updating,
  onUpdate,
  onOpenSettings,
}) {
  const projectRootPath = currentProject?.path || ''
  const [expanded, setExpanded] = useState({})
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef(null)
  const loadedProjectRef = useRef('')

  useEffect(() => {
    if (!projectRootPath) {
      loadedProjectRef.current = ''
      setExpanded({})
      return
    }
    try {
      const saved = sessionStorage.getItem(`studioos:expanded:${projectRootPath}`)
      setExpanded(saved ? JSON.parse(saved) : {})
    } catch {
      setExpanded({})
    }
    loadedProjectRef.current = projectRootPath
  }, [projectRootPath])

  useEffect(() => {
    if (!projectRootPath || loadedProjectRef.current !== projectRootPath) return
    try {
      sessionStorage.setItem(`studioos:expanded:${projectRootPath}`, JSON.stringify(expanded))
    } catch {
      // Ignore storage errors
    }
  }, [projectRootPath, expanded])
  const scopedTargetDir =
    activeFolder && isSameOrNested(activeFolder, projectRootPath)
      ? activeFolder
      : projectRootPath

  const relativeTargetDisplay =
    scopedTargetDir === projectRootPath
      ? `${currentProject?.name || ''}/`
      : scopedTargetDir

  const toggleFolder = (folderPath) => {
    setActiveFolder(folderPath)
    setExpanded((prev) => ({ ...prev, [folderPath]: !prev[folderPath] }))
  }

  const handleCreateSubfolder = async (parentPath = scopedTargetDir) => {
    if (!projectRootPath) return
    const safeParent = isSameOrNested(parentPath, projectRootPath)
      ? parentPath
      : projectRootPath
    const displayParent = safeParent === projectRootPath ? currentProject.name : safeParent
    const name = window.prompt(`New subfolder inside "${displayParent}":`)
    if (!name || !name.trim()) return

    const fullPath = `${safeParent}/${name.trim()}`
    setBusy(true)
    try {
      const res = await fetch(`${apiUrl}/api/projects/folder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: fullPath }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to create folder')

      setExpanded((prev) => ({ ...prev, [safeParent]: true, [data.path]: true }))
      setActiveFolder(data.path)
      await onRefresh()
    } catch (err) {
      window.alert(err.message)
    } finally {
      setBusy(false)
    }
  }

  const handleCreateScript = async () => {
    if (!projectRootPath) return
    const targetDir = scopedTargetDir
    const name = window.prompt(
      `New file inside "${targetDir}" (e.g. script.md, notes.txt):`,
      'script.md'
    )
    if (!name || !name.trim()) return

    const fullPath = `${targetDir}/${name.trim()}`
    setBusy(true)
    try {
      const res = await fetch(`${apiUrl}/api/projects/file`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: fullPath, content: '' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to create file')

      setExpanded((prev) => ({ ...prev, [targetDir]: true }))
      await onRefresh()
    } catch (err) {
      window.alert(err.message)
    } finally {
      setBusy(false)
    }
  }

  const handleUpload = async (event) => {
    const files = Array.from(event.target.files || [])
    if (files.length === 0 || !projectRootPath) return

    const targetDir = scopedTargetDir
    const formData = new FormData()
    formData.append('folder', targetDir)
    files.forEach((f) => formData.append('files', f))

    setBusy(true)
    try {
      const res = await fetch(`${apiUrl}/api/projects/upload`, {
        method: 'POST',
        body: formData,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Upload failed')

      setExpanded((prev) => ({ ...prev, [targetDir]: true }))
      await onRefresh()
    } catch (err) {
      window.alert(err.message)
    } finally {
      setBusy(false)
      event.target.value = ''
    }
  }

  const handleRename = async (e, item) => {
    e.stopPropagation()
    const newName = window.prompt(`Rename "${item.name}" to:`, item.name)
    if (!newName || !newName.trim() || newName.trim() === item.name) return

    setBusy(true)
    try {
      const res = await fetch(`${apiUrl}/api/projects/rename`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ old_path: item.path, new_name: newName.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Rename failed')

      const newPath = data.path
      if (isSameOrNested(activeFolder, item.path)) {
        setActiveFolder(remapPath(activeFolder, item.path, newPath))
      }
      if (selectedFile && isSameOrNested(selectedFile.path, item.path)) {
        const updatedPath = remapPath(selectedFile.path, item.path, newPath)
        const updatedName =
          selectedFile.path === item.path ? newName.trim() : selectedFile.name
        setSelectedFile({ ...selectedFile, path: updatedPath, name: updatedName })
      }
      setExpanded((prev) => {
        const next = {}
        for (const [key, val] of Object.entries(prev)) {
          next[remapPath(key, item.path, newPath)] = val
        }
        return next
      })
      await onRefresh()
    } catch (err) {
      window.alert(err.message)
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (e, item) => {
    e.stopPropagation()
    const msg =
      item.type === 'folder'
        ? `Delete subfolder "${item.name}" and everything inside it?`
        : `Delete file "${item.name}"?`
    if (!window.confirm(msg)) return

    setBusy(true)
    try {
      const res = await fetch(
        `${apiUrl}/api/projects/item?path=${encodeURIComponent(item.path)}`,
        { method: 'DELETE' }
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Delete failed')

      if (isSameOrNested(activeFolder, item.path)) {
        setActiveFolder(projectRootPath)
      }
      if (selectedFile && isSameOrNested(selectedFile.path, item.path)) {
        setSelectedFile(null)
      }
      setExpanded((prev) => {
        const next = {}
        for (const [key, val] of Object.entries(prev)) {
          if (!isSameOrNested(key, item.path)) {
            next[key] = val
          }
        }
        return next
      })
      await onRefresh()
    } catch (err) {
      window.alert(err.message)
    } finally {
      setBusy(false)
    }
  }

  const renderNode = (item, depth = 0) => {
    const isFolder = item.type === 'folder'
    const isOpen = !!expanded[item.path]
    const isSelected = isFolder
      ? scopedTargetDir === item.path
      : selectedFile?.path === item.path

    return (
      <div key={item.path}>
        <div
          onClick={() => (isFolder ? toggleFolder(item.path) : setSelectedFile(item))}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={`group flex items-center justify-between pr-2 py-1.5 rounded-[2px] text-xs cursor-pointer select-none ${
            isSelected
              ? 'bg-zinc-800 text-zinc-100 border border-zinc-700'
              : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 border border-transparent'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {isFolder ? (
              <>
                {isOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                )}
                {isOpen ? (
                  <FolderOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <Folder className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                )}
              </>
            ) : (
              <>
                <span className="w-3.5 shrink-0" />
                {getFileIcon(item.kind)}
              </>
            )}
            <span className="truncate">{item.name}</span>
          </div>

          <div className="hidden group-hover:flex items-center gap-1 shrink-0">
            {isFolder && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  handleCreateSubfolder(item.path)
                }}
                title="New Subfolder"
                className="p-0.5 hover:text-emerald-400 cursor-pointer"
              >
                <FolderPlus className="w-3 h-3" />
              </button>
            )}
            <button
              onClick={(e) => handleRename(e, item)}
              title="Rename"
              className="p-0.5 hover:text-sky-400 cursor-pointer"
            >
              <Pencil className="w-3 h-3" />
            </button>
            <button
              onClick={(e) => handleDelete(e, item)}
              title="Delete"
              className="p-0.5 hover:text-red-400 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        {isFolder && isOpen && item.children?.length > 0 && (
          <div className="mt-0.5 space-y-0.5">
            {item.children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    )
  }

  const hasUpdate = Boolean(updateInfo?.remote_configured && updateInfo?.behind_count > 0)
  const updateStatusLabel = !updateInfo
    ? 'Checking updates...'
    : !updateInfo.remote_configured
    ? 'Local mode'
    : hasUpdate
    ? 'Update available'
    : 'Up to date'
  const updateDotClass = !updateInfo
    ? 'bg-zinc-600'
    : hasUpdate
    ? 'bg-emerald-400'
    : updateInfo.remote_configured
    ? 'bg-zinc-500'
    : 'bg-zinc-700'

  const scopedChildren = currentProject?.children || []

  return (
    <aside className="w-72 shrink-0 border-r border-zinc-800 bg-zinc-900/40 flex flex-col h-full">
      {currentProject ? (
        <>
          {/* Opened Project Header + Back to Hub */}
          <div className="px-2.5 py-2 border-b border-zinc-800/80 bg-zinc-950/50 flex items-center justify-between gap-2">
            <button
              onClick={onBackToHub}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Projects</span>
            </button>
            <button
              onClick={onRefresh}
              disabled={busy}
              title="Sync project from disk"
              className="p-1 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Scoped Project Root & Action Toolbar */}
          <div className="p-2.5 border-b border-zinc-800 flex items-center justify-between gap-2">
            <button
              onClick={() => setActiveFolder(projectRootPath)}
              title={`Select project root: ${currentProject.name}`}
              className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer group"
            >
              <FolderOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-xs font-semibold text-zinc-100 group-hover:text-emerald-300 truncate">
                {currentProject.name}
              </span>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => handleCreateSubfolder(scopedTargetDir)}
                disabled={busy}
                title={`New Subfolder in ${relativeTargetDisplay}`}
                className="inline-flex items-center gap-1 px-1.5 py-1 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
              >
                <FolderPlus className="w-3 h-3 text-emerald-400" />
                <span>Sub</span>
              </button>
              <button
                onClick={handleCreateScript}
                disabled={busy}
                title="New Script / Text File"
                className="p-1.5 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 text-zinc-300 cursor-pointer"
              >
                <FilePlus className="w-3.5 h-3.5 text-sky-400" />
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
                title={`Upload files to ${relativeTargetDisplay}`}
                className="p-1.5 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 text-zinc-300 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-amber-400" />
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleUpload}
              className="hidden"
            />
          </div>

          <div
            className="px-2.5 py-1.5 border-b border-zinc-800/70 bg-zinc-950/60 text-[11px] text-zinc-400 truncate"
            title={scopedTargetDir}
          >
            Target: <span className="text-zinc-200">{relativeTargetDisplay}</span>
          </div>

          {/* ONLY this project's subfolders & files */}
          <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {scopedChildren.length === 0 ? (
              <div className="text-center py-8 px-3 space-y-2.5">
                <p className="text-xs text-zinc-500">This project has no files or subfolders yet.</p>
                <div className="flex items-center justify-center gap-1.5">
                  <button
                    onClick={() => handleCreateSubfolder(projectRootPath)}
                    className="px-2.5 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 cursor-pointer"
                  >
                    + Subfolder
                  </button>
                  <button
                    onClick={handleCreateScript}
                    className="px-2.5 py-1.5 rounded-[2px] border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-300 cursor-pointer"
                  >
                    + File
                  </button>
                </div>
              </div>
            ) : (
              scopedChildren.map((item) => renderNode(item, 0))
            )}
          </div>
        </>
      ) : (
        <>
          {/* Home / Project Hub Sidebar View (no project files exposed) */}
          <div className="p-2.5 border-b border-zinc-800 flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide uppercase text-zinc-400">
              Workspace
            </span>
            <span className="text-[11px] text-zinc-500">
              {projectsCount} {projectsCount === 1 ? 'project' : 'projects'}
            </span>
          </div>

          <div className="flex-1 p-3 space-y-3 overflow-y-auto">
            <div className="px-2.5 py-2 rounded-[2px] border border-zinc-800 bg-zinc-900 text-xs text-zinc-100 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2">
                <FolderKanban className="w-3.5 h-3.5 text-emerald-400" />
                <span>All Projects</span>
              </span>
              <span className="text-[11px] text-zinc-500">{projectsCount}</span>
            </div>

            <div className="px-2.5 py-3 rounded-[2px] border border-zinc-800/70 bg-zinc-950/50 space-y-1.5">
              <p className="text-xs text-zinc-300 font-medium">Project Explorer</p>
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                Open a project from the right to view and manage only that project&apos;s subfolders and files here.
              </p>
            </div>
          </div>
        </>
      )}

      {/* Bottom Footer: Preferences + Update */}
      <div className="shrink-0 border-t border-zinc-800 bg-zinc-950/70">
        <button
          onClick={onOpenSettings}
          title={projectsRoot?.path ? `Projects folder: ${projectsRoot.path}` : 'Open Preferences'}
          className="w-full px-2.5 py-2 border-b border-zinc-800/70 flex items-center justify-between gap-2 text-xs text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100 cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Settings className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="truncate">Preferences</span>
          </span>
          <span className="text-[11px] text-zinc-500 truncate max-w-[125px]">
            {projectsRoot?.name || 'projects'}
          </span>
        </button>

        <div className="p-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${updateDotClass}`} />
            <span className={`text-xs truncate ${hasUpdate ? 'text-emerald-300 font-medium' : 'text-zinc-400'}`}>
              {updateStatusLabel}
            </span>
          </div>

          <button
            onClick={onUpdate}
            disabled={updating}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border text-xs shrink-0 cursor-pointer disabled:opacity-50 ${
              hasUpdate
                ? 'border-emerald-600/70 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300'
                : 'border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
            }`}
          >
            <RefreshCw className={`w-3 h-3 ${updating ? 'animate-spin' : ''}`} />
            {updating ? 'Updating...' : 'Update'}
          </button>
        </div>
      </div>
    </aside>
  )
}
