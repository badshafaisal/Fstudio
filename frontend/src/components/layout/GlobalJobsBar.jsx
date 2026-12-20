import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import { Badge, Button, IconButton, Panel, ProgressBar } from '../ui'

const TONE_BY_STATUS = {
  completed: 'accent',
  error: 'danger',
  cancelled: 'warning',
  waiting: 'warning',
  queued: 'info',
}

function StatusIcon({ status }) {
  if (status === 'completed') return <CheckCircle2 className="w-3.5 h-3.5 text-accent shrink-0" />
  if (status === 'error') return <AlertCircle className="w-3.5 h-3.5 text-danger shrink-0" />
  if (status === 'cancelled') return <XCircle className="w-3.5 h-3.5 text-warning shrink-0" />
  return <Loader2 className="w-3.5 h-3.5 text-info animate-spin shrink-0" />
}

export default function GlobalJobsBar({
  jobs = [],
  activeJobs = [],
  finishedJobs = [],
  overallPercent = 0,
  expanded = false,
  onToggleExpand,
  onCancelJob,
  onClearFinished,
  onOpenTool,
}) {
  const hasActive = activeJobs.length > 0
  const primary = activeJobs[0] || null
  const recentErrors = finishedJobs.filter((j) => j.status === 'error')
  const showBanner = hasActive || expanded

  if (!showBanner) return null

  const barTone = primary?.status === 'waiting' ? 'warning' : 'accent'
  const extraCount = Math.max(0, activeJobs.length - 1)

  return (
    <div className="relative shrink-0 z-30">
      {/* Expandable Live Activity Drawer (Floating directly above bottom progress bar) */}
      {expanded && (
        <Panel className="absolute bottom-full right-3 mb-1.5 w-[min(94vw,500px)] max-h-[54vh] flex flex-col shadow-lg !border-line overflow-hidden studio-animate-fade">
          <div className="px-3 py-2 border-b border-line-subtle bg-elevated flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-ink">Background Tasks</span>
              {hasActive && (
                <Badge tone="info" size="xxs">
                  {activeJobs.length} running
                </Badge>
              )}
              {recentErrors.length > 0 && (
                <Badge tone="danger" size="xxs">
                  {recentErrors.length} failed
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-1">
              {finishedJobs.length > 0 && (
                <Button size="xs" variant="subtle" icon={Trash2} onClick={onClearFinished}>
                  Clear Done
                </Button>
              )}
              <IconButton size="xs" variant="ghost" icon={X} label="Collapse tasks" onClick={onToggleExpand} />
            </div>
          </div>

          <div className="p-2.5 space-y-2 overflow-y-auto">
            {jobs.length === 0 ? (
              <p className="text-xs text-ink-muted text-center py-4">No background tasks running.</p>
            ) : (
              jobs.map((job) => (
                <div
                  key={job.job_id}
                  className={`rounded-[var(--radius-sm)] border p-2.5 space-y-1.5 ${
                    job.status === 'error'
                      ? 'border-danger/50 bg-danger-soft/30'
                      : 'border-line-subtle bg-input'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <StatusIcon status={job.status} />
                      <Badge tone={TONE_BY_STATUS[job.status] || 'info'} size="xxs">
                        {job.module_label}
                      </Badge>
                      <span className="text-xs font-medium text-ink truncate" title={job.title}>
                        {job.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {job.active && (
                        <span className="text-[10.5px] font-mono font-semibold text-accent">
                          {Math.round(job.percent)}%
                        </span>
                      )}
                      {onOpenTool && (
                        <IconButton
                          size="xs"
                          variant="ghost"
                          icon={ArrowUpRight}
                          label={`Open ${job.module_label}`}
                          onClick={() => onOpenTool(job.module_id)}
                        />
                      )}
                      {job.active && (
                        <IconButton
                          size="xs"
                          variant="ghost"
                          icon={X}
                          label="Cancel task"
                          onClick={() => onCancelJob(job.job_id)}
                        />
                      )}
                    </div>
                  </div>

                  {job.active && (
                    <ProgressBar
                      value={job.percent}
                      tone={job.status === 'waiting' ? 'warning' : 'accent'}
                      height="h-1.5"
                    />
                  )}

                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span
                      className={`truncate ${job.status === 'error' ? 'text-danger' : 'text-ink-muted'}`}
                      title={job.error || job.detail}
                    >
                      {job.status === 'error' ? job.error || 'Task failed' : job.detail || job.status}
                    </span>
                    {!job.active && (
                      <span className="font-mono uppercase text-[9.5px] text-ink-muted shrink-0">
                        {job.status}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </Panel>
      )}

      {/* Persistent Universal Progress Strip (Stays visible across ALL pages while active!) */}
      {hasActive && primary && (
        <div className="border-t border-accent-border/60 bg-surface px-4 py-1.5 flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleExpand}
            className="flex items-center gap-2 min-w-0 max-w-[42%] text-left cursor-pointer"
            title="Click to inspect all background jobs"
          >
            <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
            <Badge tone="accent" size="xxs" className="shrink-0">
              {primary.module_label}
            </Badge>
            <span className="text-[11px] font-medium text-ink truncate">{primary.title}</span>
          </button>

          <div className="flex-1 min-w-[90px] flex items-center gap-2">
            <ProgressBar
              value={activeJobs.length > 1 ? overallPercent : primary.percent}
              tone={barTone}
              height="h-1.5"
            />
            <span className="text-[10.5px] font-mono font-semibold text-accent shrink-0 w-9 text-right">
              {Math.round(activeJobs.length > 1 ? overallPercent : primary.percent)}%
            </span>
          </div>

          <span className="hidden lg:inline text-[10.5px] text-ink-muted truncate max-w-[200px]">
            {primary.detail}
          </span>

          <div className="flex items-center gap-1 shrink-0">
            {extraCount > 0 && (
              <button type="button" onClick={onToggleExpand} className="cursor-pointer">
                <Badge tone="info" size="xxs">
                  +{extraCount} more
                </Badge>
              </button>
            )}
            {onOpenTool && (
              <IconButton
                size="xs"
                variant="ghost"
                icon={ArrowUpRight}
                label={`Jump to ${primary.module_label}`}
                onClick={() => onOpenTool(primary.module_id)}
              />
            )}
            <IconButton
              size="xs"
              variant="ghost"
              icon={X}
              label="Cancel current task"
              onClick={() => onCancelJob(primary.job_id)}
            />
            <IconButton
              size="xs"
              variant="subtle"
              icon={expanded ? ChevronDown : ChevronUp}
              label={expanded ? 'Hide queue' : 'Show all background tasks'}
              onClick={onToggleExpand}
            />
          </div>
        </div>
      )}
    </div>
  )
}
