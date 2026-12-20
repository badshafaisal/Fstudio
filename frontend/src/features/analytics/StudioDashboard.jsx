import { useMemo, useState } from 'react'
import {
  Activity,
  ArrowRight,
  BarChart3,
  Cpu,
  Film,
  Folder,
  Gauge,
  HardDrive,
  MemoryStick,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { formatBytes } from '../../api/client.js'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  Panel,
  PillTabs,
  ProgressBar,
} from '../../components/ui'
import { formatDuration, formatShortDate, toneForPercent } from './formatters.js'
import { useLiveTelemetry, useStudioOverview } from './useAnalytics.js'
import SparklineCard from './SparklineCard.jsx'
import LargestFilesTable from './StorageBreakdownPanel.jsx'
import CacheCleanupPanel from './CacheCleanupPanel.jsx'
import ScreenTimePanel from './ScreenTimePanel.jsx'

const SECTION_TABS = [
  { id: 'all', label: 'Overview' },
  { id: 'storage', label: 'Storage & Files' },
  { id: 'hardware', label: 'Hardware' },
  { id: 'activity', label: 'Screen Time' },
]

const DRIVE_TEXT = {
  accent: 'text-accent',
  warning: 'text-warning',
  danger: 'text-danger',
}

export default function StudioDashboard({
  canCompress = false,
  onOpenProject,
  onInspectProjectStorage,
  onOpenFileInProject,
  onCompressFileInProject,
  onRefreshProjects,
  onOpenManager,
  onNotify,
}) {
  const [section, setSection] = useState('all')
  const { data, loading, error, busyAction, refresh, clearCaches, deleteFile, updatePrefs } =
    useStudioOverview({ onNotify, onRefreshProjects })

  const pollHardware = section === 'all' || section === 'hardware'
  const telemetry = useLiveTelemetry(pollHardware)

  const historySeries = useMemo(() => {
    const h = telemetry?.history || []
    return {
      gpu: h.map((p) => p.gpu_pct),
      vram: h.map((p) => p.vram_pct),
      ram: h.map((p) => p.ram_pct),
      cpu: h.map((p) => p.cpu_pct),
    }
  }, [telemetry])

  if (loading && !data) {
    return (
      <main className="flex-1 overflow-y-auto p-6 lg:p-8">
        <div className="max-w-6xl mx-auto py-16 text-center text-xs text-ink-muted">
          Analyzing studio storage &amp; hardware telemetry...
        </div>
      </main>
    )
  }

  const disk = data?.disk
  const projectsData = data?.projects
  const studioStorage = data?.studio_storage
  const caches = data?.caches
  const safeTargets = (caches?.items || [])
    .filter((c) => c.safe_auto && c.bytes > 0)
    .map((c) => c.key)
  const driveTone = disk?.low_disk ? 'danger' : disk?.warn_disk ? 'warning' : 'accent'

  const gpu = telemetry?.gpu
  const ram = telemetry?.ram
  const cpu = telemetry?.cpu
  const peaks = telemetry?.peaks || {}
  const pressure = telemetry?.pressure

  return (
    <main className="flex-1 overflow-y-auto p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-line-subtle">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-accent shrink-0" />
              <h1 className="text-lg font-semibold text-ink tracking-tight">Studio Dashboard</h1>
            </div>
            <p className="text-xs text-ink-muted">
              Storage footprint, safe cache hygiene, live GPU/RAM/CPU load &amp; screen time analytics
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <PillTabs options={SECTION_TABS} value={section} onChange={setSection} />
            <IconButton
              size="sm"
              variant="secondary"
              icon={RefreshCw}
              label="Refresh storage scan"
              disabled={loading}
              onClick={() => refresh({ force: true })}
            />
          </div>
        </div>

        {error && (
          <Alert tone="error" compact>
            {error}
          </Alert>
        )}

        {disk?.low_disk && (
          <Alert tone="error" compact>
            Low disk space on projects drive ({formatBytes(disk.projects_drive_free_bytes)} free).
            Clean safe caches or compress large videos below before downloading or rendering.
          </Alert>
        )}

        {/* Top 4 Global KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Card className="p-3.5 space-y-1">
            <p className="text-[10px] uppercase tracking-wider text-ink-muted">All Projects Total</p>
            <p className="text-lg font-semibold font-mono text-ink">
              {formatBytes(projectsData?.projects_total_bytes || 0)}
            </p>
            <p className="text-[11px] text-ink-muted">
              {projectsData?.project_count || 0} projects · {projectsData?.total_files || 0} files
            </p>
          </Card>

          <Card className="p-3.5 flex flex-col justify-between gap-1">
            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-wider text-ink-muted">
                Fstudio App &amp; Models
              </p>
              <p className="text-lg font-semibold font-mono text-ink">
                {formatBytes(studioStorage?.total_bytes || 0)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenManager?.('storage')}
              className="text-[11px] text-accent hover:underline cursor-pointer text-left"
            >
              Inspect runtimes &amp; models →
            </button>
          </Card>

          <Card className="p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] uppercase tracking-wider text-ink-muted">Drive Free Space</p>
              <Badge tone={driveTone} mono size="xxs">
                {disk?.projects_drive_used_pct ?? 0}% used
              </Badge>
            </div>
            <p className={`text-lg font-semibold font-mono ${DRIVE_TEXT[driveTone] || 'text-accent'}`}>
              {formatBytes(disk?.projects_drive_free_bytes || 0)}
            </p>
            <ProgressBar value={disk?.projects_drive_used_pct || 0} tone={driveTone} height="h-1" />
            <p className="text-[10px] text-ink-muted">
              of {formatBytes(disk?.projects_drive_total_bytes || 0)} total
            </p>
          </Card>

          <Card className="p-3.5 flex flex-col justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-[10px] uppercase tracking-wider text-ink-muted">
                Reclaimable Safe Cache
              </p>
              <p className="text-lg font-semibold font-mono text-ink">
                {formatBytes(caches?.safe_reclaimable_bytes || 0)}
              </p>
            </div>
            <Button
              size="xs"
              variant={safeTargets.length > 0 ? 'primary' : 'secondary'}
              icon={Trash2}
              disabled={safeTargets.length === 0 || busyAction === 'clear_cache'}
              loading={busyAction === 'clear_cache'}
              onClick={() => clearCaches(safeTargets, 'Safe caches')}
            >
              Clean Safe Caches
            </Button>
          </Card>
        </div>

        {/* Live Hardware Telemetry Section */}
        {(section === 'all' || section === 'hardware') && (
          <Panel className="p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Activity className="w-4 h-4 text-accent shrink-0" />
                <div className="min-w-0">
                  <h2 className="text-xs font-semibold text-ink">
                    Live Hardware Load (2s polling while open)
                  </h2>
                  <p className="text-[11px] text-ink-muted truncate">
                    {pressure?.advice || 'Sampling GPU, VRAM, System RAM & CPU pressure...'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {telemetry?.active_job_count > 0 && (
                  <Badge tone="info" mono size="sm">
                    {telemetry.active_job_count} active job
                    {telemetry.active_job_count === 1 ? '' : 's'}
                  </Badge>
                )}
                {pressure && (
                  <Badge tone={pressure.tone} size="sm">
                    <Gauge className="w-3 h-3" />
                    {pressure.label}
                  </Badge>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <SparklineCard
                icon={Sparkles}
                title={gpu?.available ? gpu.name : 'NVIDIA GPU'}
                disabled={!gpu?.available}
                valueLabel={`${gpu?.util_pct ?? 0}%`}
                percent={gpu?.util_pct ?? 0}
                peakLabel={gpu?.available ? `Peak ${Math.round(peaks.gpu_pct || 0)}%` : 'CPU Only'}
                history={historySeries.gpu}
                tone={toneForPercent(gpu?.util_pct)}
                subLabel={
                  gpu?.available
                    ? [
                        gpu.temp_c != null ? `${Math.round(gpu.temp_c)}°C` : '',
                        gpu.power_w != null ? `${Math.round(gpu.power_w)}W` : '',
                        `Mode: ${String(gpu.compute_device || 'cpu').toUpperCase()}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : 'Running in CPU-only mode'
                }
              />

              <SparklineCard
                icon={HardDrive}
                title="GPU VRAM"
                disabled={!gpu?.available}
                valueLabel={
                  gpu?.available
                    ? `${formatBytes(gpu.vram_used_bytes)} / ${formatBytes(gpu.vram_total_bytes)}`
                    : 'N/A'
                }
                percent={gpu?.vram_pct ?? 0}
                peakLabel={gpu?.available ? `Peak ${Math.round(peaks.vram_pct || 0)}%` : ''}
                history={historySeries.vram}
                tone={toneForPercent(gpu?.vram_pct)}
                subLabel={
                  gpu?.available
                    ? `${formatBytes(Math.max(0, gpu.vram_total_bytes - gpu.vram_used_bytes))} VRAM free`
                    : 'No CUDA GPU VRAM'
                }
              />

              <SparklineCard
                icon={MemoryStick}
                title="System RAM"
                valueLabel={
                  ram ? `${formatBytes(ram.used_bytes)} / ${formatBytes(ram.total_bytes)}` : '—'
                }
                percent={ram?.percent ?? 0}
                peakLabel={`Peak ${Math.round(peaks.ram_pct || 0)}%`}
                history={historySeries.ram}
                tone={toneForPercent(ram?.percent)}
                subLabel={
                  ram
                    ? `${formatBytes(ram.available_bytes)} free · Backend ${formatBytes(
                        ram.process_rss_bytes
                      )}`
                    : ''
                }
              />

              <SparklineCard
                icon={Cpu}
                title={`CPU Load (${cpu?.cores || '—'} cores)`}
                valueLabel={cpu ? `${cpu.percent}%` : '—'}
                percent={cpu?.percent ?? 0}
                peakLabel={`Peak ${Math.round(peaks.cpu_pct || 0)}%`}
                history={historySeries.cpu}
                tone={toneForPercent(cpu?.percent)}
                subLabel={
                  data?.usage
                    ? `Today active: ${formatDuration(data.usage.today_seconds)}`
                    : 'Active compute load'
                }
              />
            </div>
          </Panel>
        )}

        {/* Per-Project Storage Ranking + Global Top 10 Largest Files + Caches */}
        {(section === 'all' || section === 'storage') && (
          <div className="space-y-4">
            <Panel className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-semibold text-ink">Storage by Project</h2>
                  <p className="text-[11px] text-ink-muted">
                    Click &quot;Inspect Storage&quot; to see folder breakdown and largest files inside a project
                  </p>
                </div>
                <Badge tone="neutral" mono size="xs">
                  {projectsData?.project_count || 0} projects
                </Badge>
              </div>

              {(projectsData?.projects || []).length === 0 ? (
                <EmptyState compact dashed={false} title="No projects yet." />
              ) : (
                <div className="space-y-2">
                  {(projectsData?.projects || []).map((proj) => (
                    <Card key={proj.path} className="p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div
                            className="w-8 h-8 rounded-[var(--radius-xs)] flex items-center justify-center shrink-0"
                            style={{ backgroundColor: 'var(--accent-soft)' }}
                          >
                            <Folder className="w-4 h-4 text-accent" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-ink truncate">
                                {proj.name}
                              </span>
                              <Badge tone="accent" mono size="xxs">
                                {formatBytes(proj.size_bytes)}
                              </Badge>
                              <span className="text-[10px] font-mono text-ink-muted">
                                {proj.share_pct}%
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[10px] text-ink-muted mt-0.5 flex-wrap">
                              <span>{proj.folder_count} folders</span>
                              <span>·</span>
                              <span>{proj.file_count} files</span>
                              {proj.video_count > 0 && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-0.5 text-info">
                                    <Film className="w-2.5 h-2.5" />
                                    {proj.video_count} videos
                                  </span>
                                </>
                              )}
                              {proj.preview_cache_bytes > 0 && (
                                <>
                                  <span>·</span>
                                  <span>Proxies: {formatBytes(proj.preview_cache_bytes)}</span>
                                </>
                              )}
                              <span>·</span>
                              <span>{formatShortDate(proj.modified)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            size="xs"
                            variant="secondary"
                            icon={BarChart3}
                            onClick={() => onInspectProjectStorage?.(proj.path)}
                          >
                            Inspect Storage
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => onOpenProject?.(proj.path)}
                          >
                            <span>Open</span>
                            <ArrowRight className="w-3 h-3" />
                          </Button>
                        </div>
                      </div>
                      <ProgressBar value={proj.share_pct} tone="accent" height="h-1" />
                    </Card>
                  ))}
                </div>
              )}
            </Panel>

            <LargestFilesTable
              title="Top 10 Largest Files (Across All Projects)"
              subtitle="Quickly spot oversized .mov or export files to compress or clean up"
              files={projectsData?.top_files || []}
              showProjectColumn
              canCompress={canCompress}
              busyAction={busyAction}
              onOpenFile={onOpenFileInProject}
              onCompressFile={onCompressFileInProject}
              onDeleteFile={deleteFile}
            />

            <CacheCleanupPanel
              caches={caches}
              prefs={data?.prefs}
              busyAction={busyAction}
              onClearCaches={clearCaches}
              onUpdatePrefs={updatePrefs}
            />
          </div>
        )}

        {/* Screen Time & Activity Section */}
        {(section === 'all' || section === 'activity') && (
          <ScreenTimePanel
            usage={data?.usage}
            mode="global"
            onOpenProject={onOpenProject}
          />
        )}
      </div>
    </main>
  )
}
