import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, ChevronRight, FilePlus, FolderPlus, RefreshCw, Upload } from 'lucide-react'
import { API_URL } from '../../api/client.js'
import { BackFolderCard, Button, EmptyState, FolderCard, IconButton, MediaPreviewCard, PillTabs, attachMiniDragGhost } from '../../components/ui'
import MoveToProjectModal from './MoveToProjectModal.jsx'

const FILTERS = [
  { id: 'all', label: 'All' }, { id: 'video', label: 'Videos' },
  { id: 'audio', label: 'Audio' }, { id: 'image', label: 'Images' },
  { id: 'text', label: 'Scripts & Subs' },
]

function findFolderNode(root, targetPath) {
  if (!root) return null
  if (!targetPath || root.path === targetPath) return root
  for (const child of root.children || []) {
    if (child.type === 'folder') {
      if (child.path === targetPath) return child
      const nested = findFolderNode(child, targetPath)
      if (nested) return nested
    }
  }
  return null
}

// Folders that remain clickable & accessible in the folder tree,
// but are excluded from top-level aggregated Media / All / Images views
// so proof screenshots, CSV/JSON logs, and archive duplicates stay clutter-free.
const AGGREGATE_EXCLUDED_FOLDERS = new Set(['Licensed_Assets', 'license_proof'])

function collectFilesRecursive(node, skipExcluded = true) {
  if (!node?.children) return []
  const list = []
  for (const child of node.children) {
    if (child.type === 'file') {
      list.push(child)
    } else if (child.type === 'folder') {
      if (skipExcluded && AGGREGATE_EXCLUDED_FOLDERS.has(child.name)) continue
      list.push(...collectFilesRecursive(child, skipExcluded))
    }
  }
  return list
}

function countFolderStats(folder) {
  let files = 0
  let subfolders = 0
  for (const child of folder?.children || []) {
    if (child.type === 'file') {
      files += 1
    } else if (child.type === 'folder') {
      subfolders += 1
      const nested = countFolderStats(child)
      files += nested.files
      subfolders += nested.subfolders
    }
  }
  return { files, subfolders }
}

