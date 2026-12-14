import { Cpu, Download, FolderKanban, Loader2 } from 'lucide-react'
import { Badge, Button, ThemeSwitcher } from '../ui'

export default function TopHeader({
  currentProject,
  activeFolder,
  selectedFile,
  projectsRoot,
  activeDownloadJobs,
  health,
  theme,
  onChangeTheme,
  onBackToHub,
  onOpenDownloader,
}) {
  return (
    <header
      style={{ height: 'var(--header-h)' }}
      className="shrink-0 border-b border-line bg-surface px-4 flex items-center justify-between gap-4"
    >
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onBackToHub}
          title="Return to Projects Hub"
          className="flex items-center gap-1.5 font-semibold text-sm text-ink hover:text-accent cursor-pointer shrink-0 transition-colors"
        >
          <FolderKanban className="w-4 h-4 text-accent" />
          <span>StudioOS</span>
        </button>
        <span className="text-line-strong">/</span>
        <span className="text-xs text-ink-2 truncate" title={projectsRoot?.path || ''}>
          {currentProject
            ? selectedFile
              ? selectedFile.path
              : activeFolder || currentProject.name
            : 'All Projects'}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <ThemeSwitcher theme={theme} onChange={onChangeTheme} />

        <Button
          variant={activeDownloadJobs.length > 0 ? 'info' : 'secondary'}
          size="sm"
          onClick={onOpenDownloader}
          title="Download video, audio, or image from URL (runs in background)"
        >
          {activeDownloadJobs.length > 0 ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>
                Queue ({activeDownloadJobs.length}) ·{' '}
                {Math.round(Number(activeDownloadJobs[0]?.percent || 0))}%
              </span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5 text-accent" />
              <span>Download URL</span>
            </>
          )}
        </Button>

        {health && (
          <Badge tone="accent" size="sm" className="uppercase">
            <Cpu className="w-3 h-3" />
            <span>
              {health.compute_device} ({health.cuda_devices})
            </span>
          </Badge>
        )}
      </div>
    </header>
  )
}
