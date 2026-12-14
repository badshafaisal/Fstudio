import { Cpu, Download, FolderKanban, Loader2 } from 'lucide-react'

export default function TopHeader({
  currentProject,
  activeFolder,
  selectedFile,
  projectsRoot,
  activeDownloadJobs,
  health,
  onBackToHub,
  onOpenDownloader,
}) {
  return (
    <header className="h-11 shrink-0 border-b border-zinc-800 bg-zinc-900/80 px-4 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onBackToHub}
          title="Return to Projects Hub"
          className="flex items-center gap-1.5 font-semibold text-sm text-zinc-100 hover:text-emerald-300 cursor-pointer shrink-0"
        >
          <FolderKanban className="w-4 h-4 text-emerald-400" />
          <span>StudioOS</span>
        </button>
        <span className="text-zinc-700">/</span>
        <span className="text-xs text-zinc-400 truncate" title={projectsRoot?.path || ''}>
          {currentProject
            ? selectedFile
              ? selectedFile.path
              : activeFolder || currentProject.name
            : 'All Projects'}
        </span>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <button
          onClick={onOpenDownloader}
          title="Download video, audio, or image from URL (runs in background)"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border text-xs cursor-pointer ${
            activeDownloadJobs.length > 0
              ? 'border-sky-700/80 bg-sky-950/60 hover:bg-sky-950 text-sky-200'
              : 'border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
          }`}
        >
          {activeDownloadJobs.length > 0 ? (
            <>
              <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin" />
              <span>
                Queue ({activeDownloadJobs.length}) ·{' '}
                {Math.round(Number(activeDownloadJobs[0]?.percent || 0))}%
              </span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Download URL</span>
            </>
          )}
        </button>

        {health && (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] border border-zinc-800 bg-zinc-950 text-xs text-emerald-400 uppercase">
            <Cpu className="w-3 h-3" />
            {health.compute_device} ({health.cuda_devices})
          </span>
        )}
      </div>
    </header>
  )
}
