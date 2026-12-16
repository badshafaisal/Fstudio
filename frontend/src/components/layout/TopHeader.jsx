import { Cpu, Download, FolderKanban, Loader2, Sparkles } from 'lucide-react'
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
  aiChatOpen = false,
  onToggleAiChat = null,
}) {
  return (
    <header
      style={{ height: 'var(--header-h)' }}
      className="shrink-0 border-b border-line-subtle bg-surface px-4 flex items-center justify-between gap-4"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onBackToHub}
          title="Return to Projects Hub"
          className="flex items-center gap-2 font-semibold text-sm text-ink hover:text-accent cursor-pointer shrink-0 transition-colors"
        >
          <span
            className="w-6 h-6 rounded-[var(--radius-xs)] flex items-center justify-center"
            style={{ backgroundColor: 'var(--accent-soft)' }}
          >
            <FolderKanban className="w-3.5 h-3.5 text-accent" />
          </span>
          <span className="tracking-tight">StudioOS</span>
        </button>

        <span className="text-ink-muted/50 text-xs">/</span>

        <span className="text-xs text-ink-2 truncate" title={projectsRoot?.path || ''}>
          {currentProject
            ? selectedFile
              ? selectedFile.source === 'inbox'
                ? `Global Downloads / ${selectedFile.path}`
                : selectedFile.path
              : activeFolder || currentProject.name
            : 'All Projects'}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <ThemeSwitcher theme={theme} onChange={onChangeTheme} />

        {currentProject && onToggleAiChat && (
          <Button
            variant={aiChatOpen ? 'primary' : 'secondary'}
            size="sm"
            onClick={onToggleAiChat}
            title={aiChatOpen ? 'Hide Gemini AI Assistant panel' : 'Open Gemini AI Assistant panel'}
          >
            <Sparkles className={`w-3.5 h-3.5 ${aiChatOpen ? 'text-accent' : 'text-pink'}`} />
            <span className="hidden sm:inline">Gemini AI</span>
          </Button>
        )}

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
              <span>Download</span>
            </>
          )}
        </Button>

        {health && (
          <Badge tone="neutral" size="sm" className="uppercase">
            <Cpu className="w-3 h-3 text-accent" />
            <span>
              {health.compute_device} ({health.cuda_devices})
            </span>
          </Badge>
        )}
      </div>
    </header>
  )
}
