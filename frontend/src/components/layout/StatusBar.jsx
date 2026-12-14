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
    <footer className="h-7 shrink-0 border-t border-zinc-800 bg-zinc-950 px-3 flex items-center justify-between gap-4 text-[11px] text-zinc-500">
      <div className="flex items-center gap-3 min-w-0">
        <span className="inline-flex items-center gap-1.5 truncate">
          <FolderOpen className="w-3 h-3 text-emerald-500/80 shrink-0" />
          <span className="font-mono text-zinc-400 truncate">{targetLabel}</span>
        </span>
        {currentProject && (
          <span className="hidden sm:inline text-zinc-600">
            · {folderCount} root {folderCount === 1 ? 'folder' : 'folders'}
          </span>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {activeDownloadJobs.length > 0 && (
          <span className="inline-flex items-center gap-1.5 text-sky-400">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>
              {activeDownloadJobs.length} background {activeDownloadJobs.length === 1 ? 'job' : 'jobs'}
            </span>
          </span>
        )}
        {health && (
          <span className="inline-flex items-center gap-1 text-zinc-400 uppercase">
            <Cpu className="w-3 h-3 text-emerald-500/80" />
            {health.compute_device}
          </span>
        )}
      </div>
    </footer>
  )
}
