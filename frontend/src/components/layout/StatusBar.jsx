import { Cpu, FolderOpen, Loader2 } from 'lucide-react'

export default function StatusBar({
  currentProject,
  activeFolder,
  projectsRoot,
  activeDownloadJobs,
  health,
}) {
  const folderCount = (currentProject?.children || []).filter((c) => c.type === 'folder').length
  const targetLabel = currentProject
    ? activeFolder || currentProject.name
    : projectsRoot?.path || projectsRoot?.name || 'StudioOS_Projects'

  return (
    <footer
      style={{ height: 'var(--statusbar-h)' }}
      className="shrink-0 border-t border-line-subtle bg-canvas px-4 flex items-center justify-between gap-4 text-[11px] text-ink-muted"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="inline-flex items-center gap-1.5 truncate">
          <FolderOpen className="w-3 h-3 text-accent shrink-0" />
          <span className="font-mono text-ink-2 truncate">{targetLabel}</span>
        </span>
        {currentProject && (
          <span className="hidden sm:inline text-ink-muted">
            · {folderCount} {folderCount === 1 ? 'folder' : 'folders'}
          </span>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {activeDownloadJobs.length > 0 && (
          <span className="inline-flex items-center gap-1.5 text-info">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>
              {activeDownloadJobs.length} background {activeDownloadJobs.length === 1 ? 'job' : 'jobs'}
            </span>
          </span>
        )}
        {health && (
          <span className="inline-flex items-center gap-1 text-ink-muted uppercase">
            <Cpu className="w-3 h-3 text-accent" />
            {health.compute_device}
          </span>
        )}
      </div>
    </footer>
  )
}
