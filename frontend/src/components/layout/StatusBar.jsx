import { AlertCircle, CheckCircle2, Cpu, FolderOpen, HardDrive, Loader2 } from 'lucide-react'

export default function StatusBar({
  currentProject,
  activeFolder,
  projectsRoot,
  activeJobCount = 0,
  failedJobCount = 0,
  totalJobCount = 0,
  overallPercent = 0,
  diskFreeGb = null,
  diskLow = false,
  jobsDrawerOpen = false,
  onToggleJobsDrawer = null,
  onOpenDashboard = null,
  health,
  onOpenAbout,
}) {
  const folderCount = (currentProject?.children || []).filter((c) => c.type === 'folder').length
  const targetLabel = currentProject
    ? activeFolder || currentProject.name
    : projectsRoot?.path || projectsRoot?.name || 'Fstudio_Projects'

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
        {(activeJobCount > 0 || totalJobCount > 0) && onToggleJobsDrawer && (
          <button
            type="button"
            onClick={onToggleJobsDrawer}
            className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-[var(--radius-xs)] cursor-pointer transition-colors ${
              activeJobCount > 0
                ? 'text-accent hover:bg-accent-soft'
                : failedJobCount > 0
                ? 'text-danger hover:bg-danger-soft'
                : jobsDrawerOpen
                ? 'text-ink bg-elevated'
                : 'text-ink-2 hover:text-ink hover:bg-elevated'
            }`}
            title="Toggle Universal Background Tasks Queue"
          >
            {activeJobCount > 0 ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                <span className="font-mono">
                  {activeJobCount} running · {Math.round(overallPercent)}%
                </span>
              </>
            ) : failedJobCount > 0 ? (
              <>
                <AlertCircle className="w-3 h-3" />
                <span>{failedJobCount} failed</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3 h-3 text-accent" />
                <span>{totalJobCount} done</span>
              </>
            )}
          </button>
        )}

        {diskFreeGb !== null && (
          <button
            type="button"
            onClick={onOpenDashboard || undefined}
            className={`hidden md:inline-flex items-center gap-1 font-mono px-1.5 py-0.5 rounded-[var(--radius-xs)] transition-colors ${
              onOpenDashboard ? 'cursor-pointer hover:bg-elevated' : ''
            } ${diskLow ? 'text-danger font-semibold' : 'text-ink-muted hover:text-ink'}`}
            title={
              diskLow
                ? 'Low disk space on projects drive — click to open Storage Dashboard'
                : 'Free disk space on projects drive — click to open Storage Dashboard'
            }
          >
            <HardDrive className="w-3 h-3 shrink-0" />
            <span>{diskFreeGb.toFixed(1)} GB free</span>
          </button>
        )}

        {health && (
          <span className="inline-flex items-center gap-1 text-ink-muted uppercase">
            <Cpu className="w-3 h-3 text-accent" />
            {health.compute_device}
          </span>
        )}
        {onOpenAbout && (
          <button
            type="button"
            onClick={onOpenAbout}
            className="hidden sm:inline text-[10px] text-ink-muted hover:text-ink transition-colors cursor-pointer"
            title="About Fstudio & author credits"
          >
            by {health?.author || 'Badsha Faisal'}
          </button>
        )}
      </div>
    </footer>
  )
}
