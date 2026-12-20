import { useState } from 'react'
import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  Clock,
  Film,
  Folder,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { formatBytes } from '../../api/client.js'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  Panel,
  ProgressBar,
} from '../../components/ui'
import { formatDuration } from './formatters.js'
import { useProjectAnalytics } from './useAnalytics.js'
import LargestFilesTable from './StorageBreakdownPanel.jsx'
import ScreenTimePanel from './ScreenTimePanel.jsx'

const MEDIA_TONE = {
  video: { bar: 'bg-info', text: 'text-info', badge: 'info' },
  audio: { bar: 'bg-warning', text: 'text-warning', badge: 'warning' },
  image: { bar: 'bg-purple', text: 'text-purple', badge: 'purple' },
  subtitle: { bar: 'bg-accent-solid', text: 'text-accent', badge: 'accent' },
  text: { bar: 'bg-cyan', text: 'text-cyan', badge: 'neutral' },
  other: { bar: 'bg-line-strong', text: 'text-ink-muted', badge: 'neutral' },
}

export default function ProjectDashboard({
  currentProject,
  canCompress = false,
  onOpenFolder,
  onCompressFile,
  onRefreshProjects,
  onNotify,
}) {
  const [expandedFolders, setExpandedFolders] = useState({})
  const { data, loading, error, busyAction, refresh, clearProjectCache, deleteFile } =
    useProjectAnalytics(currentProject?.path, { onNotify, onRefreshProjects })

  const toggleExpand = (folderPath) => {
    setExpandedFolders((prev) => ({ ...prev, [folderPath]: !prev[folderPath] }))
  }

  if (loading && !data) {
    return (
      <div className="flex-1 min-h-0 studio-scroll px-4 lg:px-6 py-6">
        <div className="max-w-5xl mx-auto py-16 text-center text-xs text-ink-muted">
          Analyzing project storage &amp; folders...
        </div>
      </div>
    )
  }

  const storage = data?.storage
  const usage = data?.usage
  const folders = storage?.folders || []
  const mediaSplit = storage?.media_split || []
  const previewCache = storage?.preview_cache || { bytes: 0, count: 0 }
  const staleTmp = storage?.stale_tmp || { bytes: 0, count: 0 }

  return (
    <div className="flex-1 min-h-0 studio-scroll px-4 lg:px-6 py-4 lg:py-5">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-line-subtle">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-accent shrink-0" />
              <h1 className="text-base font-semibold text-ink truncate">
                {currentProject?.name} · Storage &amp; Analytics
              </h1>
            </div>
            <p className="text-xs text-ink-muted">
              Folder-by-folder disk breakdown, largest media files, proxy cache &amp; project screen time
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {staleTmp.bytes > 0 && (
              <Button
                size="xs"
                variant="warning"
                icon={Trash2}
                disabled={busyAction === 'clear_cache'}
                onClick={() => clearProjectCache(['stale_tmp'], 'Project temp files')}
              >
                Clean Stale .tmp ({formatBytes(staleTmp.bytes)})
              </Button>
            )}
            <IconButton
              size="sm"
              variant="secondary"
              icon={RefreshCw}
              label="Refresh project storage"
              disabled={loading}
              onClick={() => refresh()}
            />
          </div>
        </div>

        {error && (
          <Alert tone="error" compact>
            {error}
          </Alert>
        )}

        {/* Top 4 Project KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Card className="p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] uppercase tracking-wider text-ink-muted">Project Size</p>
              <Badge tone="accent" mono size="xxs">
                {storage?.share_of_all_projects_pct ?? 0}% of all
              </Badge>
            </div>
            <p className="text-lg font-semibold font-mono text-ink">
              {formatBytes(storage?.total_bytes || 0)}
            </p>
            <p className="text-[11px] text-ink-muted">
              of {formatBytes(storage?.all_projects_total_bytes || 0)} across workspace
            </p>
          </Card>

          <Card className="p-3.5 space-y-1">
            <p className="text-[10px] uppercase tracking-wider text-ink-muted">Files &amp; Media</p>
            <p className="text-lg font-semibold font-mono text-ink">
              {storage?.file_count || 0} files
            </p>
            <p className="text-[11px] text-ink-muted inline-flex items-center gap-1.5">
              <span>{storage?.folder_count || 0} folders</span>
              <span>·</span>
              <span className="inline-flex items-center gap-0.5 text-info">
                <Film className="w-3 h-3" />
                {storage?.video_count || 0} videos
              </span>
            </p>
          </Card>

          <Card className="p-3.5 space-y-1">
            <p className="text-[10px] uppercase tracking-wider text-ink-muted">
              Project Screen Time
            </p>
            <p className="text-lg font-semibold font-mono text-ink">
              {formatDuration(usage?.all_time_seconds || 0)}
            </p>
            <p className="text-[11px] text-ink-muted inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-accent" />
              Today: {formatDuration(usage?.today_seconds || 0)}
            </p>
          </Card>

          <Card className="p-3.5 flex flex-col justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-[10px] uppercase tracking-wider text-ink-muted">
                Project Preview Cache
              </p>
              <p className="text-lg font-semibold font-mono text-ink">
                {formatBytes(previewCache.bytes)}
              </p>
            </div>
            <Button
              size="xs"
              variant={previewCache.bytes > 0 ? 'secondary' : 'ghost'}
              icon={Trash2}
              disabled={previewCache.bytes <= 0 || busyAction === 'clear_cache'}
              loading={busyAction === 'clear_cache'}
              onClick={() => clearProjectCache(['project_previews'], 'Project preview proxies')}
            >
              Clear Proxies ({previewCache.count})
            </Button>
          </Card>
        </div>

        {/* Media Category Split Stacked Bar */}
        {mediaSplit.length > 0 && (
          <Panel className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-info shrink-0" />
                <h2 className="text-xs font-semibold text-ink">Media Type Split</h2>
              </div>
              <span className="text-[11px] text-ink-muted">By disk space used</span>
            </div>

            <div className="w-full h-2.5 rounded-full bg-elevated overflow-hidden flex gap-0.5">
              {mediaSplit.map((m) => {
                const style = MEDIA_TONE[m.kind] || MEDIA_TONE.other
                if (m.pct <= 0) return null
                return (
                  <div
                    key={m.kind}
                    className={`h-full ${style.bar} transition-all duration-300`}
                    style={{ width: `${Math.max(1.5, m.pct)}%` }}
                    title={`${m.label}: ${formatBytes(m.bytes)} (${m.pct}%)`}
                  />
                )
              })}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {mediaSplit.map((m) => {
                const style = MEDIA_TONE[m.kind] || MEDIA_TONE.other
                return (
                  <div
                    key={m.kind}
                    className="px-2.5 py-2 rounded-[var(--radius-xs)] bg-surface border border-line-subtle space-y-0.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${style.bar}`} />
                      <span className="text-[11px] font-medium text-ink truncate">{m.label}</span>
                    </div>
                    <p className="text-xs font-semibold font-mono text-ink">
                      {formatBytes(m.bytes)}
                    </p>
                    <p className="text-[10px] text-ink-muted">
                      {m.count} {m.count === 1 ? 'file' : 'files'} · {m.pct}%
                    </p>
                  </div>
                )
              })}
            </div>
          </Panel>
        )}

        {/* Folder-by-Folder Storage Breakdown */}
        <Panel className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-ink">Folder-by-Folder Storage</h2>
              <p className="text-[11px] text-ink-muted">
                Click any folder to jump straight into Media Bin
              </p>
            </div>
            <Badge tone="neutral" mono size="xs">
              {folders.length} sections
            </Badge>
          </div>

          {folders.length === 0 ? (
            <EmptyState compact dashed={false} title="This project is empty." />
          ) : (
            <div className="space-y-2">
              {folders.map((folder) => {
                const subs = folder.subfolders || []
                const hasSubs = subs.length > 0
                const isOpen = Boolean(expandedFolders[folder.path])
                return (
                  <Card key={`${folder.name}:${folder.path}`} className="p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {hasSubs ? (
                          <button
                            type="button"
                            onClick={() => toggleExpand(folder.path)}
                            className="p-0.5 text-ink-muted hover:text-ink cursor-pointer shrink-0"
                            title={isOpen ? 'Collapse subfolders' : 'Show subfolders'}
                          >
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                        ) : (
                          <span className="w-4 shrink-0" />
                        )}
                        <Folder className="w-4 h-4 text-accent shrink-0" />
                        {folder.clickable ? (
                          <button
                            type="button"
                            onClick={() => onOpenFolder?.(folder.path)}
                            className="text-xs font-medium text-ink hover:text-accent truncate cursor-pointer text-left transition-colors"
                          >
                            {folder.name}
                          </button>
                        ) : (
                          <span className="text-xs font-medium text-ink-2 truncate">
                            {folder.name}
                          </span>
                        )}
                        <span className="text-[10px] text-ink-muted shrink-0">
                          {folder.file_count} {folder.file_count === 1 ? 'file' : 'files'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-semibold font-mono text-ink">
                          {formatBytes(folder.size_bytes)}
                        </span>
                        <span className="text-[10px] font-mono text-ink-muted min-w-[38px] text-right">
                          {folder.share_pct}%
                        </span>
                        {folder.clickable && (
                          <IconButton
                            size="xs"
                            variant="ghost"
                            icon={FolderOpen}
                            label="Open folder in Media Bin"
                            onClick={() => onOpenFolder?.(folder.path)}
                          />
                        )}
                      </div>
                    </div>

                    <ProgressBar value={folder.share_pct} tone="accent" height="h-1" />

                    {hasSubs && isOpen && (
                      <div className="pl-6 pt-1 space-y-1.5 border-t border-line-subtle">
                        {subs.map((sub) => (
                          <div
                            key={sub.path}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <button
                              type="button"
                              onClick={() => onOpenFolder?.(sub.path)}
                              className="inline-flex items-center gap-1.5 text-ink-2 hover:text-accent truncate cursor-pointer transition-colors"
                            >
                              <Folder className="w-3 h-3 text-ink-muted shrink-0" />
                              <span className="truncate">{sub.name}</span>
                              <span className="text-[10px] text-ink-muted">
                                ({sub.file_count})
                              </span>
                            </button>
                            <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                              <span className="text-ink">{formatBytes(sub.size_bytes)}</span>
                              <span className="text-ink-muted min-w-[36px] text-right">
                                {sub.share_pct}%
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                )
              })}
            </div>
          )}
        </Panel>

        {/* Top 15 Largest Files in This Project */}
        <LargestFilesTable
          title="Top 15 Largest Files in This Project"
          subtitle="Sort by size, open in Media Bin, compress videos, or safely delete unused files"
          files={storage?.top_files || []}
          showProjectColumn={false}
          canCompress={canCompress}
          busyAction={busyAction}
          onOpenFile={(file) => onOpenFolder?.(file.folder_path)}
          onCompressFile={onCompressFile}
          onDeleteFile={deleteFile}
        />

        {/* Project Screen Time & Recent Jobs */}
        <ScreenTimePanel usage={usage} mode="project" />
      </div>
    </div>
  )
}
