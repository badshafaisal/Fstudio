import {
  ArrowLeft,
  AudioLines,
  Download,
  FileAudio,
  FileText,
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
import { Button } from '../../components/ui'

export const STUDIO_TOOLS = [
  {
    id: 'media_bin',
    label: 'Media Bin',
    description: 'Preview & organize project media',
    icon: LayoutGrid,
    accent: 'text-accent',
    soon: false,
  },
  {
    id: 'script_editor',
    label: 'Script Editor',
    description: 'Write & edit scripts, prompts & .srt files',
    icon: FileText,
    accent: 'text-info',
    soon: false,
  },
  {
    id: 'voice_studio',
    label: 'Voice Studio',
    description: 'Chatterbox Main 500M voiceover & cloning (GPU)',
    icon: AudioLines,
    accent: 'text-accent',
    soon: false,
  },
  {
    id: 'downloader',
    label: 'URL Downloader',
    description: 'YouTube & web → .mov / Audio / Image',
    icon: Download,
    accent: 'text-info',
    soon: false,
  },
  {
    id: 'global_inbox',
    label: 'Global Downloads',
    description: 'Copy or move from PC Downloads folder',
    icon: FolderDown,
    accent: 'text-cyan',
    soon: false,
  },
  {
    id: 'video_to_audio',
    label: 'Video → Audio',
    description: 'Drop any video to extract WAV / MP3',
    icon: FileAudio,
    accent: 'text-warning',
    soon: false,
  },
  {
    id: 'subtitles',
    label: 'Subtitle Studio',
    description: 'Whisper AI → .srt & transparent Alpha .mov',
    icon: Subtitles,
    accent: 'text-accent',
    soon: false,
  },
  {
    id: 'image_gen',
    label: 'Image Generator',
    description: 'Thumbnails & visual assets',
    icon: Wand2,
    accent: 'text-purple',
    soon: true,
  },
  {
    id: 'ai_chat',
    label: 'AI Script Agent',
    description: 'Gemini AI chat, project analyzer & image generator (right partition)',
    icon: Sparkles,
    accent: 'text-pink',
    soon: false,
  },
]

export default function ToolsSidebar({
  currentProject,
  projectsCount,
  projectsRoot,
  activeTool,
  aiChatOpen = false,
  onSelectTool,
  onBackToHub,
  updateInfo,
  updating,
  onUpdate,
  onOpenSettings,
}) {
  const hasUpdate = Boolean(updateInfo?.remote_configured && updateInfo?.behind_count > 0)
  const updateStatusLabel = !updateInfo
    ? 'Checking...'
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
      className="shrink-0 border-r border-line-subtle bg-surface flex flex-col h-full"
    >
      {currentProject ? (
        <>
          {/* Minimal Back + Active Project Header */}
          <div className="px-3 pt-3 pb-2.5 border-b border-line-subtle space-y-2.5">
            <button
              type="button"
              onClick={onBackToHub}
              className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted hover:text-ink cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>All Projects</span>
            </button>

            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-7 h-7 rounded-[var(--radius-xs)] flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)' }}
              >
                <FolderOpen className="w-3.5 h-3.5 text-accent" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink truncate" title={currentProject.name}>
                  {currentProject.name}
                </p>
                <p className="text-[10px] text-ink-muted">Active Project</p>
              </div>
            </div>
          </div>

          {/* CapCut-Style Clean Single-Row Tools List */}
          <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
            <p className="px-2.5 pt-1 pb-1.5 text-[10px] font-medium uppercase tracking-wider text-ink-muted">
              Tools
            </p>
            {STUDIO_TOOLS.map((tool) => {
              const Icon = tool.icon
              const active = tool.id === 'ai_chat' ? aiChatOpen : activeTool === tool.id
              return (
                <button
                  key={tool.id}
                  type="button"
                  title={tool.description}
                  onClick={() => onSelectTool(tool.id)}
                  className={`w-full px-2.5 py-2 text-left cursor-pointer flex items-center justify-between gap-2 studio-nav-item ${
                    active ? 'studio-nav-item-active' : ''
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 transition-colors ${
                        active ? 'text-accent' : tool.accent
                      }`}
                    />
                    <span className="text-xs font-medium truncate">{tool.label}</span>
                  </span>
                  {tool.soon && (
                    <span className="text-[9px] text-ink-muted uppercase tracking-wide shrink-0">
                      Soon
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </>
      ) : (
        <>
          {/* Home / Project Hub Sidebar */}
          <div className="px-3.5 py-3 border-b border-line-subtle flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Workspace
            </span>
            <span className="text-[11px] font-mono text-ink-muted">{projectsCount}</span>
          </div>

          <div className="flex-1 p-2.5 space-y-3 overflow-y-auto">
            <div className="px-2.5 py-2 rounded-[var(--radius-sm)] border studio-badge-accent text-xs flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-medium">
                <FolderKanban className="w-3.5 h-3.5 text-accent" />
                <span>All Projects</span>
              </span>
              <span className="text-[11px] font-mono">{projectsCount}</span>
            </div>

            <div className="space-y-0.5 pt-1">
              <p className="px-2 pb-1 text-[10px] font-medium uppercase tracking-wider text-ink-muted">
                Studio Tools
              </p>
              {STUDIO_TOOLS.filter((t) => t.id !== 'media_bin').map((tool) => {
                const Icon = tool.icon
                return (
                  <div
                    key={tool.id}
                    title={tool.description}
                    className="px-2 py-1.5 rounded-[var(--radius-xs)] text-xs text-ink-muted flex items-center gap-2.5"
                  >
                    <Icon className="w-3.5 h-3.5 opacity-65 shrink-0" />
                    <span className="truncate">{tool.label}</span>
                  </div>
                )
              })}
            </div>
          </div>
        </>
      )}

      {/* Minimal Bottom Footer: Preferences + Update */}
      <div className="shrink-0 border-t border-line-subtle p-2 space-y-1">
        <button
          type="button"
          onClick={onOpenSettings}
          title={projectsRoot?.path ? `Projects folder: ${projectsRoot.path}` : 'Open Preferences'}
          className="w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] flex items-center justify-between gap-2 text-xs text-ink-2 hover:bg-hover hover:text-ink cursor-pointer transition-colors"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Settings className="w-3.5 h-3.5 text-ink-muted shrink-0" />
            <span className="truncate">Preferences</span>
          </span>
          <span className="text-[10px] text-ink-muted truncate max-w-[92px]">
            {projectsRoot?.name || 'projects'}
          </span>
        </button>

        <div className="px-2.5 py-1 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${updateDotClass}`} />
            <span
              className={`text-[11px] truncate ${
                hasUpdate ? 'text-accent font-medium' : 'text-ink-muted'
              }`}
            >
              {updateStatusLabel}
            </span>
          </div>

          <Button
            variant={hasUpdate ? 'primary' : 'ghost'}
            size="xs"
            onClick={onUpdate}
            disabled={updating}
            icon={RefreshCw}
            iconClassName={`w-3 h-3 ${updating ? 'animate-spin' : ''}`}
            className="shrink-0"
          >
            {updating ? 'Updating' : 'Update'}
          </Button>
        </div>
      </div>
    </aside>
  )
}
