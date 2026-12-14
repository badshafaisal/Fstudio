import {
  ArrowLeft,
  Download,
  FileAudio,
  FolderDown,
  FolderKanban,
  FolderOpen,
  LayoutGrid,
  RefreshCw,
  Settings,
  Sparkles,
  Subtitles,
  Wand2,
} from 'lucide-react'
import { Badge, Button } from '../../components/ui'

export const STUDIO_TOOLS = [
  {
    id: 'media_bin',
    label: 'Media Bin',
    description: 'DaVinci preview & gallery',
    icon: LayoutGrid,
    accent: 'text-accent',
    badge: null,
  },
  {
    id: 'downloader',
    label: 'URL Downloader',
    description: 'YouTube → .mov / Audio / Image',
    icon: Download,
    accent: 'text-info',
    badge: 'Live',
  },
  {
    id: 'global_inbox',
    label: 'Global Downloads',
    description: 'PC Downloads → Copy / Move',
    icon: FolderDown,
    accent: 'text-cyan',
    badge: 'Live',
  },
  {
    id: 'video_to_audio',
    label: 'Video → Audio',
    description: 'Drop video → WAV / MP3',
    icon: FileAudio,
    accent: 'text-warning',
    badge: 'Live',
  },
  {
    id: 'subtitles',
    label: 'Subtitle Studio',
    description: 'Whisper AI + Alpha .mov',
    icon: Subtitles,
    accent: 'text-accent',
    badge: 'Step 13',
  },
  {
    id: 'image_gen',
    label: 'Image Generator',
    description: 'Thumbnails & visual assets',
    icon: Wand2,
    accent: 'text-purple',
    badge: 'Soon',
  },
  {
    id: 'ai_chat',
    label: 'AI Script Agent',
    description: 'Gemini / Groq / OpenRouter',
    icon: Sparkles,
    accent: 'text-pink',
    badge: 'Step 14',
  },
]

export default function ToolsSidebar({
  currentProject,
  projectsCount,
  projectsRoot,
  activeTool,
  onSelectTool,
  onBackToHub,
  updateInfo,
  updating,
  onUpdate,
  onOpenSettings,
}) {
  const hasUpdate = Boolean(updateInfo?.remote_configured && updateInfo?.behind_count > 0)
  const updateStatusLabel = !updateInfo
    ? 'Checking updates...'
    : !updateInfo.remote_configured
    ? 'Local mode'
    : hasUpdate
    ? 'Update available'
    : 'Up to date'
  const updateDotClass = !updateInfo
    ? 'bg-line-strong'
    : hasUpdate
    ? 'bg-accent-solid'
    : updateInfo.remote_configured
    ? 'bg-ink-muted'
    : 'bg-line-strong'

  return (
    <aside
      style={{ width: 'var(--sidebar-w)' }}
      className="shrink-0 border-r border-line bg-surface flex flex-col h-full"
    >
      {currentProject ? (
        <>
          {/* Back to Projects Hub + Opened Project Badge */}
          <div className="px-3 py-2 border-b border-line-subtle bg-panel">
            <button
              type="button"
              onClick={onBackToHub}
              className="inline-flex items-center gap-1.5 text-xs text-ink-2 hover:text-ink cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Projects</span>
            </button>
          </div>

          <div className="px-3 py-2.5 border-b border-line flex items-center gap-2 min-w-0">
            <FolderOpen className="w-4 h-4 text-accent shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-ink truncate" title={currentProject.name}>
                {currentProject.name}
              </p>
              <p className="text-[10px] text-ink-muted uppercase tracking-wider">Active Project</p>
            </div>
          </div>

          {/* Studio Tools Dock */}
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
            <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Studio Tools
            </p>
            {STUDIO_TOOLS.map((tool) => {
              const Icon = tool.icon
              const active = activeTool === tool.id
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onSelectTool(tool.id)}
                  className={`w-full px-2.5 py-2 text-left cursor-pointer flex items-start gap-2.5 studio-nav-item ${
                    active ? 'studio-nav-item-active' : ''
                  }`}
                >
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${active ? 'text-accent' : tool.accent}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-medium truncate">{tool.label}</span>
                      {tool.badge && (
                        <Badge
                          tone={tool.badge === 'Live' ? 'accent' : 'neutral'}
                          size="xxs"
                          className="uppercase shrink-0"
                        >
                          {tool.badge}
                        </Badge>
                      )}
                    </div>
                    <p className="text-[10px] text-ink-muted truncate mt-0.5">{tool.description}</p>
                  </div>
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <>
          {/* Home / Project Hub Sidebar */}
          <div className="p-3 border-b border-line flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide uppercase text-ink-2">
              Workspace
            </span>
            <span className="text-[11px] text-ink-muted">
              {projectsCount} {projectsCount === 1 ? 'project' : 'projects'}
            </span>
          </div>

          <div className="flex-1 p-3 space-y-3 overflow-y-auto">
            <div className="px-2.5 py-2 rounded-[var(--radius-xs)] border studio-badge-accent text-xs flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-medium">
                <FolderKanban className="w-3.5 h-3.5 text-accent" />
                <span>All Projects</span>
              </span>
              <span className="text-[11px] font-mono">{projectsCount}</span>
            </div>

            <div className="space-y-1 pt-1">
              <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Available Studio Tools
              </p>
              {STUDIO_TOOLS.filter((t) => t.id !== 'media_bin').map((tool) => {
                const Icon = tool.icon
                return (
                  <div
                    key={tool.id}
                    className="px-2 py-1.5 rounded-[var(--radius-xs)] text-xs text-ink-muted flex items-center gap-2"
                  >
                    <Icon className="w-3.5 h-3.5 opacity-70 shrink-0" />
                    <span className="truncate">{tool.label}</span>
                  </div>
                )
              })}
              <p className="px-1 pt-1 text-[11px] text-ink-muted leading-relaxed">
                Open any project on the right to launch tools, browse subfolders, and drag &amp; drop media.
              </p>
            </div>
          </div>
        </>
      )}

      {/* Bottom Footer: Preferences + Update */}
      <div className="shrink-0 border-t border-line bg-panel">
        <button
          type="button"
          onClick={onOpenSettings}
          title={projectsRoot?.path ? `Projects folder: ${projectsRoot.path}` : 'Open Preferences'}
          className="w-full px-2.5 py-2 border-b border-line-subtle flex items-center justify-between gap-2 text-xs text-ink-2 hover:bg-hover hover:text-ink cursor-pointer transition-colors"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Settings className="w-3.5 h-3.5 text-ink-muted shrink-0" />
            <span className="truncate">Preferences</span>
          </span>
          <span className="text-[11px] text-ink-muted truncate max-w-[110px]">
            {projectsRoot?.name || 'projects'}
          </span>
        </button>

        <div className="p-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${updateDotClass}`} />
            <span className={`text-xs truncate ${hasUpdate ? 'text-accent font-medium' : 'text-ink-2'}`}>
              {updateStatusLabel}
            </span>
          </div>

          <Button
            variant={hasUpdate ? 'primary' : 'secondary'}
            size="sm"
            onClick={onUpdate}
            disabled={updating}
            icon={RefreshCw}
            iconClassName={`w-3 h-3 ${updating ? 'animate-spin' : ''}`}
            className="shrink-0"
          >
            {updating ? 'Updating...' : 'Update'}
          </Button>
        </div>
      </div>
    </aside>
  )
}
