import { useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  File,
  FilePlus,
  FileText,
  Film,
  Folder,
  FolderPlus,
  GripVertical,
  Image as ImageIcon,
  Music,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Subtitles,
  Trash2,
  Upload,
} from 'lucide-react'
import { API_URL, formatBytes, isProxyVideo, rawFileUrl, videoStreamUrl } from '../../api/client.js'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'video', label: 'Videos' },
  { id: 'audio', label: 'Audio' },
  { id: 'image', label: 'Images' },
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

const WIDE_RATIO = 16 / 9
const STAGE_HEIGHT_PX = 124

function cardJustifiedStyle(ratio = WIDE_RATIO) {
  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? Math.max(0.55, Math.min(2.1, ratio)) : WIDE_RATIO
  const basis = Math.max(96, Math.round(STAGE_HEIGHT_PX * safeRatio))
  const maxWidth = Math.round(basis * 1.48)
  return {
    flexGrow: Number(safeRatio.toFixed(2)),
    flexShrink: 1,
    flexBasis: `${basis}px`,
    minWidth: `${Math.min(basis, 92)}px`,
    maxWidth: `${maxWidth}px`,
  }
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
    <div
      draggable
      onDragStart={(e) => onDragStart(e, item)}
      onDragEnd={onDragEnd}
      onClick={() => onSelect(item)}
      style={cardJustifiedStyle(aspectRatio)}
      className={`group h-[152px] rounded-[3px] border overflow-hidden bg-zinc-900/60 hover:bg-zinc-900 transition-all cursor-pointer flex flex-col ${
        isDragging ? 'opacity-35 scale-95' : ''
      } ${
        selected ? 'border-emerald-500 ring-1 ring-emerald-500/40' : 'border-zinc-800 hover:border-zinc-600'
      }`}
    >
      {/* Strict uniform height stage (124px); flex-grow/shrink width adapts to 16:9 / 9:16 / etc. */}
      <div
        onMouseEnter={handleMouseEnter}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className="relative h-[124px] w-full shrink-0 bg-black overflow-hidden"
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
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-zinc-600">
            <Film className="w-5 h-5" />
            <span className="text-[9px]">Preview</span>
          </div>
        )}

        <div className="absolute top-1 left-1 flex items-center gap-1 pointer-events-none">
          <span className="px-1 py-0.5 rounded-[2px] bg-black/75 border border-zinc-800 text-[9px] font-mono text-sky-300 leading-none">
            {ext}
          </span>
          {proxyVideo && !isVertical && (
            <span className="px-1 py-0.5 rounded-[2px] bg-purple-950/80 border border-purple-800/70 text-[8px] text-purple-300 leading-none">
              PROXY
            </span>
          )}
        </div>

        <div className="absolute top-1 right-1 hidden group-hover:flex items-center gap-0.5">
          <button
            type="button"
            onClick={(e) => onRename(e, item)}
            title="Rename"
            className="p-1 rounded-[2px] bg-zinc-950/85 border border-zinc-700 text-zinc-300 hover:text-sky-400 cursor-pointer"
          >
            <Pencil className="w-2.5 h-2.5" />
          </button>
          <button
            type="button"
            onClick={(e) => onDelete(e, item)}
            title="Delete"
            className="p-1 rounded-[2px] bg-zinc-950/85 border border-zinc-700 text-zinc-300 hover:text-red-400 cursor-pointer"
          >
            <Trash2 className="w-2.5 h-2.5" />
          </button>
        </div>

        {!hovering && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-7 h-7 rounded-full bg-black/65 border border-zinc-700/70 flex items-center justify-center">
              <Play className="w-3 h-3 text-zinc-200 fill-zinc-200 ml-0.5" />
            </div>
          </div>
        )}

        {hovering && (
          <>
            <div
              className="absolute top-0 bottom-0 w-[1.5px] bg-emerald-400/90 pointer-events-none shadow"
              style={{ left: `${scrubPct}%` }}
            />
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-zinc-900/80 pointer-events-none">
              <div className="h-full bg-emerald-400" style={{ width: `${scrubPct}%` }} />
            </div>
          </>
        )}
      </div>

      <div className="h-[28px] shrink-0 px-1.5 flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 min-w-0">
          <GripVertical className="w-2.5 h-2.5 text-zinc-600 shrink-0" />
          <span className="text-[11px] text-zinc-200 truncate" title={item.name}>
            {item.name}
          </span>
        </div>
        {!isVertical && (
          <span className="text-[9px] text-zinc-500 shrink-0">{formatBytes(item.size)}</span>
        )}
      </div>
    </div>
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
    <div
      draggable
      onDragStart={(e) => onDragStart(e, item)}
      onDragEnd={onDragEnd}
      onClick={() => onSelect(item)}
      style={cardJustifiedStyle(aspectRatio)}
      className={`group h-[152px] rounded-[3px] border overflow-hidden bg-zinc-900/60 hover:bg-zinc-900 transition-all cursor-pointer flex flex-col ${
        isDragging ? 'opacity-35 scale-95' : ''
      } ${
        selected ? 'border-emerald-500 ring-1 ring-emerald-500/40' : 'border-zinc-800 hover:border-zinc-600'
      }`}
    >
      <div className="relative h-[124px] w-full shrink-0 bg-zinc-950 overflow-hidden flex items-center justify-center">
        <img
          src={rawFileUrl(item.path)}
          alt={item.name}
          loading="lazy"
          onLoad={(e) => {
            const nw = e.currentTarget.naturalWidth
            const nh = e.currentTarget.naturalHeight
            if (nw > 0 && nh > 0) setAspectRatio(nw / nh)
          }}
          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
        />
        <span className="absolute top-1 left-1 px-1 py-0.5 rounded-[2px] bg-black/75 border border-zinc-800 text-[9px] font-mono text-purple-300 leading-none">
          IMG
        </span>
        <div className="absolute top-1 right-1 hidden group-hover:flex items-center gap-0.5">
          <button
            type="button"
            onClick={(e) => onRename(e, item)}
            title="Rename"
            className="p-1 rounded-[2px] bg-zinc-950/85 border border-zinc-700 text-zinc-300 hover:text-sky-400 cursor-pointer"
          >
            <Pencil className="w-2.5 h-2.5" />
          </button>
          <button
            type="button"
            onClick={(e) => onDelete(e, item)}
            title="Delete"
            className="p-1 rounded-[2px] bg-zinc-950/85 border border-zinc-700 text-zinc-300 hover:text-red-400 cursor-pointer"
          >
            <Trash2 className="w-2.5 h-2.5" />
          </button>
        </div>
      </div>
      <div className="h-[28px] shrink-0 px-1.5 flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 min-w-0">
          <ImageIcon className="w-3 h-3 text-purple-400 shrink-0" />
          <span className="text-[11px] text-zinc-200 truncate" title={item.name}>
            {item.name}
          </span>
        </div>
        {!isVertical && (
          <span className="text-[9px] text-zinc-500 shrink-0">{formatBytes(item.size)}</span>
        )}
      </div>
    </div>
  )
}

