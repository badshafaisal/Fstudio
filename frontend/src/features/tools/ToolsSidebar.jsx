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

export const STUDIO_TOOLS = [
  {
    id: 'media_bin',
    label: 'Media Bin',
    description: 'DaVinci preview & gallery',
    icon: LayoutGrid,
    accent: 'text-emerald-400',
    badge: null,
  },
  {
    id: 'downloader',
    label: 'URL Downloader',
    description: 'YouTube → .mov / Audio / Image',
    icon: Download,
    accent: 'text-sky-400',
    badge: 'Live',
  },
  {
    id: 'global_inbox',
    label: 'Global Downloads',
    description: 'PC Downloads → Copy / Move',
    icon: FolderDown,
    accent: 'text-cyan-400',
    badge: 'Live',
  },
  {
    id: 'video_to_audio',
    label: 'Video → Audio',
    description: 'Drop video → WAV / MP3',
    icon: FileAudio,
    accent: 'text-amber-400',
    badge: 'Live',
  },
  {
    id: 'subtitles',
    label: 'Subtitle Studio',
    description: 'Whisper AI + Alpha .mov',
    icon: Subtitles,
    accent: 'text-emerald-400',
    badge: 'Step 13',
  },
  {
    id: 'image_gen',
    label: 'Image Generator',
    description: 'Thumbnails & visual assets',
    icon: Wand2,
    accent: 'text-purple-400',
    badge: 'Soon',
  },
  {
    id: 'ai_chat',
    label: 'AI Script Agent',
    description: 'Gemini / Groq / OpenRouter',
    icon: Sparkles,
    accent: 'text-pink-400',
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
    ? 'bg-zinc-600'
    : hasUpdate
    ? 'bg-emerald-400'
    : updateInfo.remote_configured
    ? 'bg-zinc-500'
    : 'bg-zinc-700'

  return (
    <aside className="w-64 shrink-0 border-r border-zinc-800 bg-zinc-900/40 flex flex-col h-full">
      {currentProject ? (
        <>
          {/* Back to Projects Hub + Opened Project Badge */}
          <div className="px-3 py-2 border-b border-zinc-800/80 bg-zinc-950/60">
            <button
              onClick={onBackToHub}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Projects</span>
            </button>
          </div>

          <div className="px-3 py-2.5 border-b border-zinc-800 flex items-center gap-2 min-w-0">
            <FolderOpen className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-100 truncate" title={currentProject.name}>
                {currentProject.name}
              </p>
              <p className="text-[10px] text-zinc-500 uppercase tracking-wider">Active Project</p>
            </div>
          </div>

          {/* Studio Tools Dock */}
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
            <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Studio Tools
            </p>
            {STUDIO_TOOLS.map((tool) => {
              const Icon = tool.icon
              const active = activeTool === tool.id
              return (
                <button
                  key={tool.id}
                  onClick={() => onSelectTool(tool.id)}
                  className={`w-full px-2.5 py-2 rounded-[2px] border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                    active
                      ? 'border-emerald-600/60 bg-emerald-600/15 text-zinc-100'
                      : 'border-transparent hover:border-zinc-800 hover:bg-zinc-900/80 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${active ? 'text-emerald-400' : tool.accent}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-medium truncate">{tool.label}</span>
                      {tool.badge && (
                        <span
                          className={`px-1 py-0.2 rounded-[2px] text-[9px] uppercase border shrink-0 ${
                            tool.badge === 'Live'
                              ? 'border-emerald-800/80 bg-emerald-950/60 text-emerald-300'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-500'
                          }`}
                        >
                          {tool.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-zinc-500 truncate mt-0.5">{tool.description}</p>
                  </div>
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <>
          {/* Home / Project Hub Sidebar */}
          <div className="p-3 border-b border-zinc-800 flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide uppercase text-zinc-400">
              Workspace
            </span>
            <span className="text-[11px] text-zinc-500">
              {projectsCount} {projectsCount === 1 ? 'project' : 'projects'}
            </span>
          </div>

          <div className="flex-1 p-3 space-y-3 overflow-y-auto">
            <div className="px-2.5 py-2 rounded-[2px] border border-emerald-700/60 bg-emerald-950/30 text-xs text-emerald-200 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2">
                <FolderKanban className="w-3.5 h-3.5 text-emerald-400" />
                <span>All Projects</span>
              </span>
              <span className="text-[11px] text-emerald-400/80">{projectsCount}</span>
            </div>

            <div className="space-y-1 pt-1">
              <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Available Studio Tools
              </p>
              {STUDIO_TOOLS.filter((t) => t.id !== 'media_bin').map((tool) => {
                const Icon = tool.icon
                return (
                  <div
                    key={tool.id}
                    className="px-2 py-1.5 rounded-[2px] text-xs text-zinc-500 flex items-center gap-2"
                  >
                    <Icon className="w-3.5 h-3.5 opacity-60 shrink-0" />
                    <span className="truncate">{tool.label}</span>
                  </div>
                )
              })}
              <p className="px-1 pt-1 text-[11px] text-zinc-600 leading-relaxed">
                Open any project on the right to launch tools, browse subfolders, and drag &amp; drop media.
              </p>
            </div>
          </div>
        </>
      )}

      {/* Bottom Footer: Preferences + Update */}
      <div className="shrink-0 border-t border-zinc-800 bg-zinc-950/70">
        <button
          onClick={onOpenSettings}
          title={projectsRoot?.path ? `Projects folder: ${projectsRoot.path}` : 'Open Preferences'}
          className="w-full px-2.5 py-2 border-b border-zinc-800/70 flex items-center justify-between gap-2 text-xs text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100 cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Settings className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="truncate">Preferences</span>
          </span>
          <span className="text-[11px] text-zinc-500 truncate max-w-[110px]">
            {projectsRoot?.name || 'projects'}
          </span>
        </button>

        <div className="p-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${updateDotClass}`} />
            <span className={`text-xs truncate ${hasUpdate ? 'text-emerald-300 font-medium' : 'text-zinc-400'}`}>
              {updateStatusLabel}
            </span>
          </div>

          <button
            onClick={onUpdate}
            disabled={updating}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border text-xs shrink-0 cursor-pointer disabled:opacity-50 ${
              hasUpdate
                ? 'border-emerald-600/70 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300'
                : 'border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
            }`}
          >
            <RefreshCw className={`w-3 h-3 ${updating ? 'animate-spin' : ''}`} />
            {updating ? 'Updating...' : 'Update'}
          </button>
        </div>
      </div>
    </aside>
  )
}
