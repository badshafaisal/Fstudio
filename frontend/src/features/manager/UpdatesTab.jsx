import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Cpu,
  Download,
  GitBranch,
  RefreshCw,
  RotateCw,
  Sparkles,
} from 'lucide-react'
import { getModuleIcon } from '../../core/iconMap.js'
import { Alert, Badge, Button, Card, Checkbox, ProgressBar } from '../../components/ui'

export default function UpdatesTab({
  modulesData,
  coreUpdate,
  coreRestartNeeded = false,
  jobs = [],
  busyAction,
  onCheckAll,
  onApplyCoreUpdate,
  onUpdateModule,
  onUpdateAllModules,
  onInstallNew,
  onRestart,
  onCancelJob,
}) {
  const [forceDev, setForceDev] = useState(false)
  const modules = modulesData?.modules || []
  const devGitMode = Boolean(modulesData?.dev_git_mode)

  const activeJobByMod = useMemo(() => {
    const map = new Map()
    for (const j of jobs) {
      if ((j.kind === 'module_install' || j.kind === 'module_uninstall') && j.target_id) {
        if (!['completed', 'error', 'cancelled'].includes(j.status)) map.set(j.target_id, j)
      }
    }
    return map
  }, [jobs])

  const updatable = useMemo(
    () => modules.filter((m) => m.installed && m.update_available),
    [modules]
  )
  const compatibleUpdatable = useMemo(
    () => updatable.filter((m) => !m.core_incompatible),
    [updatable]
  )
  const availableNew = useMemo(
    () => modules.filter((m) => !m.installed && m.in_catalog),
    [modules]
  )

  const coreHasUpdate = Boolean(coreUpdate?.remote_configured && coreUpdate?.update_available)
  const coreDirty = Boolean(coreUpdate?.dirty)
  const pendingCommits = coreUpdate?.pending_commits || []

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] text-ink-muted">
          Core v<span className="font-mono text-ink-2">{modulesData?.core_version || '0.3.1'}</span>
          {modulesData?.last_catalog_sync && (
            <span>
              {' '}
              · Catalog synced <span className="font-mono">{modulesData.last_catalog_sync.replace('T', ' ').replace('+00:00', ' UTC')}</span>
            </span>
          )}
        </div>
        <Button
          size="xs"
          variant="secondary"
          icon={RefreshCw}
          loading={busyAction === 'check_updates'}
          onClick={onCheckAll}
        >
          Check for Updates
        </Button>
      </div>

      {devGitMode && (
        <Alert tone="info" compact>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px]">
              <GitBranch className="w-3.5 h-3.5 shrink-0" />
              Developer Git repo detected in <span className="font-mono">modules/</span>. Updates are protected from overwriting local edits.
            </span>
            <Checkbox
              checked={forceDev}
              onChange={(e) => setForceDev(e.target.checked)}
              label="Allow overwrite"
            />
          </div>
        </Alert>
      )}

      {/* 1. Core Update Section */}
      <section className="space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          Fstudio Core
        </h3>
        <Card className="p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-ink">
                  Fstudio v{coreUpdate?.core_version || modulesData?.core_version || '0.3.1'}
                </span>
                {coreUpdate?.branch && (
                  <Badge tone="neutral" mono>
                    {coreUpdate.branch} · {coreUpdate.current_commit}
                  </Badge>
                )}
                {coreHasUpdate ? (
                  <Badge tone="accent">
                    <ArrowUpCircle className="w-2.5 h-2.5" />
                    {coreUpdate.behind_count} update{coreUpdate.behind_count === 1 ? '' : 's'} available
                  </Badge>
                ) : coreUpdate?.remote_configured ? (
                  <Badge tone="neutral">
                    <CheckCircle2 className="w-2.5 h-2.5 text-accent" />
                    Up to date
                  </Badge>
                ) : (
                  <Badge tone="neutral">Local mode</Badge>
                )}
              </div>
              <p className="text-[11px] text-ink-muted">
                Safe fast-forward pull (`git pull --ff-only`). User projects, models, modules, and database are never touched.
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {coreRestartNeeded && (
                <Button
                  size="xs"
                  variant="warning"
                  icon={RotateCw}
                  loading={busyAction === 'restart'}
                  onClick={onRestart}
                >
                  Restart Now
                </Button>
              )}
              {coreHasUpdate && (
                <Button
                  size="xs"
                  variant="primary"
                  icon={ArrowUpCircle}
                  loading={busyAction === 'core_update'}
                  disabled={coreDirty || busyAction === 'core_update'}
                  onClick={onApplyCoreUpdate}
                >
                  Update Core
                </Button>
              )}
            </div>
          </div>

          {coreDirty && (
            <Alert tone="warning" compact>
              <span className="inline-flex items-center gap-1.5 text-[11px]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Uncommitted edits in Core files. Commit, stash, or revert them before updating to avoid merge conflicts.
              </span>
            </Alert>
          )}

          {coreUpdate?.fetch_error && (
            <Alert tone="error" compact>
              <span className="text-[11px]">{coreUpdate.fetch_error}</span>
            </Alert>
          )}

          {pendingCommits.length > 0 && (
            <div className="rounded-[var(--radius-xs)] border border-line-subtle bg-input p-2.5 space-y-1 max-h-36 overflow-y-auto">
              {pendingCommits.slice(0, 10).map((c) => (
                <div key={c.hash} className="flex items-start gap-2 text-[11px]">
                  <span className="font-mono text-accent shrink-0">{c.hash}</span>
                  <span className="text-ink-2 break-words">{c.subject}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </section>

      {/* 2. Module Updates Section */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Tool Updates ({updatable.length})
          </h3>
          {compatibleUpdatable.length > 0 && (
            <Button
              size="xs"
              variant="primary"
              icon={ArrowUpCircle}
              loading={busyAction === 'update_all'}
              disabled={devGitMode && !forceDev}
              onClick={() => onUpdateAllModules(forceDev)}
            >
              Update All ({compatibleUpdatable.length})
            </Button>
          )}
        </div>

        {updatable.length === 0 ? (
          <Card className="p-3.5 flex items-center gap-2 text-xs text-ink-2">
            <CheckCircle2 className="w-4 h-4 text-accent shrink-0" />
            <span>All installed tools are up to date.</span>
          </Card>
        ) : (
          <div className="space-y-2">
            {updatable.map((mod) => {
              const Icon = getModuleIcon(mod.icon)
              const activeJob = activeJobByMod.get(mod.id)
              return (
                <Card key={mod.id} className="p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-7 h-7 rounded-[var(--radius-xs)] bg-elevated flex items-center justify-center shrink-0">
                        <Icon className={`w-4 h-4 ${mod.accent || 'text-accent'}`} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-ink truncate">{mod.name}</span>
                          <Badge tone="info" mono>
                            v{mod.installed_version} → v{mod.catalog_version}
                          </Badge>
                          {mod.core_incompatible && <Badge tone="warning">Needs newer Core</Badge>}
                        </div>
                        <p className="text-[11px] text-ink-2 truncate mt-0.5">
                          {mod.update_changelog || mod.tagline || 'Updated bundle with automatic rollback safety.'}
                        </p>
                      </div>
                    </div>

                    <Button
                      size="xs"
                      variant="primary"
                      icon={ArrowUpCircle}
                      disabled={
                        Boolean(activeJob) ||
                        mod.core_incompatible ||
                        (devGitMode && !forceDev)
                      }
                      onClick={() => onUpdateModule({ module_id: mod.id, force: forceDev })}
                    >
                      Update
                    </Button>
                  </div>

                  {mod.core_incompatible && (
                    <Alert tone="warning" compact>
                      <span className="text-[11px]">{mod.incompatible_reason}</span>
                    </Alert>
                  )}

                  {activeJob && (
                    <div className="space-y-1">
                      <ProgressBar value={activeJob.percent || 12} tone="accent" />
                      <div className="flex items-center justify-between text-[10px] text-ink-muted">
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
                </Card>
              )
            })}
          </div>
        )}
      </section>

      {/* 3. Available / New in Catalog */}
      {availableNew.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
            <Sparkles className="w-3 h-3 text-accent" />
            <span>Available to Install ({availableNew.length})</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {availableNew.map((mod) => {
              const Icon = getModuleIcon(mod.icon)
              const activeJob = activeJobByMod.get(mod.id)
              return (
                <Card key={mod.id} className="p-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${mod.accent || 'text-accent'}`} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-medium text-ink truncate">{mod.name}</span>
                        {mod.requires_gpu && (
                          <Badge tone={mod.gpu_blocked ? 'danger' : 'info'} size="xxs">
                            <Cpu className="w-2.5 h-2.5" />
                            GPU
                          </Badge>
                        )}
                      </div>
                      <p className="text-[10px] text-ink-muted truncate">{mod.tagline}</p>
                    </div>
                  </div>
                  <Button
                    size="xs"
                    variant="secondary"
                    icon={Download}
                    disabled={Boolean(activeJob) || mod.gpu_blocked || mod.core_incompatible}
                    onClick={() => onInstallNew(mod)}
                  >
                    Install
                  </Button>
                </Card>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