function AudioGalleryCard({
  item,
  selected,
  isDragging,
  onSelect,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const audioRef = useRef(null)
  const [playing, setPlaying] = useState(false)

  const togglePlay = (e) => {
    e.stopPropagation()
    const a = audioRef.current
    if (!a) return
    if (a.paused) a.play().catch(() => {})
    else a.pause()
  }

  return (
    <div
      draggable
      onDragStart={(e) => onDragStart(e, item)}
      onDragEnd={onDragEnd}
      onClick={() => onSelect(item)}
      style={cardJustifiedStyle(1.35)}
      className={`group h-[152px] rounded-[3px] border overflow-hidden bg-zinc-900/60 hover:bg-zinc-900 transition-all cursor-pointer flex flex-col ${
        isDragging ? 'opacity-35 scale-95' : ''
      } ${
        selected ? 'border-emerald-500 ring-1 ring-emerald-500/40' : 'border-zinc-800 hover:border-zinc-600'
      }`}
    >
      <div className="relative h-[124px] w-full shrink-0 bg-zinc-950 flex flex-col items-center justify-center gap-2 px-3">
        <div className="flex items-end gap-1 h-7">
          {[40, 75, 55, 95, 65, 85, 45, 70, 90, 50, 60, 35].map((h, idx) => (
            <span
              key={idx}
              style={{ height: `${h}%` }}
              className={`w-1 rounded-[1px] transition-colors ${
                playing ? 'bg-amber-400 animate-pulse' : 'bg-amber-500/40 group-hover:bg-amber-400/70'
              }`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={togglePlay}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-amber-700/60 bg-amber-950/50 hover:bg-amber-950 text-[10px] text-amber-300 cursor-pointer"
        >
          {playing ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
          <span>{playing ? 'Pause' : 'Audition'}</span>
        </button>

        <audio
          ref={audioRef}
          src={rawFileUrl(item.path)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          className="hidden"
        />

        <span className="absolute top-1 left-1 px-1 py-0.5 rounded-[2px] bg-black/75 border border-zinc-800 text-[9px] font-mono text-amber-300 leading-none">
          AUDIO
        </span>

        <div className="absolute top-1 right-1 hidden group-hover:flex items-center gap-0.5">
          <button
            type="button"
            onClick={(e) => onRename(e, item)}
            title="Rename"
            className="p-1 rounded-[2px] bg-zinc-950/85 border border-zinc-700 text-zinc-300 hover:text-sky-400 cursor-pointer"
          >
            <Pencil className="w-2.5 h-2.5" />
          </button>
          <button
            type="button"
            onClick={(e) => onDelete(e, item)}
            title="Delete"
            className="p-1 rounded-[2px] bg-zinc-950/85 border border-zinc-700 text-zinc-300 hover:text-red-400 cursor-pointer"
          >
            <Trash2 className="w-2.5 h-2.5" />
          </button>
        </div>
      </div>

      <div className="h-[28px] shrink-0 px-1.5 flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 min-w-0">
          <Music className="w-3 h-3 text-amber-400 shrink-0" />
          <span className="text-[11px] text-zinc-200 truncate" title={item.name}>
            {item.name}
          </span>
        </div>
        <span className="text-[9px] text-zinc-500 shrink-0">{formatBytes(item.size)}</span>
      </div>
    </div>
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
    // Specific type tabs (Videos/Audio/Images/Scripts) search recursively inside the current folder
    // On "All": show direct files if present, or fall back to all nested project/folder media so nothing looks hidden
    const pool = filter === 'all' ? (directFiles.length > 0 ? directFiles : allNestedFiles) : allNestedFiles
    if (filter === 'all') return pool
    if (filter === 'text') return pool.filter((f) => f.kind === 'text' || f.kind === 'subtitle')
    return pool.filter((f) => f.kind === filter)
  }, [directFiles, allNestedFiles, filter])

  const showingNested = filter !== 'all' || (directFiles.length === 0 && allNestedFiles.length > 0)

  // Build clickable breadcrumb segments inside the opened project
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
    setBusy(true)
    try {
      const res = await fetch(`${API_URL}/api/projects/file`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: `${currentNode.path}/${name.trim()}`, content: '' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to create file')
      await onRefresh()
      if (onNotify) onNotify(`Created file "${name.trim()}"`, 'success')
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
      if (selectedFile?.path === item.path) setSelectedFile(null)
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

    // Compact ~1/10th-size semi-transparent drag ghost so folders & tools stay fully visible
    try {
      const ghost = document.createElement('div')
      ghost.style.position = 'fixed'
      ghost.style.top = '-9999px'
      ghost.style.left = '-9999px'
      ghost.style.pointerEvents = 'none'
      ghost.style.display = 'inline-flex'
      ghost.style.alignItems = 'center'
      ghost.style.gap = '6px'
      ghost.style.maxWidth = '136px'
      ghost.style.padding = '4px 8px'
      ghost.style.borderRadius = '2px'
      ghost.style.background = 'rgba(24, 24, 27, 0.72)'
      ghost.style.border = '1px solid rgba(52, 211, 153, 0.7)'
      ghost.style.color = '#f4f4f5'
      ghost.style.fontSize = '10px'
      ghost.style.fontFamily = 'ui-sans-serif, system-ui, sans-serif'
      ghost.style.whiteSpace = 'nowrap'
      ghost.style.overflow = 'hidden'
      ghost.style.textOverflow = 'ellipsis'
      ghost.style.opacity = '0.78'
      ghost.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.45)'

      const dot = document.createElement('span')
      dot.style.width = '6px'
      dot.style.height = '6px'
      dot.style.borderRadius = '9999px'
      dot.style.flexShrink = '0'
      dot.style.background =
        item.type === 'folder'
          ? '#34d399'
          : item.kind === 'video'
          ? '#38bdf8'
          : item.kind === 'audio'
          ? '#fbbf24'
          : item.kind === 'image'
          ? '#c084fc'
          : '#a1a1aa'

      const label = document.createElement('span')
      label.textContent = item.name
      label.style.overflow = 'hidden'
      label.style.textOverflow = 'ellipsis'

      ghost.appendChild(dot)
      ghost.appendChild(label)
      document.body.appendChild(ghost)
      e.dataTransfer.setDragImage(ghost, 14, 12)
      requestAnimationFrame(() => ghost.remove())
    } catch {
      // Fall back to default browser drag image if unsupported
    }
  }

  const handleItemDragEnd = () => {
    setDraggingPath('')
    setDropTargetPath('')
  }

  const handleMoveToFolder = async (e, targetFolderPath) => {
    e.preventDefault()
    e.stopPropagation()
    setDropTargetPath('')

    // Support OS external file drop onto a folder card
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
      className={`space-y-4 rounded-[3px] transition-colors ${
        externalDropHover ? 'ring-2 ring-emerald-500/60 bg-emerald-950/10 p-2' : ''
      }`}
    >
      {/* Navigation Breadcrumb & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-zinc-800/80">
        <div className="flex items-center gap-1 min-w-0 flex-wrap">
          {canGoUp && (
            <button
              type="button"
              onClick={() => setActiveFolder(parentFolderPath)}
              onDragOver={(e) => {
                e.preventDefault()
                setDropTargetPath(parentFolderPath)
              }}
              onDragLeave={() => setDropTargetPath('')}
              onDrop={(e) => handleMoveToFolder(e, parentFolderPath)}
              title="Up to parent folder (or drop files here to move up)"
              className={`p-1 rounded-[2px] border mr-1 cursor-pointer ${
                dropTargetPath === parentFolderPath
                  ? 'border-emerald-500 bg-emerald-950/60 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700 text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
          )}

          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1
            const isDrop = dropTargetPath === crumb.path
            return (
              <div key={crumb.path} className="flex items-center gap-1">
                {idx > 0 && <ChevronRight className="w-3 h-3 text-zinc-600" />}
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
                  className={`px-1.5 py-0.5 rounded-[2px] text-xs cursor-pointer ${
                    isDrop
                      ? 'bg-emerald-600/30 text-emerald-200 ring-1 ring-emerald-500'
                      : isLast
                      ? 'font-semibold text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                  }`}
                >
                  {crumb.label}
                </button>
              </div>
            )
          })}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCreateSubfolder}
            disabled={busy}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-900 hover:border-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5 text-emerald-400" />
            <span>+ Folder</span>
          </button>
          <button
            type="button"
            onClick={handleCreateFile}
            disabled={busy}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-900 hover:border-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
          >
            <FilePlus className="w-3.5 h-3.5 text-sky-400" />
            <span>+ File</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-900 hover:border-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-amber-400" />
            <span>Upload</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={busy}
            title="Sync from disk"
            className="p-1.5 rounded-[2px] border border-zinc-800 bg-zinc-900 hover:border-zinc-700 text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          </button>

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

      {/* Subfolders Grid + Back Arrow Box (Drag & Drop targets!) */}
      {(subfolders.length > 0 || canGoUp) && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Folders ({subfolders.length})
            </h3>
            <span className="text-[10px] text-zinc-600">
              Drop files onto any folder card to move them
            </span>
          </div>

          <div className="flex flex-wrap gap-2 items-stretch">
            {/* Back Arrow Box on the left of folder boxes (also works as a drop target to move files up!) */}
            {canGoUp && (
              <button
                type="button"
                onClick={() => setActiveFolder(parentFolderPath)}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDropTargetPath(parentFolderPath)
                }}
                onDragLeave={() => setDropTargetPath('')}
                onDrop={(e) => handleMoveToFolder(e, parentFolderPath)}
                title={`Back to ${parentCrumb?.label || 'parent folder'} (or drop files here to move up)`}
                className={`group w-[112px] shrink-0 rounded-[3px] border border-dashed p-2.5 flex flex-col justify-between gap-2.5 text-left transition-all cursor-pointer select-none ${
                  dropTargetPath === parentFolderPath
                    ? 'border-emerald-500 bg-emerald-950/40 ring-1 ring-emerald-500/60 scale-[1.02]'
                    : 'border-zinc-800 hover:border-zinc-600 bg-zinc-950/60 hover:bg-zinc-900'
                }`}
              >
                <div className="w-8 h-8 rounded-[2px] border border-zinc-800 group-hover:border-zinc-700 bg-zinc-900 flex items-center justify-center shrink-0">
                  <ArrowLeft className="w-4 h-4 text-zinc-300 group-hover:text-emerald-400 group-hover:-translate-x-0.5 transition-transform" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-medium text-zinc-300 group-hover:text-zinc-100">
                    Back
                  </p>
                  <p
                    className={`text-[10px] truncate ${
                      dropTargetPath === parentFolderPath ? 'text-emerald-300 font-medium' : 'text-zinc-500'
                    }`}
                  >
                    {dropTargetPath === parentFolderPath
                      ? 'Move up'
                      : parentCrumb?.label || 'Parent'}
                  </p>
                </div>
              </button>
            )}

            {subfolders.map((folder) => {
              const isDrop = dropTargetPath === folder.path
              const { files: fileCount, subfolders: subCount } = countFolderStats(folder)
              return (
                <div
                  key={folder.path}
                  draggable
                  onDragStart={(e) => handleItemDragStart(e, folder)}
                  onDragEnd={handleItemDragEnd}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDropTargetPath(folder.path)
                  }}
                  onDragLeave={() => setDropTargetPath('')}
                  onDrop={(e) => handleMoveToFolder(e, folder.path)}
                  onClick={() => setActiveFolder(folder.path)}
                  className={`group relative w-[128px] shrink-0 rounded-[3px] border p-2.5 flex flex-col justify-between gap-2.5 transition-all cursor-pointer select-none ${
                    isDrop
                      ? 'border-emerald-500 bg-emerald-950/40 ring-1 ring-emerald-500/60 scale-[1.02]'
                      : 'border-zinc-800 bg-zinc-900/55 hover:bg-zinc-900 hover:border-zinc-600'
                  }`}
                >
                  {/* Top Row: Folder Icon + File Count Badge / Hover Actions */}
                  <div className="flex items-start justify-between gap-1">
                    <div className="w-8 h-8 rounded-[2px] border border-zinc-800/90 bg-zinc-950 flex items-center justify-center shrink-0">
                      <Folder className="w-4 h-4 text-emerald-400" />
                    </div>

                    {/* Count Badge (hides on hover to show Rename/Delete) */}
                    <span
                      className={`group-hover:hidden px-1.5 py-0.5 rounded-[2px] border text-[10px] font-mono leading-none ${
                        fileCount > 0
                          ? 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-500'
                      }`}
                    >
                      {fileCount}
                    </span>

                    <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => handleRename(e, folder)}
                        title="Rename"
                        className="p-1 rounded-[2px] bg-zinc-950/90 border border-zinc-800 text-zinc-400 hover:text-sky-400 cursor-pointer"
                      >
                        <Pencil className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDelete(e, folder)}
                        title="Delete"
                        className="p-1 rounded-[2px] bg-zinc-950/90 border border-zinc-800 text-zinc-400 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>

                  {/* Bottom: Folder Name + File / Subfolder Count */}
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-medium text-zinc-200 truncate" title={folder.name}>
                      {folder.name}
                    </p>
                    <p className={`text-[10px] truncate ${isDrop ? 'text-emerald-300 font-medium' : 'text-zinc-500'}`}>
                      {isDrop
                        ? 'Drop to move'
                        : subCount > 0
                        ? `${fileCount} ${fileCount === 1 ? 'file' : 'files'} · ${subCount} sub`
                        : `${fileCount} ${fileCount === 1 ? 'file' : 'files'}`}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Media Gallery Section (Videos, Images, Audio, Scripts, Subtitles) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Media Gallery ({files.length})
            </h3>
            {showingNested && files.length > 0 && (
              <span className="text-[10px] text-zinc-600">· including subfolders</span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-2 py-0.5 rounded-[2px] border text-[11px] cursor-pointer ${
                  filter === f.id
                    ? 'border-emerald-700/80 bg-emerald-950/50 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {files.length === 0 ? (
          <div className="rounded-[3px] border border-dashed border-zinc-800 bg-zinc-900/20 py-10 px-4 text-center space-y-1.5">
            <p className="text-xs text-zinc-400">
              {children.length === 0
                ? 'This folder is empty.'
                : 'No media files match this filter in the current folder.'}
            </p>
            <p className="text-[11px] text-zinc-600">
              Drop files from your computer here, click Upload, or open a subfolder above.
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 items-start">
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

              // Text, Subtitles, and Other Files
              const isSub = item.kind === 'subtitle'
              return (
                <div
                  key={item.path}
                  draggable
                  onDragStart={(e) => handleItemDragStart(e, item)}
                  onDragEnd={handleItemDragEnd}
                  onClick={() => setSelectedFile(item)}
                  style={cardJustifiedStyle(1.15)}
                  className={`group h-[152px] rounded-[3px] border overflow-hidden bg-zinc-900/60 hover:bg-zinc-900 transition-all cursor-pointer flex flex-col ${
                    isDragging ? 'opacity-35 scale-95' : ''
                  } ${
                    isSelected
                      ? 'border-emerald-500 ring-1 ring-emerald-500/40'
                      : 'border-zinc-800 hover:border-zinc-600'
                  }`}
                >
                  <div className="relative h-[124px] w-full shrink-0 bg-zinc-950 flex flex-col items-center justify-center gap-1.5 p-2">
                    {isSub ? (
                      <Subtitles className="w-6 h-6 text-emerald-400/80" />
                    ) : item.kind === 'text' ? (
                      <FileText className="w-6 h-6 text-sky-400/80" />
                    ) : (
                      <File className="w-6 h-6 text-zinc-500" />
                    )}
                    <span className="text-[9px] font-mono uppercase text-zinc-500">
                      {item.name.includes('.') ? `.${item.name.split('.').pop()}` : item.kind}
                    </span>

                    <div className="absolute top-1 right-1 hidden group-hover:flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={(e) => handleRename(e, item)}
                        title="Rename"
                        className="p-1 rounded-[2px] bg-zinc-950/85 border border-zinc-700 text-zinc-300 hover:text-sky-400 cursor-pointer"
                      >
                        <Pencil className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDelete(e, item)}
                        title="Delete"
                        className="p-1 rounded-[2px] bg-zinc-950/85 border border-zinc-700 text-zinc-300 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>
                  <div className="h-[28px] shrink-0 px-1.5 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <GripVertical className="w-2.5 h-2.5 text-zinc-600 shrink-0" />
                      <span className="text-[11px] text-zinc-200 truncate" title={item.name}>
                        {item.name}
                      </span>
                    </div>
                    <span className="text-[9px] text-zinc-500 shrink-0">{formatBytes(item.size)}</span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
