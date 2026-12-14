import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  File,
  FileText,
  Film,
  Folder,
  FolderDown,
  Image as ImageIcon,
  Loader2,
  Music,
  RefreshCw,
  Search,
  Settings,
  Subtitles,
  X,
} from 'lucide-react'
import { API_URL, formatBytes } from '../../api/client.js'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: 'image', label: 'Image' },
  { id: 'text', label: 'Text' },
]

function inboxRawUrl(relPath) {
  return `${API_URL}/api/inbox/raw?path=${encodeURIComponent(relPath)}`
}

function shortAutoDest(kind) {
  switch (kind) {
    case 'video':
      return 'Videos/Downloads'
    case 'audio':
      return 'Audio/Music'
    case 'image':
      return 'Images/Assets'
    case 'subtitle':
      return 'Subtitles'
    default:
      return 'Scripts'
  }
}

function KindIcon({ kind }) {
  switch (kind) {
    case 'video':
      return <Film className="w-4 h-4 text-sky-400 shrink-0" />
    case 'audio':
      return <Music className="w-4 h-4 text-amber-400 shrink-0" />
    case 'image':
      return <ImageIcon className="w-4 h-4 text-purple-400 shrink-0" />
    case 'subtitle':
      return <Subtitles className="w-4 h-4 text-emerald-400 shrink-0" />
    case 'text':
      return <FileText className="w-4 h-4 text-sky-300 shrink-0" />
    default:
      return <File className="w-4 h-4 text-zinc-400 shrink-0" />
  }
}

