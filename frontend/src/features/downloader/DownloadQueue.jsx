import { AlertCircle, CheckCircle2, Loader2, Trash2, XCircle } from 'lucide-react'
import { API_URL } from '../../api/client.js'

function stageBadge(status) {
  switch (status) {
    case 'queued':
      return { label: 'Queued', cls: 'text-zinc-300 border-zinc-700 bg-zinc-800/80' }
    case 'downloading':
      return { label: 'DL', cls: 'text-sky-300 border-sky-800 bg-sky-950/60' }
    case 'converting':
      return { label: 'Conv', cls: 'text-amber-300 border-amber-800 bg-amber-950/60' }
    case 'proxying':
      return { label: 'Proxy', cls: 'text-purple-300 border-purple-800 bg-purple-950/60' }
    case 'completed':
      return { label: 'Saved', cls: 'text-emerald-300 border-emerald-800 bg-emerald-950/60' }
    case 'cancelled':
      return { label: 'Stop', cls: 'text-zinc-400 border-zinc-700 bg-zinc-900' }
    case 'error':
      return { label: 'Err', cls: 'text-red-300 border-red-800 bg-red-950/60' }
    default:
      return { label: status, cls: 'text-zinc-400 border-zinc-700 bg-zinc-900' }
  }
}

export default function DownloadQueue({ jobs, onRefreshJobs, compact = false }) {
  const handleCancelJob = async (jobId) => {
    try {
      await fetch(`${API_URL}/api/downloader/cancel/${encodeURIComponent(jobId)}`, {
        method: 'POST',
      })
      if (onRefreshJobs) onRefreshJobs()
    } catch {
      // Ignore
    }
  }

  const handleClearFinished = async () => {
    try {
      await fetch(`${API_URL}/api/downloader/jobs/clear`, { method: 'DELETE' })
      if (onRefreshJobs) onRefreshJobs()
    } catch {
      // Ignore
    }
  }

  return (
    <div className={compact ? 'space-y-1.5 h-full flex flex-col' : 'space-y-2'}>
      <div className="flex items-center justify-between gap-2 shrink-0">
        <span className="text-[11px] font-medium text-zinc-400">
          Queue ({jobs.length})
        </span>
        {jobs.some((j) => ['completed', 'error', 'cancelled'].includes(j.status)) && (
          <button
            type="button"
            onClick={handleClearFinished}
            className="inline-flex items-center gap-1 text-[10px] text-zinc-500 hover:text-zinc-200 cursor-pointer"
          >
            <Trash2 className="w-2.5 h-2.5" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {jobs.length === 0 ? (
        <div
          className={`rounded-[2px] border border-zinc-800/70 bg-zinc-950/40 text-center text-[11px] text-zinc-500 flex items-center justify-center ${
            compact ? 'flex-1 min-h-[54px] px-2' : 'py-4 px-3'
          }`}
        >
          {compact ? 'No active downloads' : 'Queue is empty. Add URLs and keep editing in the background.'}
        </div>
      ) : (
        <div
          className={`space-y-1.5 overflow-y-auto pr-0.5 ${
            compact ? 'max-h-[82px]' : 'max-h-56'
          }`}
        >
          {jobs.map((job) => {
            const badge = stageBadge(job.status)
            const isRunning = ['queued', 'downloading', 'converting', 'proxying'].includes(
              job.status
            )
            const pct = Math.max(0, Math.min(100, Number(job.percent || 0)))

            return (
              <div
                key={job.job_id}
                className={`rounded-[2px] border border-zinc-800 bg-zinc-950 ${
                  compact ? 'px-2 py-1.5 space-y-1' : 'p-2.5 space-y-1.5'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {job.status === 'completed' ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : job.status === 'error' ? (
                      <AlertCircle className="w-3 h-3 text-red-400 shrink-0" />
                    ) : isRunning ? (
                      <Loader2 className="w-3 h-3 text-sky-400 animate-spin shrink-0" />
                    ) : (
                      <XCircle className="w-3 h-3 text-zinc-500 shrink-0" />
                    )}
                    <span className="text-[11px] text-zinc-200 truncate" title={job.title || job.url}>
                      {job.title || job.url}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isRunning && (
                      <span className="text-[10px] font-mono text-zinc-400">{pct.toFixed(0)}%</span>
                    )}
                    <span className={`px-1 py-0.5 rounded-[2px] border text-[9px] leading-none ${badge.cls}`}>
                      {badge.label}
                    </span>
                    {isRunning && (
                      <button
                        type="button"
                        onClick={() => handleCancelJob(job.job_id)}
                        title="Cancel job"
                        className="text-zinc-400 hover:text-red-400 cursor-pointer"
                      >
                        <XCircle className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {(isRunning || job.status === 'completed') && (
                  <div className="h-1 w-full rounded-[1px] bg-zinc-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        job.status === 'completed'
                          ? 'bg-emerald-500'
                          : job.status === 'converting'
                          ? 'bg-amber-400'
                          : job.status === 'proxying'
                          ? 'bg-purple-400'
                          : 'bg-sky-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}

                {!compact && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                    <span className="font-mono truncate">
                      {job.output_file || job.target_folder || '/'}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {job.proxy_used && <span className="text-sky-400/80">Proxy</span>}
                      {job.speed && <span>{job.speed}</span>}
                      {job.eta && <span>ETA {job.eta}</span>}
                    </div>
                  </div>
                )}

                {job.error && (
                  <p className="text-[10px] text-red-400 truncate" title={job.error}>
                    {job.error}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