export default function MediaGallery({
  compact = false,
  currentProject,
  projects = [],
  activeFolder,
  setActiveFolder,
  selectedFile,
  setSelectedFile,
  onRefresh,
  onNotify,
}) {
  const [filter, setFilter] = useState('all')
  const [busy, setBusy] = useState(false)
  const [dropTargetPath, setDropTargetPath] = useState('')
  const [draggingPath, setDraggingPath] = useState('')
  const [externalDropHover, setExternalDropHover] = useState(false)
  const [activeAuditionPath, setActiveAuditionPath] = useState('')
  const [movingItem, setMovingItem] = useState(null)
  const [visibleCount, setVisibleCount] = useState(48)
  const fileInputRef = useRef(null)
  const loadMoreRef = useRef(null)

  const currentFolderPath = activeFolder || currentProject.path
  const currentNode = useMemo(
    () => findFolderNode(currentProject, currentFolderPath) || currentProject,
    [currentProject, currentFolderPath]
  )

  const children = currentNode?.children || []
  const subfolders = useMemo(() => children.filter((c) => c.type === 'folder'), [children])
  const directFiles = useMemo(() => children.filter((c) => c.type === 'file'), [children])
  const allNestedFiles = useMemo(() => collectFilesRecursive(currentNode), [currentNode])

  const files = useMemo(() => {
    const pool =
      filter === 'all' ? (directFiles.length > 0 ? directFiles : allNestedFiles) : allNestedFiles
    if (filter === 'all') return pool
    if (filter === 'text') return pool.filter((f) => f.kind === 'text' || f.kind === 'subtitle')
    return pool.filter((f) => f.kind === filter)
  }, [directFiles, allNestedFiles, filter])

  const showingNested = filter !== 'all' || (directFiles.length === 0 && allNestedFiles.length > 0)

  useEffect(() => {
    setVisibleCount(48)
  }, [currentFolderPath, filter])

  const visibleFiles = useMemo(() => files.slice(0, visibleCount), [files, visibleCount])
  const remainingCount = Math.max(0, files.length - visibleFiles.length)

  useEffect(() => {
    const sentinel = loadMoreRef.current
    if (!sentinel || remainingCount <= 0) return undefined
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((prev) => Math.min(files.length, prev + 48))
        }
      },
      { rootMargin: '240px' }
    )
    obs.observe(sentinel)
    return () => obs.disconnect()
  }, [remainingCount, files.length])

  const breadcrumbs = useMemo(() => {
    const rel = currentNode.path.slice(currentProject.path.length).replace(/^\/+/, '')
    const parts = rel ? rel.split('/') : []
    const crumbs = [{ label: currentProject.name, path: currentProject.path }]
    let acc = currentProject.path
    for (const part of parts) {
      acc = `${acc}/${part}`
      crumbs.push({ label: part, path: acc })
    }
    return crumbs
  }, [currentProject, currentNode])

  const canGoUp = breadcrumbs.length > 1
  const parentCrumb = canGoUp ? breadcrumbs[breadcrumbs.length - 2] : null
  const parentFolderPath = parentCrumb ? parentCrumb.path : ''

  const handleCreateSubfolder = async () => {
    const name = window.prompt(`New subfolder inside "${currentNode.name}":`)
    if (!name || !name.trim()) return
    setBusy(true)
    try {
      const res = await fetch(`${API_URL}/api/projects/folder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: `${currentNode.path}/${name.trim()}` }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to create folder')
      await onRefresh()
      if (onNotify) onNotify(`Created folder "${name.trim()}"`, 'success')
    } catch (err) {
      if (onNotify) onNotify(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateFile = async () => {
    const name = window.prompt(`New script / text file inside "${currentNode.name}":`, 'script.md')
    if (!name || !name.trim()) return
    const trimmed = name.trim()
    const targetPath = `${currentNode.path}/${trimmed}`
    setBusy(true)
    try {
      const res = await fetch(`${API_URL}/api/projects/file`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: targetPath, content: '' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to create file')
      await onRefresh()
      const lower = trimmed.toLowerCase()
      const kind =
        lower.endsWith('.srt') || lower.endsWith('.vtt') || lower.endsWith('.ass')
          ? 'subtitle'
          : 'text'
      setSelectedFile({
        name: trimmed,
        path: data.path || targetPath,
        type: 'file',
        kind,
        size: 0,
      })
      if (onNotify) onNotify(`Created "${trimmed}"`, 'success')
    } catch (err) {
      if (onNotify) onNotify(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const uploadFileList = async (fileList, destFolder = currentNode.path) => {
    const list = Array.from(fileList || [])
    if (list.length === 0) return
    const formData = new FormData()
    formData.append('folder', destFolder)
    list.forEach((f) => formData.append('files', f))

    setBusy(true)
    try {
      const res = await fetch(`${API_URL}/api/projects/upload`, {
        method: 'POST',
        body: formData,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Upload failed')
      await onRefresh()
      if (onNotify) onNotify(`Uploaded ${list.length} file(s)`, 'success')
    } catch (err) {
      if (onNotify) onNotify(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleRename = async (e, item) => {
    e.stopPropagation()
    const nextName = window.prompt(`Rename "${item.name}" to:`, item.name)
    if (!nextName || !nextName.trim() || nextName.trim() === item.name) return
    setBusy(true)
    try {
      const res = await fetch(`${API_URL}/api/projects/rename`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ old_path: item.path, new_name: nextName.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Rename failed')

      if (selectedFile?.path === item.path) {
        setSelectedFile({ ...selectedFile, path: data.path, name: nextName.trim() })
      } else if (selectedFile?.path?.startsWith(`${item.path}/`)) {
        setSelectedFile({
          ...selectedFile,
          path: `${data.path}${selectedFile.path.slice(item.path.length)}`,
        })
      }
      await onRefresh()
      if (onNotify) onNotify(`Renamed to "${nextName.trim()}"`, 'success')
    } catch (err) {
      if (onNotify) onNotify(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (e, item) => {
    e.stopPropagation()
    const msg =
      item.type === 'folder'
        ? `Delete folder "${item.name}" and everything inside it?`
        : `Delete file "${item.name}"?`
    if (!window.confirm(msg)) return

    setBusy(true)
    try {
      const res = await fetch(
        `${API_URL}/api/projects/item?path=${encodeURIComponent(item.path)}`,
        { method: 'DELETE' }
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Delete failed')
      if (
        selectedFile?.path === item.path ||
        selectedFile?.path?.startsWith(`${item.path}/`)
      ) {
        setSelectedFile(null)
      }
      await onRefresh()
      if (onNotify) onNotify(`Deleted "${item.name}"`, 'info')
    } catch (err) {
      if (onNotify) onNotify(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleItemDragStart = (e, item) => {
    e.dataTransfer.setData('application/x-fstudio-file', JSON.stringify(item))
    e.dataTransfer.effectAllowed = 'copyMove'
    setDraggingPath(item.path)
    attachMiniDragGhost(e, item)
  }

  const handleItemDragEnd = () => {
    setDraggingPath('')
    setDropTargetPath('')
  }

  const handleMoveToFolder = async (e, targetFolderPath) => {
    e.preventDefault()
    e.stopPropagation()
    setDropTargetPath('')

    if (e.dataTransfer.files?.length > 0) {
      await uploadFileList(e.dataTransfer.files, targetFolderPath)
      return
    }

    const raw = e.dataTransfer.getData('application/x-fstudio-file')
    if (!raw) return
    try {
      const dragged = JSON.parse(raw)
      if (!dragged?.path || dragged.path === targetFolderPath) return
      setBusy(true)
      const res = await fetch(`${API_URL}/api/projects/move`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_path: dragged.path,
          target_folder: targetFolderPath,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Move failed')

      if (selectedFile?.path === dragged.path) {
        setSelectedFile({ ...selectedFile, path: data.path })
      } else if (selectedFile?.path?.startsWith(`${dragged.path}/`)) {
        setSelectedFile({
          ...selectedFile,
          path: `${data.path}${selectedFile.path.slice(dragged.path.length)}`,
        })
      }
      await onRefresh()
      if (onNotify) onNotify(`Moved "${dragged.name}"`, 'success')
    } catch (err) {
      if (onNotify) onNotify(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setExternalDropHover(true)
        }
      }}
      onDragLeave={() => setExternalDropHover(false)}
      onDrop={(e) => {
        setExternalDropHover(false)
        if (e.dataTransfer.files?.length > 0) {
          e.preventDefault()
          uploadFileList(e.dataTransfer.files, currentNode.path)
        }
      }}
      className={`${compact ? 'space-y-3' : 'space-y-4'} rounded-[var(--radius-md)] transition-all ${
        externalDropHover ? 'studio-drop-active border p-2.5' : ''
      }`}
    >
      {/* Navigation Breadcrumb & Minimal Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-line-subtle">
        <div className="flex items-center gap-1 min-w-0 flex-wrap">
          {canGoUp && (
            <IconButton
              variant={dropTargetPath === parentFolderPath ? 'primary' : 'ghost'}
              size="xs"
              onClick={() => setActiveFolder(parentFolderPath)}
              onDragOver={(e) => {
                e.preventDefault()
                setDropTargetPath(parentFolderPath)
              }}
              onDragLeave={() => setDropTargetPath('')}
              onDrop={(e) => handleMoveToFolder(e, parentFolderPath)}
              title="Up to parent folder (or drop files here to move up)"
              className="mr-0.5"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </IconButton>
          )}

          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1
            const isDrop = dropTargetPath === crumb.path
            return (
              <div key={crumb.path} className="flex items-center gap-1">
                {idx > 0 && <ChevronRight className="w-3 h-3 text-ink-muted/60" />}
                <button
                  type="button"
                  onClick={() => setActiveFolder(crumb.path)}
                  onDragOver={(e) => {
                    if (!isLast) {
                      e.preventDefault()
                      setDropTargetPath(crumb.path)
                    }
                  }}
                  onDragLeave={() => setDropTargetPath('')}
                  onDrop={(e) => !isLast && handleMoveToFolder(e, crumb.path)}
                  className={`px-2 py-0.5 rounded-[var(--radius-xs)] text-xs cursor-pointer transition-colors ${
                    isDrop
                      ? 'studio-drop-active border text-accent'
                      : isLast
                      ? 'font-semibold text-ink'
                      : 'text-ink-2 hover:text-ink hover:bg-hover'
                  }`}
                >
                  {crumb.label}
                </button>
              </div>
            )
          })}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-1 shrink-0">
          <Button
            variant="subtle"
            size="xs"
            icon={FolderPlus}
            iconClassName="text-accent"
            onClick={handleCreateSubfolder}
            disabled={busy}
          >
            Folder
          </Button>
          <Button
            variant="subtle"
            size="xs"
            icon={FilePlus}
            iconClassName="text-info"
            onClick={handleCreateFile}
            disabled={busy}
          >
            File
          </Button>
          <Button
            variant="secondary"
            size="xs"
            icon={Upload}
            iconClassName="text-warning"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
          >
            Upload
          </Button>
          <IconButton
            variant="ghost"
            size="xs"
            onClick={onRefresh}
            disabled={busy}
            title="Sync from disk"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          </IconButton>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            onChange={(e) => {
              uploadFileList(e.target.files)
              e.target.value = ''
            }}
            className="hidden"
          />
        </div>
      </div>

      {/* Subfolders Grid + Back Arrow Box on the LEFT */}
      {(subfolders.length > 0 || canGoUp) && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Folders ({subfolders.length})
            </h3>
          </div>

          <div className="flex flex-wrap gap-2.5 items-stretch">
            {canGoUp && (
              <BackFolderCard
                parentLabel={parentCrumb?.label || 'Parent'}
                dropActive={dropTargetPath === parentFolderPath}
                onClick={() => setActiveFolder(parentFolderPath)}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDropTargetPath(parentFolderPath)
                }}
                onDragLeave={() => setDropTargetPath('')}
                onDrop={(e) => handleMoveToFolder(e, parentFolderPath)}
              />
            )}

            {subfolders.map((folder) => {
              const { files: fileCount, subfolders: subCount } = countFolderStats(folder)
              return (
                <FolderCard
                  key={folder.path}
                  folder={folder}
                  fileCount={fileCount}
                  subCount={subCount}
                  dropActive={dropTargetPath === folder.path}
                  onClick={() => setActiveFolder(folder.path)}
                  onMove={(e) => { e.stopPropagation(); setMovingItem(folder) }}
                  onRename={(e) => handleRename(e, folder)}
                  onDelete={(e) => handleDelete(e, folder)}
                  onDragStart={(e) => handleItemDragStart(e, folder)}
                  onDragEnd={handleItemDragEnd}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDropTargetPath(folder.path)
                  }}
                  onDragLeave={() => setDropTargetPath('')}
                  onDrop={(e) => handleMoveToFolder(e, folder.path)}
                />
              )
            })}
          </div>
        </div>
      )}

      {/* Uniform-Height Justified Flex-Wrap Media Gallery */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Media ({files.length})
            </h3>
            {!compact && showingNested && files.length > 0 && (
              <span className="text-[10px] text-ink-muted/80">· including subfolders</span>
            )}
          </div>

          <PillTabs segmented={!compact} options={FILTERS} value={filter} onChange={setFilter} />
        </div>

        {files.length === 0 ? (
          <EmptyState
            title={
              children.length === 0
                ? 'This folder is empty'
                : 'No media files match this filter'
            }
            description="Drop files from your computer here, click Upload, or open a subfolder above."
          />
        ) : (
          <>
            <div className="flex flex-wrap gap-2.5 items-start">
              {visibleFiles.map((item) => (
                <MediaPreviewCard
                  key={item.path}
                  item={item}
                  selected={selectedFile?.source !== 'inbox' && selectedFile?.path === item.path}
                  dragging={draggingPath === item.path}
                  activeAuditionKey={activeAuditionPath}
                  onAuditionStart={setActiveAuditionPath}
                  onSelect={setSelectedFile}
                  onMove={(e, it) => { e.stopPropagation(); setMovingItem(it) }}
                  onRename={handleRename}
                  onDelete={handleDelete}
                  onDragStart={handleItemDragStart}
                  onDragEnd={handleItemDragEnd}
                />
              ))}
            </div>
            {remainingCount > 0 && (
              <div ref={loadMoreRef} className="pt-2 flex items-center justify-center gap-2">
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => setVisibleCount((prev) => Math.min(files.length, prev + 48))}
                >
                  Load more ({remainingCount} remaining)
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setVisibleCount(files.length)}>
                  Show all
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      <MoveToProjectModal
        item={movingItem}
        projects={projects.length > 0 ? projects : [currentProject]}
        currentProjectPath={currentProject.path}
        onClose={() => setMovingItem(null)}
        onMoved={async ({ item: moved, oldPath, newPath, targetProjectName }) => {
          if (selectedFile?.path === oldPath || selectedFile?.path?.startsWith(`${oldPath}/`)) {
            setSelectedFile(null)
          }
          await onRefresh?.()
          onNotify?.(`Moved "${moved.name}" → ${targetProjectName} (${newPath})`, 'success')
        }}
      />
    </section>
  )
}
