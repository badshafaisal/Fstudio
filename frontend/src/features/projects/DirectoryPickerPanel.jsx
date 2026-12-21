import { useCallback, useEffect, useState } from 'react'
import { ArrowUp, Check, Cloud, Folder, FolderPlus, HardDrive, RefreshCw } from 'lucide-react'
import { API_URL } from '../../api/client.js'
import { Alert, Button, IconButton } from '../../components/ui'

export default function DirectoryPickerPanel({
  initialPath = '',
  selectLabel = 'Use This Folder',
  onSelect,
  onClose,
}) {
  const [browsing, setBrowsing] = useState(false)
  const [browseData, setBrowseData] = useState(null)
  const [error, setError] = useState('')

  const loadDir = useCallback(async (targetPath = '') => {
    setBrowsing(true)
    setError('')
    try {
      const qs = targetPath ? `?path=${encodeURIComponent(targetPath)}` : ''
      const res = await fetch(`${API_URL}/api/settings/browse-dirs${qs}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to browse directory')
      setBrowseData(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setBrowsing(false)
    }
  }, [])

  useEffect(() => {
    loadDir(initialPath)
  }, [initialPath, loadDir])

  const handleCreateFolder = async () => {
    if (!browseData?.current_path) return
    const name = window.prompt(`Create new folder inside "${browseData.current_path}":`)
    if (!name || !name.trim()) return
    setBrowsing(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/settings/create-dir`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parent_path: browseData.current_path, name: name.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to create folder')
      await loadDir(data.path)
    } catch (err) {
      setError(err.message)
      setBrowsing(false)
    }
  }

  return (
    <div className="rounded-[var(--radius-sm)] border border-line bg-panel p-3 space-y-2.5">
      {/* Quick Roots (includes auto-detected rclone / Google Drive mounts!) */}
      {browseData?.quick_roots?.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {browseData.quick_roots.map((root) => {
            const isCloud = root.label.startsWith('☁')
            return (
              <Button
                key={root.path}
                size="xs"
                variant={isCloud ? 'info' : 'subtle'}
                icon={isCloud ? Cloud : HardDrive}
                onClick={() => loadDir(root.path)}
                title={root.path}
              >
                {root.label.replace(/^☁\s*/, '')}
              </Button>
            )
          })}
        </div>
      )}

      {/* Current Path Bar */}
      <div className="flex items-center gap-1.5">
        <IconButton
          size="xs"
          variant="secondary"
          icon={ArrowUp}
          label="Parent folder"
          disabled={!browseData?.parent_path || browsing}
          onClick={() => browseData?.parent_path && loadDir(browseData.parent_path)}
        />
        <div
          className="flex-1 min-w-0 px-2 py-1 rounded-[var(--radius-xs)] bg-input border border-line-subtle font-mono text-[11px] text-ink truncate"
          title={browseData?.current_path || ''}
        >
          {browseData?.current_path || 'Loading...'}
        </div>
        <IconButton
          size="xs"
          variant="ghost"
          icon={FolderPlus}
          label="New subfolder here"
          disabled={browsing || !browseData?.current_path}
          onClick={handleCreateFolder}
        />
        <IconButton
          size="xs"
          variant="ghost"
          icon={RefreshCw}
          label="Refresh folder"
          disabled={browsing}
          onClick={() => loadDir(browseData?.current_path || '')}
        />
      </div>

      {error && (
        <Alert tone="error" compact>
          {error}
        </Alert>
      )}

      {/* Subfolder List */}
      <div className="max-h-44 overflow-y-auto rounded-[var(--radius-xs)] border border-line-subtle bg-input divide-y divide-line-subtle">
        {browsing && !browseData ? (
          <p className="p-3 text-[11px] text-ink-muted text-center">Reading folders...</p>
        ) : (browseData?.folders || []).length === 0 ? (
          <p className="p-3 text-[11px] text-ink-muted text-center">No subfolders inside this directory.</p>
        ) : (
          (browseData?.folders || []).map((folder) => (
            <div
              key={folder.path}
              className="px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-hover transition-colors"
            >
              <button
                type="button"
                onClick={() => loadDir(folder.path)}
                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                title={`Open ${folder.path}`}
              >
                <Folder className="w-3.5 h-3.5 text-accent shrink-0" />
                <span className="text-xs text-ink truncate">{folder.name}</span>
              </button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => onSelect?.(folder.path)}
                title={`Pick ${folder.path}`}
              >
                Pick
              </Button>
            </div>
          ))
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        {onClose ? (
          <Button size="xs" variant="ghost" onClick={onClose}>
            Hide Browser
          </Button>
        ) : (
          <span />
        )}
        <Button
          size="xs"
          variant="primary"
          icon={Check}
          disabled={!browseData?.current_path}
          onClick={() => browseData?.current_path && onSelect?.(browseData.current_path)}
        >
          {selectLabel}
        </Button>
      </div>
    </div>
  )
}