export default function GlobalInboxDeck({
  currentProject,
  activeFolder,
  inboxVersion,
  onClose,
  onOpenSettings,
  onRefreshProjects,
  onNotify,
}) {
  const [subpath, setSubpath] = useState('')
  const [kindFilter, setKindFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [destMode, setDestMode] = useState('auto') // 'auto' | 'current'
  const [convertMov, setConvertMov] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [data, setData] = useState(null)
  const [busyPath, setBusyPath] = useState('')

  const loadInbox = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams({
        subpath,
        kind: kindFilter,
        limit: '150',
      })
      const res = await fetch(`${API_URL}/api/inbox/files?${qs.toString()}`)
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.detail || 'Failed to read Global Downloads folder')
      setData(json)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [subpath, kindFilter])

  useEffect(() => {
    loadInbox()
  }, [loadInbox, inboxVersion])

  // Relative subfolder inside currentProject when user selects "Current Open Folder"
  const currentProjectSubfolder = useMemo(() => {
    if (!currentProject || !activeFolder) return ''
    if (activeFolder === currentProject.path) return ''
    if (activeFolder.startsWith(`${currentProject.path}/`)) {
      return activeFolder.slice(currentProject.path.length + 1)
    }
    return ''
  }, [currentProject, activeFolder])

  const filteredFolders = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = data?.folders || []
    return q ? list.filter((f) => f.name.toLowerCase().includes(q)) : list
  }, [data, search])

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = data?.files || []
    return q ? list.filter((f) => f.name.toLowerCase().includes(q)) : list
  }, [data, search])

  const handleGoUp = () => {
    if (!subpath) return
    const parts = subpath.split('/').filter(Boolean)
    parts.pop()
    setSubpath(parts.join('/'))
  }

  const handleTransfer = async (item, mode) => {
    if (!currentProject) return
    setBusyPath(item.path)
    try {
      const res = await fetch(`${API_URL}/api/inbox/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_rel_path: item.path,
          project_path: currentProject.path,
          target_subfolder: destMode === 'current' ? currentProjectSubfolder : '',
          mode,
          convert_to_mov: item.kind === 'video' ? convertMov : false,
          mov_profile: 'davinci_dnxhr',
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.detail || `Failed to ${mode} item`)

      await onRefreshProjects()
      if (mode === 'move') {
        await loadInbox()
      }
      const verb = mode === 'move' ? 'Moved' : 'Copied'
      const movNote = json.converted_to_mov ? ' (converted to .mov)' : ''
      if (onNotify) {
        onNotify(`${verb} "${json.name}" → ${json.destination_folder}${movNote}`, 'success')
      }
    } catch (err) {
      if (onNotify) onNotify(err.message, 'error')
    } finally {
      setBusyPath('')
    }
  }

  return (
    <section className="rounded-[3px] border border-zinc-800 bg-zinc-900/70 px-3 py-2.5 space-y-2">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FolderDown className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-xs font-semibold text-zinc-100 shrink-0">Global Downloads</span>
          <span
            className="text-[11px] font-mono text-zinc-400 truncate max-w-[260px]"
            title={data?.root || ''}
          >
            {data?.root ? `${data.root}${subpath ? `/${subpath}` : ''}` : '...'}
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300 shrink-0 cursor-pointer"
            title="Change watched Global Downloads folder in Preferences"
          >
            <Settings className="w-3 h-3" />
            <span>Change</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {/* Destination Mode */}
          <select
            value={destMode}
            onChange={(e) => setDestMode(e.target.value)}
            title="Where Copy/Move saves files inside your project"
            className="px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-950 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-500"
          >
            <option value="auto">Auto by Type (Img→Images, Vid→Videos, Aud→Audio)</option>
            <option value="current">
              Current Folder ({currentProjectSubfolder || currentProject?.name || 'Root'})
            </option>
          </select>

          <label
            title="Automatically convert imported .mp4/.mkv/.webm videos into DaVinci Resolve .mov"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-950 text-[11px] text-zinc-300 cursor-pointer select-none"
          >
            <input
              type="checkbox"
              checked={convertMov}
              onChange={(e) => setConvertMov(e.target.checked)}
              className="accent-emerald-500"
            />
            <span>Auto .mov</span>
          </label>

          <button
            type="button"
            onClick={loadInbox}
            disabled={loading}
            title="Refresh Global Downloads folder"
            className="p-1 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Close Global Downloads bar"
            className="p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Filter + Search Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {subpath && (
            <button
              type="button"
              onClick={handleGoUp}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 mr-1 cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Up</span>
            </button>
          )}
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setKindFilter(f.id)}
              className={`px-2 py-0.5 rounded-[2px] border text-[11px] cursor-pointer ${
                kindFilter === f.id
                  ? 'border-sky-700/80 bg-sky-950/60 text-sky-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter downloads..."
            className="w-40 sm:w-48 pl-6 pr-2 py-0.5 rounded-[2px] border border-zinc-800 bg-zinc-950 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-[2px] border border-red-900/70 bg-red-950/40 px-2.5 py-1.5 text-xs text-red-300">
          {error}
        </div>
      )}

      {data && !data.exists ? (
        <div className="rounded-[2px] border border-dashed border-zinc-800 bg-zinc-950/50 py-5 text-center space-y-1.5">
          <p className="text-xs text-zinc-400">Global Downloads folder not found: {data.root}</p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-2.5 py-1 rounded-[2px] border border-sky-700 bg-sky-950/60 text-xs text-sky-300 cursor-pointer"
          >
            Select Folder in Preferences
          </button>
        </div>
      ) : (
        <div className="max-h-[210px] overflow-y-auto pr-0.5">
          {filteredFolders.length === 0 && filteredFiles.length === 0 ? (
            <div className="rounded-[2px] border border-zinc-800/70 bg-zinc-950/40 py-5 text-center text-xs text-zinc-500">
              {loading ? 'Scanning Global Downloads...' : 'No matching files in this folder.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
              {/* Subfolders inside Global Downloads */}
              {filteredFolders.map((folder) => {
                const isBusy = busyPath === folder.path
                return (
                  <div
                    key={folder.path}
                    className="rounded-[2px] border border-zinc-800 bg-zinc-950/80 hover:border-zinc-700 p-2 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => setSubpath(folder.path)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
                    >
                      <Folder className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span className="text-xs text-zinc-200 group-hover:text-white truncate">
                        {folder.name}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={Boolean(busyPath)}
                        onClick={() => handleTransfer(folder, 'copy')}
                        title="Copy entire folder into current project"
                        className="px-1.5 py-0.5 rounded-[2px] border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-[10px] text-zinc-300 cursor-pointer disabled:opacity-40"
                      >
                        {isBusy ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : 'Copy'}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyPath)}
                        onClick={() => handleTransfer(folder, 'move')}
                        title="Move entire folder into current project"
                        className="px-1.5 py-0.5 rounded-[2px] border border-emerald-800/70 bg-emerald-950/50 hover:bg-emerald-950 text-[10px] text-emerald-300 cursor-pointer disabled:opacity-40"
                      >
                        Move
                      </button>
                    </div>
                  </div>
                )
              })}

              {/* Files inside Global Downloads (newest first!) */}
              {filteredFiles.map((item) => {
                const isBusy = busyPath === item.path
                const targetHint =
                  destMode === 'current'
                    ? currentProjectSubfolder || currentProject?.name || 'Root'
                    : shortAutoDest(item.kind)

                return (
                  <div
                    key={item.path}
                    className="rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 p-2 flex items-center gap-2.5"
                  >
                    {/* Compact Thumb / Icon */}
                    <div className="w-11 h-11 rounded-[2px] border border-zinc-800 bg-zinc-900 overflow-hidden flex items-center justify-center shrink-0">
                      {item.kind === 'image' ? (
                        <img
                          src={inboxRawUrl(item.path)}
                          alt={item.name}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <KindIcon kind={item.kind} />
                      )}
                    </div>

                    {/* Metadata + Copy / Move buttons */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-[11px] font-medium text-zinc-200 truncate" title={item.name}>
                        {item.name}
                      </p>
                      <div className="flex items-center justify-between gap-1 text-[10px] text-zinc-500">
                        <span>{formatBytes(item.size)}</span>
                        <span className="truncate text-zinc-600" title={`Target: ${targetHint}`}>
                          → {targetHint}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 pt-0.5">
                        <button
                          type="button"
                          disabled={Boolean(busyPath)}
                          onClick={() => handleTransfer(item, 'copy')}
                          title={`Copy to ${currentProject?.name} (${targetHint})`}
                          className="flex-1 inline-flex items-center justify-center gap-1 py-0.5 px-1.5 rounded-[2px] border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-[10px] text-zinc-200 cursor-pointer disabled:opacity-40"
                        >
                          {isBusy ? (
                            <Loader2 className="w-2.5 h-2.5 animate-spin" />
                          ) : (
                            <Copy className="w-2.5 h-2.5" />
                          )}
                          <span>Copy</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyPath)}
                          onClick={() => handleTransfer(item, 'move')}
                          title={`Move to ${currentProject?.name} (${targetHint})`}
                          className="flex-1 inline-flex items-center justify-center gap-1 py-0.5 px-1.5 rounded-[2px] border border-emerald-700/70 bg-emerald-950/60 hover:bg-emerald-900/60 text-[10px] text-emerald-300 cursor-pointer disabled:opacity-40"
                        >
                          <ArrowRight className="w-2.5 h-2.5" />
                          <span>Move</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
