import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  ChevronRight,
  FilePlus,
  Film,
  FolderPlus,
  Pause,
  Play,
  RefreshCw,
  Upload,
} from 'lucide-react'
import { API_URL, isProxyVideo, rawFileUrl, videoStreamUrl } from '../../api/client.js'
import {
  BackFolderCard,
  Badge,
  Button,
  EmptyState,
  FolderCard,
  IconButton,
  MediaCard,
  MediaKindIcon,
  PillTabs,
  attachMiniDragGhost,
} from '../../components/ui'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'video', label: 'Videos' },
  { id: 'audio', label: 'Audio' },
  { id: 'image', label: 'Images' },
  { id: 'text', label: 'Scripts & Subs' },
]

const WIDE_RATIO = 16 / 9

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

function collectFilesRecursive(node) {
  if (!node?.children) return []
  const list = []
  for (const child of node.children) {
    if (child.type === 'file') {
      list.push(child)
    } else if (child.type === 'folder') {
      list.push(...collectFilesRecursive(child))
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

function DaVinciVideoCard({
  item,
  selected,
  isDragging,
  onSelect,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const videoRef = useRef(null)
  const [hovering, setHovering] = useState(false)
  const [scrubPct, setScrubPct] = useState(0)
  const [thumbFailed, setThumbFailed] = useState(false)
  const [aspectRatio, setAspectRatio] = useState(WIDE_RATIO)

  const streamUrl = videoStreamUrl(item)
  const proxyVideo = isProxyVideo(item)
  const ext = item.name.includes('.') ? item.name.split('.').pop().toUpperCase() : 'VID'
  const isVertical = aspectRatio < 0.85

  const handleMouseEnter = () => {
    setHovering(true)
    const v = videoRef.current
    if (v && !thumbFailed) {
      v.muted = true
      v.play().catch(() => {})
    }
  }

  const handleMouseMove = (e) => {
    const v = videoRef.current
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    setScrubPct(ratio * 100)
    v.currentTime = ratio * v.duration
  }

  const handleMouseLeave = () => {
    setHovering(false)
    const v = videoRef.current
    if (v) {
      v.pause()
      if (Number.isFinite(v.duration) && v.duration > 0) {
        v.currentTime = 0
      }
    }
    setScrubPct(0)
  }

  return (
    <MediaCard
      item={item}
      ratio={aspectRatio}
      selected={selected}
      dragging={isDragging}
      hideSize={isVertical}
      stageClassName="bg-stage"
      stageProps={{
        onMouseEnter: handleMouseEnter,
        onMouseMove: handleMouseMove,
        onMouseLeave: handleMouseLeave,
      }}
      onClick={() => onSelect(item)}
      onRename={(e) => onRename(e, item)}
      onDelete={(e) => onDelete(e, item)}
      onDragStart={(e) => onDragStart(e, item)}
      onDragEnd={onDragEnd}
      topLeftBadges={
        <>
          <Badge tone="info" mono size="xxs" style={{ backgroundColor: 'var(--bg-overlay)' }}>
            {ext}
          </Badge>
          {proxyVideo && !isVertical && (
            <Badge tone="purple" size="xxs" style={{ backgroundColor: 'var(--bg-overlay)' }}>
              PROXY
            </Badge>
          )}
        </>
      }
    >
      {!thumbFailed ? (
        <video
          ref={videoRef}
          src={streamUrl}
          muted
          loop
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            const vw = e.currentTarget.videoWidth
            const vh = e.currentTarget.videoHeight
            if (vw > 0 && vh > 0) setAspectRatio(vw / vh)
          }}
          onError={() => setThumbFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-stage-ink-muted">
          <Film className="w-5 h-5" />
          <span className="text-[9px]">Preview</span>
        </div>
      )}

      {!hovering && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="w-7 h-7 rounded-full studio-overlay-pill flex items-center justify-center opacity-85 group-hover:opacity-100 transition-opacity">
            <Play className="w-3 h-3 text-ink fill-current ml-0.5" />
          </div>
        </div>
      )}

      {hovering && (
        <>
          <div
            className="absolute top-0 bottom-0 w-[1.5px] bg-accent pointer-events-none"
            style={{ left: `${scrubPct}%` }}
          />
          <div className="absolute bottom-1 left-1.5 right-1.5 h-1 rounded-full bg-stage/80 overflow-hidden pointer-events-none">
            <div className="h-full rounded-full bg-accent-solid" style={{ width: `${scrubPct}%` }} />
          </div>
        </>
      )}
    </MediaCard>
  )
}

function ImageGalleryCard({
  item,
  selected,
  isDragging,
  onSelect,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const [aspectRatio, setAspectRatio] = useState(1.2)
  const isVertical = aspectRatio < 0.85

  return (
    <MediaCard
      item={item}
      ratio={aspectRatio}
      selected={selected}
      dragging={isDragging}
      hideSize={isVertical}
      stageClassName="bg-input flex items-center justify-center"
      footerIcon={<MediaKindIcon kind="image" className="w-3 h-3 shrink-0" />}
      onClick={() => onSelect(item)}
      onRename={(e) => onRename(e, item)}
      onDelete={(e) => onDelete(e, item)}
      onDragStart={(e) => onDragStart(e, item)}
      onDragEnd={onDragEnd}
      topLeftBadges={
        <Badge tone="purple" mono size="xxs" style={{ backgroundColor: 'var(--bg-overlay)' }}>
          IMG
        </Badge>
      }
    >
      <img
        src={rawFileUrl(item.path)}
        alt={item.name}
        loading="lazy"
        onLoad={(e) => {
          const nw = e.currentTarget.naturalWidth
          const nh = e.currentTarget.naturalHeight
          if (nw > 0 && nh > 0) setAspectRatio(nw / nh)
        }}
        className="w-full h-full object-cover studio-thumb-zoom"
      />
    </MediaCard>
  )
}

function AudioGalleryCard({
  item,
  selected,
  isDragging,
  activeAuditionPath,
  onAuditionStart,
  onSelect,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const audioRef = useRef(null)
  const [playing, setPlaying] = useState(false)

  // Pause automatically when another audio card starts auditioning
  useEffect(() => {
    const a = audioRef.current
    if (a && !a.paused && activeAuditionPath && activeAuditionPath !== item.path) {
      a.pause()
    }
  }, [activeAuditionPath, item.path])

  const togglePlay = (e) => {
    e.stopPropagation()
    const a = audioRef.current
    if (!a) return
    if (a.paused) {
      onAuditionStart(item.path)
      a.play().catch(() => {})
    } else {
      a.pause()
    }
  }

  return (
    <MediaCard
      item={item}
      ratio={1.35}
      selected={selected}
      dragging={isDragging}
      stageClassName="bg-input flex flex-col items-center justify-center gap-2.5 px-3"
      footerIcon={<MediaKindIcon kind="audio" className="w-3 h-3 shrink-0" />}
      onClick={() => onSelect(item)}
      onRename={(e) => onRename(e, item)}
      onDelete={(e) => onDelete(e, item)}
      onDragStart={(e) => onDragStart(e, item)}
      onDragEnd={onDragEnd}
      topLeftBadges={
        <Badge tone="warning" mono size="xxs">
          AUDIO
        </Badge>
      }
    >
      <div className="flex items-end gap-1 h-7">
        {[40, 75, 55, 95, 65, 85, 45, 70, 90, 50, 60, 35].map((h, idx) => (
          <span
            key={idx}
            style={{ height: `${h}%` }}
            className={`w-1 rounded-full bg-warning transition-opacity ${
              playing ? 'opacity-100 animate-pulse' : 'opacity-40 group-hover:opacity-75'
            }`}
          />
        ))}
      </div>

      <Button variant="warning" size="xs" onClick={togglePlay}>
        {playing ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
        <span>{playing ? 'Pause' : 'Audition'}</span>
      </Button>

      <audio
        ref={audioRef}
        src={rawFileUrl(item.path)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        className="hidden"
      />
    </MediaCard>
  )
}

export default function MediaGallery({
  currentProject,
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
  const fileInputRef = useRef(null)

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
    e.dataTransfer.setData('application/x-studioos-file', JSON.stringify(item))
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

    const raw = e.dataTransfer.getData('application/x-studioos-file')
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
      className={`space-y-4 rounded-[var(--radius-md)] transition-all ${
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
        <div className="flex items-center gap-1 shrink-0">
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
            {showingNested && files.length > 0 && (
              <span className="text-[10px] text-ink-muted/80">· including subfolders</span>
            )}
          </div>

          <PillTabs segmented options={FILTERS} value={filter} onChange={setFilter} />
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
          <div className="flex flex-wrap gap-2.5 items-start">
            {files.map((item) => {
              const isSelected = selectedFile?.path === item.path
              const isDragging = draggingPath === item.path

              if (item.kind === 'video') {
                return (
                  <DaVinciVideoCard
                    key={item.path}
                    item={item}
                    selected={isSelected}
                    isDragging={isDragging}
                    onSelect={setSelectedFile}
                    onRename={handleRename}
                    onDelete={handleDelete}
                    onDragStart={handleItemDragStart}
                    onDragEnd={handleItemDragEnd}
                  />
                )
              }

              if (item.kind === 'audio') {
                return (
                  <AudioGalleryCard
                    key={item.path}
                    item={item}
                    selected={isSelected}
                    isDragging={isDragging}
                    activeAuditionPath={activeAuditionPath}
                    onAuditionStart={setActiveAuditionPath}
                    onSelect={setSelectedFile}
                    onRename={handleRename}
                    onDelete={handleDelete}
                    onDragStart={handleItemDragStart}
                    onDragEnd={handleItemDragEnd}
                  />
                )
              }

              if (item.kind === 'image') {
                return (
                  <ImageGalleryCard
                    key={item.path}
                    item={item}
                    selected={isSelected}
                    isDragging={isDragging}
                    onSelect={setSelectedFile}
                    onRename={handleRename}
                    onDelete={handleDelete}
                    onDragStart={handleItemDragStart}
                    onDragEnd={handleItemDragEnd}
                  />
                )
              }

              // Text, Subtitles & Other Files
              return (
                <MediaCard
                  key={item.path}
                  item={item}
                  ratio={1.15}
                  selected={isSelected}
                  dragging={isDragging}
                  stageClassName="bg-input flex flex-col items-center justify-center gap-1.5 p-2"
                  onClick={() => setSelectedFile(item)}
                  onRename={(e) => handleRename(e, item)}
                  onDelete={(e) => handleDelete(e, item)}
                  onDragStart={(e) => handleItemDragStart(e, item)}
                  onDragEnd={handleItemDragEnd}
                >
                  <MediaKindIcon kind={item.kind} className="w-6 h-6 shrink-0" />
                  <span className="text-[9px] font-mono uppercase text-ink-muted">
                    {item.name.includes('.') ? `.${item.name.split('.').pop()}` : item.kind}
                  </span>
                </MediaCard>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
