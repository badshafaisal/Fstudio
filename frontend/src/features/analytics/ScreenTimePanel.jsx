import { CheckCircle2, Clock, Folder, Layers, XCircle, Ban } from 'lucide-react'
import { Badge, Card, EmptyState, Panel, ProgressBar } from '../../components/ui'
import { formatDuration, formatIsoShort, formatJobDuration } from './formatters.js'

const STATUS_BADGE = {
  completed: { tone: 'accent', icon: CheckCircle2, label: 'Done' },
  error: { tone: 'danger', icon: XCircle, label: 'Failed' },
  cancelled: { tone: 'warning', icon: Ban, label: 'Cancelled' },
}

export default function ScreenTimePanel({
  usage,
  mode = 'global', // 'global' | 'project'
  onOpenProject,
}) {
  if (!usage) return null
  const daily = usage.daily_series || []
  const maxDaySec = Math.max(60, ...daily.map((d) => Number(d.seconds || 0)))
  const byProject = usage.by_project || []
  const byTool = usage.by_tool || []
  const recentJobs = mode === 'global' ? usage.job_stats?.recent || [] : usage.recent_jobs || []
  const jobStats = usage.job_stats || null

  return (
    <div className="space-y-4">
      {/* Top Time Summary + 7-Day Activity Bar Chart */}
      <Panel className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-accent shrink-0" />
            <div>
              <h3 className="text-xs font-semibold text-ink">
                {mode === 'global' ? 'Screen Time & Studio Activity' : 'Project Screen Time'}
              </h3>
              <p className="text-[11px] text-ink-muted">
                AFK-proof active tracking (pauses automatically after 2 min idle or hidden tab)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Badge tone="accent" mono size="sm">
              Today: {formatDuration(usage.today_seconds)}
            </Badge>
            <Badge tone="info" mono size="sm">
              7 Days: {formatDuration(usage.week_seconds)}
            </Badge>
            <Badge tone="neutral" mono size="sm">
              All-Time: {formatDuration(usage.all_time_seconds)}
            </Badge>
          </div>
        </div>

        {/* 7-Day Vertical Bar Chart */}
        <div className="rounded-[var(--radius-sm)] border border-line-subtle bg-surface p-3.5">
          <div className="grid grid-cols-7 gap-2 items-end h-28">
            {daily.map((d) => {
              const sec = Number(d.seconds || 0)
              const heightPct = sec > 0 ? Math.max(8, Math.round((sec / maxDaySec) * 100)) : 2
              const isToday = d.label === 'Today'
              return (
                <div
                  key={d.date}
                  title={`${d.short_date}: ${formatDuration(sec)}`}
                  className="h-full flex flex-col items-center justify-end gap-1.5 min-w-0"
                >
                  <span className="text-[10px] font-mono text-ink-muted truncate">
                    {sec > 0 ? formatDuration(sec) : '—'}
                  </span>
                  <div className="w-full max-w-[38px] flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-[var(--radius-xs)] transition-all duration-300 ${
                        sec === 0
                          ? 'bg-elevated'
                          : isToday
                          ? 'bg-accent-solid'
                          : 'bg-info/75'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span
                    className={`text-[10px] truncate ${
                      isToday ? 'font-semibold text-accent' : 'text-ink-muted'
                    }`}
                  >
                    {d.label}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        {/* Breakdown: By Project (Global) & By Tool */}
        <div className={`grid grid-cols-1 ${mode === 'global' ? 'lg:grid-cols-2' : ''} gap-3`}>
          {mode === 'global' && (
            <Card className="p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Folder className="w-3.5 h-3.5 text-accent" />
                  Time by Project
                </span>
                <span className="text-[10px] text-ink-muted">{byProject.length} tracked</span>
              </div>
              {byProject.length === 0 ? (
                <p className="text-[11px] text-ink-muted py-3 text-center">
                  Active time inside projects will appear here automatically.
                </p>
              ) : (
                <div className="space-y-2">
                  {byProject.slice(0, 6).map((row) => (
                    <div key={row.project_path} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => onOpenProject?.(row.project_path)}
                          className="text-ink hover:text-accent truncate cursor-pointer text-left transition-colors"
                        >
                          {row.project_path}
                        </button>
                        <span className="text-[11px] font-mono text-ink-2 shrink-0">
                          {formatDuration(row.seconds)} ({row.pct}%)
                        </span>
                      </div>
                      <ProgressBar value={row.pct} tone="accent" height="h-1" />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          <Card className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Layers className="w-3.5 h-3.5 text-info" />
                Time by Tool
              </span>
              <span className="text-[10px] text-ink-muted">{byTool.length} tools</span>
            </div>
            {byTool.length === 0 ? (
              <p className="text-[11px] text-ink-muted py-3 text-center">
                Tool usage will appear here as you work across Fstudio.
              </p>
            ) : (
              <div className="space-y-2">
                {byTool.slice(0, 6).map((row) => (
                  <div key={row.tool_id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-ink truncate">{row.label}</span>
                      <span className="text-[11px] font-mono text-ink-2 shrink-0">
                        {formatDuration(row.seconds)} ({row.pct}%)
                      </span>
                    </div>
                    <ProgressBar value={row.pct} tone="info" height="h-1" />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </Panel>

      {/* Finished Jobs Log */}
      <Panel className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-ink">Recent Background Tasks</h3>
            <p className="text-[11px] text-ink-muted">
              Downloads, FFmpeg conversions, transcriptions &amp; AI voice renders
            </p>
          </div>
          {jobStats && (
            <div className="flex items-center gap-1.5">
              <Badge tone="accent" mono size="xs">
                {jobStats.completed} Done
              </Badge>
              {jobStats.error > 0 && (
                <Badge tone="danger" mono size="xs">
                  {jobStats.error} Failed
                </Badge>
              )}
              {jobStats.cancelled > 0 && (
                <Badge tone="warning" mono size="xs">
                  {jobStats.cancelled} Cancelled
                </Badge>
              )}
            </div>
          )}
        </div>

        {recentJobs.length === 0 ? (
          <EmptyState
            compact
            dashed={false}
            title="No completed tasks recorded yet. Run a download, render, or voice job to track history."
          />
        ) : (
          <div className="divide-y divide-line-subtle border border-line-subtle rounded-[var(--radius-sm)] bg-surface overflow-hidden">
            {recentJobs.slice(0, 10).map((job) => {
              const st = STATUS_BADGE[job.status] || STATUS_BADGE.completed
              const StIcon = st.icon
              return (
                <div
                  key={job.job_id}
                  className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Badge tone={st.tone} size="xxs" className="shrink-0">
                      <StIcon className="w-2.5 h-2.5" />
                      {st.label}
                    </Badge>
                    <Badge tone="neutral" size="xxs" className="shrink-0">
                      {job.module_label}
                    </Badge>
                    <span className="text-ink truncate" title={job.title}>
                      {job.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 text-[11px] text-ink-muted font-mono">
                    <span>{formatJobDuration(job.duration_sec)}</span>
                    <span className="hidden sm:inline">{formatIsoShort(job.finished_at)}</span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Panel>
    </div>
  )
}
