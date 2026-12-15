import { ArrowLeft, Folder, Pencil, Trash2 } from 'lucide-react'
import Badge from './Badge.jsx'

export function FolderCard({
  folder,
  fileCount = 0,
  subCount = 0,
  dropActive = false,
  onClick,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
}) {
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={onClick}
      style={{ width: 'var(--folder-box-w)' }}
      className={`group relative shrink-0 studio-card p-2.5 flex flex-col justify-between gap-2.5 cursor-pointer select-none ${
        dropActive ? 'studio-drop-active scale-[1.02]' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-1">
        <div
          className="w-8 h-8 rounded-[var(--radius-xs)] flex items-center justify-center shrink-0"
          style={{ backgroundColor: 'var(--accent-soft)' }}
        >
          <Folder className="w-4 h-4 text-accent" />
        </div>

        <div className="relative h-6 flex items-center">
          <Badge
            tone={fileCount > 0 ? 'accent' : 'neutral'}
            mono
            className="transition-opacity duration-150 group-hover:opacity-0"
          >
            {fileCount}
          </Badge>

          <div className="absolute right-0 top-0 flex items-center gap-0.5 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity duration-150">
            {onRename && (
              <button
                type="button"
                onClick={onRename}
                title="Rename"
                className="studio-btn studio-btn-ghost p-1 hover:text-info"
              >
                <Pencil className="w-3 h-3" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={onDelete}
                title="Delete"
                className="studio-btn studio-btn-ghost p-1 hover:text-danger"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="min-w-0 space-y-0.5">
        <p className="text-xs font-medium text-ink truncate" title={folder.name}>
          {folder.name}
        </p>
        <p className={`text-[10px] truncate ${dropActive ? 'text-accent font-medium' : 'text-ink-muted'}`}>
          {dropActive
            ? 'Drop to move'
            : subCount > 0
            ? `${fileCount} ${fileCount === 1 ? 'file' : 'files'} · ${subCount} sub`
            : `${fileCount} ${fileCount === 1 ? 'file' : 'files'}`}
        </p>
      </div>
    </div>
  )
}

export function BackFolderCard({
  parentLabel = 'Parent',
  dropActive = false,
  onClick,
  onDragOver,
  onDragLeave,
  onDrop,
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      style={{ width: 'var(--back-box-w)' }}
      title={`Back to ${parentLabel} (or drop files here to move up)`}
      className={`group shrink-0 rounded-[var(--radius-sm)] border border-dashed p-2.5 flex flex-col justify-between gap-2.5 text-left cursor-pointer select-none transition-all ${
        dropActive
          ? 'studio-drop-active scale-[1.02]'
          : 'border-line hover:border-line-strong bg-panel hover:bg-elevated'
      }`}
    >
      <div className="w-8 h-8 rounded-[var(--radius-xs)] bg-elevated flex items-center justify-center shrink-0">
        <ArrowLeft className="w-4 h-4 text-ink-2 group-hover:text-accent group-hover:-translate-x-0.5 transition-transform" />
      </div>
      <div className="min-w-0 space-y-0.5">
        <p className="text-xs font-medium text-ink-2 group-hover:text-ink transition-colors">Back</p>
        <p className={`text-[10px] truncate ${dropActive ? 'text-accent font-medium' : 'text-ink-muted'}`}>
          {dropActive ? 'Move up' : parentLabel}
        </p>
      </div>
    </button>
  )
}
