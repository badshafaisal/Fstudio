import { useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Cpu,
  Download,
  FolderOpen,
  Power,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react'
import { getModuleIcon } from '../../core/iconMap.js'
import { Alert, Badge, Button, Card, EmptyState, PillTabs, ProgressBar, SearchInput } from '../../components/ui'

const FILTER_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: 'installed', label: 'Installed' },
  { id: 'available', label: 'Available' },
  { id: 'AI', label: 'AI' },
  { id: 'Media', label: 'Media' },
  { id: 'Writing', label: 'Writing' },
  { id: 'Utilities', label: 'Utilities' },
]

export default function ModulesTab({
  modulesData,
  jobs = [],
  busyAction,
  onRequestInstall,
  onRequestUninstall,
  onToggleModule,
  onUploadZip,
  onRefreshCatalog,
  onOpenFolder,
  onCancelJob,
}) {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const fileRef = useRef(null)

  const modules = modulesData?.modules || []
  const activeJobByMod = useMemo(() => {
    const map = new Map()
    for (const j of jobs) {
      if ((j.kind === 'module_install' || j.kind === 'module_uninstall') && j.target_id) {
        if (!['completed', 'error', 'cancelled'].includes(j.status)) {
          map.set(j.target_id, j)
        }
      }
    }
    return map
  }, [jobs])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return modules.filter((m) => {
      if (filter === 'installed' && !m.installed) return false
      if (filter === 'available' && m.installed) return false
      if (['AI', 'Media', 'Writing', 'Utilities'].includes(filter)) {
        if (!String(m.category || '').toLowerCase().includes(filter.toLowerCase())) return false
      }
      if (!q) return true
      return (
        String(m.name || '').toLowerCase().includes(q) ||
        String(m.id || '').toLowerCase().includes(q) ||
        String(m.tagline || '').toLowerCase().includes(q) ||
        String(m.category || '').toLowerCase().includes(q)
      )
    })
  }, [modules, filter, query])

  const installedCount = modules.filter((m) => m.installed).length

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SearchInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tools..."
          className="w-full sm:w-56"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept=".zip"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onUploadZip(f)
              e.target.value = ''
            }}
          />
          <Button
            size="xs"
            variant="secondary"
            icon={Upload}
            loading={busyAction === 'upload_module'}
            onClick={() => fileRef.current?.click()}
            title="Install an offline or custom .zip module bundle"
          >
            Install .zip
          </Button>
          <Button
            size="xs"
            variant="ghost"
            icon={FolderOpen}
            onClick={() => onOpenFolder('modules')}
            title="Open modules/ folder"
          >
            Folder
          </Button>
          <Button
            size="xs"
            variant="ghost"
            icon={RefreshCw}
            loading={busyAction === 'refresh_catalog'}
            onClick={onRefreshCatalog}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <PillTabs options={FILTER_OPTIONS} value={filter} onChange={setFilter} size="xs" />
        <span className="text-[11px] text-ink-muted">
          {installedCount} of {modules.length} installed · Core v{modulesData?.core_version || '0.3.0'}
        </span>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No tools match your filter" description="Try another category or clear search." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filtered.map((mod) => {
            const Icon = getModuleIcon(mod.icon)
            const activeJob = activeJobByMod.get(mod.id)
            const est = mod.size_estimates_mb || {}
            const totalEst = Math.round(Number(est.code || 0) + Number(est.python_deps || 0))
            const hasModels = (mod.models || []).length > 0

            return (
              <Card key={mod.id} className="p-3 flex flex-col justify-between gap-2.5">
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className="w-7 h-7 rounded-[var(--radius-xs)] flex items-center justify-center shrink-0 bg-elevated"
                      >
                        <Icon className={`w-4 h-4 ${mod.accent || 'text-accent'}`} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-ink truncate">{mod.name}</span>
                          <span className="text-[10px] font-mono text-ink-muted shrink-0">
                            v{mod.installed_version || mod.catalog_version || '1.0.0'}
                          </span>
                        </div>
                        <p className="text-[10px] text-ink-muted truncate">{mod.category}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {mod.requires_gpu && (
                        <Badge tone={mod.gpu_blocked ? 'danger' : 'info'}>
                          <Cpu className="w-2.5 h-2.5" />
                          GPU
                        </Badge>
                      )}
                      {mod.installed ? (
                        mod.error ? (
                          <Badge tone="danger">Error</Badge>
                        ) : mod.enabled ? (
                          <Badge tone="accent">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            Installed
                          </Badge>
                        ) : (
                          <Badge tone="neutral">Disabled</Badge>
                        )
                      ) : (
                        <Badge tone="neutral">
                          {totalEst > 0 ? `~${totalEst} MB` : 'Core'}
                          {hasModels ? ' +model' : ''}
                        </Badge>
                      )}
                    </div>
                  </div>

                  <p className="text-[11px] text-ink-2 leading-snug line-clamp-2">
                    {mod.tagline || mod.description}
                  </p>

                  {mod.gpu_blocked && !mod.installed && (
                    <p className="text-[10px] text-warning leading-snug">
                      {mod.gpu_block_reason || 'Requires an NVIDIA GPU — install Voice Studio Lite (CPU) instead.'}
                    </p>
                  )}

                  {mod.error && (
                    <Alert tone="error" compact>
                      <span className="inline-flex items-center gap-1 text-[10px] break-all">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        {mod.error}
                      </span>
                    </Alert>
                  )}

                  {activeJob && (
                    <div className="space-y-1 pt-0.5">
                      <ProgressBar value={activeJob.percent || 10} tone="accent" />
                      <div className="flex items-center justify-between gap-2 text-[10px] text-ink-muted">
                        <span className="truncate">{activeJob.detail || activeJob.status}</span>
                        <button
                          type="button"
                          onClick={() => onCancelJob(activeJob.job_id)}
                          className="text-danger hover:underline cursor-pointer shrink-0"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-line-subtle">
                  <span className="text-[10px] font-mono text-ink-muted truncate">
                    {mod.installed ? `modules/${mod.id}/` : mod.in_catalog ? 'Official catalog' : 'Local'}
                  </span>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {mod.installed ? (
                      <>
                        {mod.update_available && (
                          <Button
                            size="xs"
                            variant="info"
                            icon={ArrowUpCircle}
                            disabled={Boolean(activeJob) || mod.core_incompatible}
                            title={mod.core_incompatible ? mod.incompatible_reason : `Update to v${mod.catalog_version}`}
                            onClick={() => onRequestInstall(mod)}
                          >
                            Update
                          </Button>
                        )}
                        <Button
                          size="xs"
                          variant="ghost"
                          icon={Power}
                          disabled={Boolean(activeJob) || busyAction === `toggle:${mod.id}`}
                          onClick={() => onToggleModule(mod.id, !mod.enabled)}
                          title={mod.enabled ? 'Temporarily disable without deleting' : 'Re-enable module'}
                        >
                          {mod.enabled ? 'Disable' : 'Enable'}
                        </Button>
                        <Button
                          size="xs"
                          variant="danger"
                          icon={Trash2}
                          disabled={Boolean(activeJob)}
                          onClick={() => onRequestUninstall(mod)}
                        >
                          Uninstall
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="xs"
                        variant="primary"
                        icon={Download}
                        disabled={Boolean(activeJob) || mod.gpu_blocked || mod.core_incompatible}
                        title={
                          mod.core_incompatible
                            ? mod.incompatible_reason
                            : mod.gpu_blocked
                            ? mod.gpu_block_reason || 'Requires an NVIDIA GPU'
                            : undefined
                        }
                        onClick={() => onRequestInstall(mod)}
                      >
                        {mod.gpu_blocked ? 'GPU Only' : mod.core_incompatible ? 'Update Core' : 'Install'}
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
