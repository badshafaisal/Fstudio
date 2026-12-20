import { useMemo, useState } from 'react'
import { ArrowUpDown, FolderOpen, Minimize2, ShieldAlert, Trash2 } from 'lucide-react'
import { formatBytes } from '../../api/client.js'
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  MediaKindIcon,
  Panel,
} from '../../components/ui'
import { formatShortDate } from './formatters.js'

export function LargestFilesTable({
  title = 'Largest Files',
  subtitle = '',
  files = [],
  showProjectColumn = false,
  canCompress = false,
  busyAction = '',
  onOpenFile,
  onCompressFile,
  onDeleteFile,
}) {
  const [sortBy, setSortBy] = useState('size')
  const [sortDir, setSortDir] = useState('desc')
  const [pendingDelete, setPendingDelete] = useState(null)

  const sortedFiles = useMemo(() => {
    const list = [...files]
    list.sort((a, b) => {
      let cmp = 0
      if (sortBy === 'name') cmp = String(a.name).localeCompare(String(b.name))
      else if (sortBy === 'modified') cmp = (a.modified || 0) - (b.modified || 0)
      else cmp = (a.size_bytes || 0) - (b.size_bytes || 0)
      return sortDir === 'asc' ? cmp : -cmp
    })
    return list
  }, [files, sortBy, sortDir])

  const toggleSort = (key) => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortBy(key)
      setSortDir(key === 'name' ? 'asc' : 'desc')
    }
  }

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return
    const target = pendingDelete
    setPendingDelete(null)
    await onDeleteFile?.(target.path)
  }

  return (
    <Panel className="p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-ink">{title}</h3>
          {subtitle && <p className="text-[11px] text-ink-muted mt-0.5">{subtitle}</p>}
        </div>
        {files.length > 1 && (
          <div className="flex items-center gap-1">
            {[
              { id: 'size', label: 'Size' },
              { id: 'name', label: 'Name' },
              { id: 'modified', label: 'Date' },
            ].map((col) => (
              <Button
                key={col.id}
                size="xs"
                variant={sortBy === col.id ? 'primary' : 'ghost'}
                icon={ArrowUpDown}
                onClick={() => toggleSort(col.id)}
              >
                {col.label}
              </Button>
            ))}
          </div>
        )}
      </div>

      {sortedFiles.length === 0 ? (
        <EmptyState compact dashed={false} title="No files found yet." />
      ) : (
        <div className="divide-y divide-line-subtle border border-line-subtle rounded-[var(--radius-sm)] bg-surface overflow-hidden">
          {sortedFiles.map((file) => {
            const isDeleting = busyAction === `del:${file.path}`
            const displayFolder = showProjectColumn
              ? file.folder_path
              : file.folder_path === file.project_path
              ? '(Project Root)'
              : file.folder_path.replace(`${file.project_path}/`, '')
            return (
              <div
                key={file.path}
                className="px-3 py-2 flex items-center justify-between gap-3 hover:bg-hover/60 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <MediaKindIcon kind={file.kind} className="w-4 h-4 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-medium text-ink truncate" title={file.name}>
                        {file.name}
                      </span>
                      {showProjectColumn && file.project_name && (
                        <Badge tone="neutral" size="xxs" className="shrink-0">
                          {file.project_name}
                        </Badge>
                      )}
                      {file.is_licensed_protected && (
                        <Badge
                          tone="warning"
                          size="xxs"
                          className="shrink-0"
                          title="Part of Licensed Assets or Copyright Proof vault"
                        >
                          <ShieldAlert className="w-2.5 h-2.5" />
                          Proof/Lic
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-ink-muted truncate mt-0.5">
                      <span className="font-mono truncate" title={file.folder_path}>
                        {displayFolder}
                      </span>
                      <span>·</span>
                      <span className="shrink-0">{formatShortDate(file.modified)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs font-semibold font-mono text-ink min-w-[66px] text-right">
                    {formatBytes(file.size_bytes)}
                  </span>

                  {onOpenFile && (
                    <IconButton
                      size="xs"
                      variant="ghost"
                      icon={FolderOpen}
                      label="Open folder in Media Bin"
                      onClick={() => onOpenFile(file)}
                    />
                  )}

                  {canCompress && file.kind === 'video' && onCompressFile && (
                    <IconButton
                      size="xs"
                      variant="ghost"
                      icon={Minimize2}
                      label="Compress in Video Tools"
                      className="hover:text-accent"
                      onClick={() => onCompressFile(file)}
                    />
                  )}

                  {onDeleteFile && (
                    <IconButton
                      size="xs"
                      variant="ghost"
                      icon={Trash2}
                      label="Delete file"
                      disabled={isDeleting}
                      className="hover:text-danger"
                      onClick={() => setPendingDelete(file)}
                    />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
        tone={pendingDelete?.is_licensed_protected ? 'danger' : 'warning'}
        title={
          pendingDelete?.is_licensed_protected
            ? 'Delete Copyright / License File?'
            : 'Delete File Permanently?'
        }
        message={
          pendingDelete
            ? pendingDelete.is_licensed_protected
              ? `"${pendingDelete.name}" (${formatBytes(pendingDelete.size_bytes)}) is inside your License / Proof vault. Deleting it cannot be undone and may remove copyright dispute evidence.`
              : `Delete "${pendingDelete.name}" (${formatBytes(pendingDelete.size_bytes)}) permanently to free disk space? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        confirmIcon={Trash2}
      />
    </Panel>
  )
}

export default LargestFilesTable
