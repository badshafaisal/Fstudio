import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Folder,
  FolderDown,
  Loader2,
  RefreshCw,
  Settings,
} from 'lucide-react'
import { API_URL, formatBytes } from '../../api/client.js'
import { ToolDeckShell } from '../../components/layout'
import {
  Alert,
  Button,
  Checkbox,
  EmptyState,
  IconButton,
  MediaKindIcon,
  PillTabs,
  SearchInput,
  Select,
} from '../../components/ui'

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
  const [destMode, setDestMode] = useState('auto')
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

  const pathSubtitle = data?.root ? `${data.root}${subpath ? `/${subpath}` : ''}` : '...'

  return (
    <ToolDeckShell
      title="Global Downloads"
      subtitle={pathSubtitle}
      icon={FolderDown}
      iconClassName="text-info"
      onClose={onClose}
      headerExtra={
        <>
          <Button
            variant="ghost"
            size="xs"
            icon={Settings}
            iconClassName="w-3 h-3 text-info"
            onClick={onOpenSettings}
            title="Change watched Global Downloads folder in Preferences"
            className="!text-info"
          >
            Change
          </Button>

          <Select
            size="xs"
            value={destMode}
            onChange={(e) => setDestMode(e.target.value)}
            title="Where Copy/Move saves files inside your project"
          >
            <option value="auto">Auto by Type (Img→Images, Vid→Videos, Aud→Audio)</option>
            <option value="current">
              Current Folder ({currentProjectSubfolder || currentProject?.name || 'Root'})
            </option>
          </Select>

          <div className="px-2 py-1 rounded-[var(--radius-xs)] border border-line-subtle bg-input">
            <Checkbox
              label="Auto .mov"
              checked={convertMov}
              onChange={(e) => setConvertMov(e.target.checked)}
              title="Automatically convert imported .mp4/.mkv/.webm videos into DaVinci Resolve .mov"
              className="text-[11px]"
            />
          </div>

          <IconButton
            variant="subtle"
            size="xs"
            onClick={loadInbox}
            disabled={loading}
            title="Refresh Global Downloads folder"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </IconButton>
        </>
      }
    >
      {/* Filter + Search Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {subpath && (
            <Button variant="secondary" size="xs" icon={ArrowLeft} onClick={handleGoUp}>
              Up
            </Button>
          )}
          <PillTabs
            segmented
            tone="info"
            options={FILTERS}
            value={kindFilter}
            onChange={setKindFilter}
          />
        </div>

        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter downloads..."
          className="w-40 sm:w-48"
        />
      </div>

      {error && (
        <Alert tone="error" compact>
          {error}
        </Alert>
      )}

      {data && !data.exists ? (
        <EmptyState
          compact
          title={`Global Downloads folder not found: ${data.root}`}
          action={
            <Button variant="info" size="sm" onClick={onOpenSettings}>
              Select Folder in Preferences
            </Button>
          }
        />
      ) : (
        <div className="max-h-[210px] overflow-y-auto pr-0.5">
          {filteredFolders.length === 0 && filteredFiles.length === 0 ? (
            <EmptyState
              compact
              dashed={false}
              title={loading ? 'Scanning Global Downloads...' : 'No matching files in this folder.'}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
              {filteredFolders.map((folder) => {
                const isBusy = busyPath === folder.path
                return (
                  <div
                    key={folder.path}
                    className="studio-card p-2 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => setSubpath(folder.path)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
                    >
                      <Folder className="w-4 h-4 text-accent shrink-0" />
                      <span className="text-xs text-ink group-hover:text-accent truncate transition-colors">
                        {folder.name}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="secondary"
                        size="xs"
                        disabled={Boolean(busyPath)}
                        onClick={() => handleTransfer(folder, 'copy')}
                        title="Copy entire folder into current project"
                        className="text-[10px] px-1.5"
                      >
                        {isBusy ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : 'Copy'}
                      </Button>
                      <Button
                        variant="primary"
                        size="xs"
                        disabled={Boolean(busyPath)}
                        onClick={() => handleTransfer(folder, 'move')}
                        title="Move entire folder into current project"
                        className="text-[10px] px-1.5"
                      >
                        Move
                      </Button>
                    </div>
                  </div>
                )
              })}

              {filteredFiles.map((item) => {
                const isBusy = busyPath === item.path
                const targetHint =
                  destMode === 'current'
                    ? currentProjectSubfolder || currentProject?.name || 'Root'
                    : shortAutoDest(item.kind)

                return (
                  <div key={item.path} className="studio-card p-2 flex items-center gap-2.5">
                    <div className="w-11 h-11 rounded-[var(--radius-xs)] border border-line-subtle bg-input overflow-hidden flex items-center justify-center shrink-0">
                      {item.kind === 'image' ? (
                        <img
                          src={inboxRawUrl(item.path)}
                          alt={item.name}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <MediaKindIcon kind={item.kind} />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-[11px] font-medium text-ink truncate" title={item.name}>
                        {item.name}
                      </p>
                      <div className="flex items-center justify-between gap-1 text-[10px] text-ink-muted">
                        <span>{formatBytes(item.size)}</span>
                        <span className="truncate" title={`Target: ${targetHint}`}>
                          → {targetHint}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 pt-0.5">
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={Boolean(busyPath)}
                          onClick={() => handleTransfer(item, 'copy')}
                          title={`Copy to ${currentProject?.name} (${targetHint})`}
                          className="flex-1 text-[10px] px-1.5"
                        >
                          {isBusy ? (
                            <Loader2 className="w-2.5 h-2.5 animate-spin" />
                          ) : (
                            <Copy className="w-2.5 h-2.5" />
                          )}
                          <span>Copy</span>
                        </Button>
                        <Button
                          variant="primary"
                          size="xs"
                          disabled={Boolean(busyPath)}
                          onClick={() => handleTransfer(item, 'move')}
                          title={`Move to ${currentProject?.name} (${targetHint})`}
                          className="flex-1 text-[10px] px-1.5"
                        >
                          <ArrowRight className="w-2.5 h-2.5" />
                          <span>Move</span>
                        </Button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </ToolDeckShell>
  )
}
