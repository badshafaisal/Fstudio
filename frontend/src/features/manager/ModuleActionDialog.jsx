import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Cpu, Download, HardDrive, Trash2 } from 'lucide-react'
import { formatBytes } from '../../api/client.js'
import { getModuleIcon } from '../../core/iconMap.js'
import { Alert, Badge, Button, Checkbox, Modal } from '../../components/ui'

export default function ModuleActionDialog({
  action, // null | { mode: 'install' | 'uninstall', module }
  diskFreeBytes = 0,
  devGitMode = false,
  installedModelIds,
  busy = false,
  onClose,
  onConfirmInstall,
  onConfirmUninstall,
}) {
  const mod = action?.module || null
  const mode = action?.mode || 'install'
  const isUpdate = mode === 'install' && Boolean(mod?.installed)

  const [selectedModels, setSelectedModels] = useState([])
  const [forceDev, setForceDev] = useState(false)
  const [removeDeps, setRemoveDeps] = useState(true)
  const [removeModels, setRemoveModels] = useState(false)
  const [removeData, setRemoveData] = useState(false)

  useEffect(() => {
    if (!mod) return
    setForceDev(false)
    if (mode === 'install') {
      const defaults = (mod.models || [])
        .filter((m) => m.default_selected && !installedModelIds?.has(m.id))
        .map((m) => m.id)
      setSelectedModels(defaults)
    } else {
      setRemoveDeps(true)
      setRemoveModels(false)
      setRemoveData(false)
    }
  }, [mod, mode, installedModelIds])

  const est = mod?.size_estimates_mb || {}
  const codeMb = Number(est.code || 0)
  const depsMb = Number(est.python_deps || 0)
  const selectedModelsMb = useMemo(() => {
    if (!mod) return 0
    return (mod.models || [])
      .filter((m) => selectedModels.includes(m.id))
      .reduce((sum, m) => sum + Number(m.size_mb || 0), 0)
  }, [mod, selectedModels])

  const totalNeedMb =
    codeMb + (isUpdate || mod?.dependencies?.managed_by_module ? 0 : depsMb) + selectedModelsMb
  const freeMb = diskFreeBytes / (1024 * 1024)
  const notEnoughDisk = mode === 'install' && diskFreeBytes > 0 && freeMb < totalNeedMb + 100

  if (!mod) return null
  const Icon = getModuleIcon(mod.icon)
  const pyPkgs = mod.dependencies?.python_packages || []
  const pyEnv = mod.dependencies?.python_env || 'core'

  const toggleModel = (id) => {
    setSelectedModels((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  return (
    <Modal
      open={Boolean(action)}
      onClose={onClose}
      title={isUpdate ? `Update ${mod.name}` : mode === 'install' ? `Install ${mod.name}` : `Uninstall ${mod.name}`}
      subtitle={`v${mod.catalog_version || mod.version || '1.0.0'}`}
      icon={Icon}
      iconClassName={mod.accent || 'text-accent'}
      maxWidth="max-w-md"
    >
      <div className="p-4 space-y-3.5 overflow-y-auto">
        {mode === 'install' ? (
          <>
            <p className="text-xs text-ink-2 leading-relaxed">{mod.description || mod.tagline}</p>

            {mod.requires_gpu && (
              <Alert tone={mod.gpu_blocked ? 'error' : 'info'} compact>
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 shrink-0" />
                  {mod.gpu_blocked
                    ? mod.gpu_block_reason || 'Requires an NVIDIA CUDA GPU — install Voice Studio Lite (CPU) instead.'
                    : 'NVIDIA CUDA GPU detected — eligible for installation.'}
                </span>
              </Alert>
            )}

            <div className="rounded-[var(--radius-sm)] border border-line-subtle bg-input p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between text-ink-2">
                <span>Module code (Python + React)</span>
                <span className="font-mono text-ink">{codeMb.toFixed(1)} MB</span>
              </div>
              <div className="flex items-start justify-between gap-3 text-ink-2">
                <div className="min-w-0">
                  <span>Python dependencies</span>
                  {pyEnv !== 'core' ? (
                    <p className="text-[10px] text-ink-muted">
                      Isolated <span className="font-mono">runtime/{pyEnv}/</span>
                      {mod.dependencies?.managed_by_module ? ' (downloaded on first tool setup)' : ''}
                    </p>
                  ) : pyPkgs.length > 0 ? (
                    <p className="text-[10px] font-mono text-ink-muted truncate" title={pyPkgs.join(', ')}>
                      {pyPkgs.join(', ')}
                    </p>
                  ) : (
                    <p className="text-[10px] text-ink-muted">None — uses Fstudio Core only</p>
                  )}
                </div>
                <span className="font-mono text-ink shrink-0">
                  {depsMb > 0 ? `~${depsMb} MB` : '0 MB'}
                </span>
              </div>
            </div>

            {(mod.models || []).length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-ink">Optional AI Models</p>
                <div className="rounded-[var(--radius-sm)] border border-line-subtle bg-panel p-2.5 space-y-2">
                  {mod.models.map((m) => {
                    const already = installedModelIds?.has(m.id)
                    return (
                      <div key={m.id} className="flex items-center justify-between gap-2">
                        <Checkbox
                          checked={already || selectedModels.includes(m.id)}
                          onChange={() => !already && toggleModel(m.id)}
                          label={m.label || m.id}
                          className={already ? 'opacity-60' : ''}
                        />
                        {already ? (
                          <Badge tone="accent">Installed</Badge>
                        ) : (
                          <span className="text-[10px] font-mono text-ink-muted">~{m.size_mb} MB</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-xs pt-1 border-t border-line-subtle">
              <span className="text-ink-2">
                Download now: <strong className="font-mono text-ink">~{totalNeedMb.toFixed(0)} MB</strong>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
                <HardDrive className="w-3 h-3" />
                Free: <span className="font-mono text-ink-2">{formatBytes(diskFreeBytes)}</span>
              </span>
            </div>

            {mod.core_incompatible && (
              <Alert tone="warning" compact>
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {mod.incompatible_reason}
                </span>
              </Alert>
            )}

            {isUpdate && mod.update_changelog && (
              <Alert tone="info" compact>
                What&rsquo;s new: {mod.update_changelog}
              </Alert>
            )}

            {isUpdate && devGitMode && (
              <Alert tone="warning" compact>
                <Checkbox
                  checked={forceDev}
                  onChange={(e) => setForceDev(e.target.checked)}
                  label="modules/ is a Git dev repo — overwrite local folder anyway"
                />
              </Alert>
            )}

            {notEnoughDisk && (
              <Alert tone="error" compact>
                Not enough free disk space on the Fstudio drive.
              </Alert>
            )}
          </>
        ) : (
          <>
            <p className="text-xs text-ink-2 leading-relaxed">
              This removes <strong className="text-ink">{mod.name}</strong> from your Sidebar, Header,
              Preview actions, and backend API. Core and all other installed tools stay untouched.
            </p>

            <div className="rounded-[var(--radius-sm)] border border-line-subtle bg-panel p-3 space-y-2.5">
              <div className="flex items-center gap-2 text-xs text-ink">
                <Trash2 className="w-3.5 h-3.5 text-danger shrink-0" />
                <span>
                  Delete module code <span className="font-mono text-[11px] text-ink-muted">modules/{mod.id}/</span>
                </span>
              </div>

              {(pyPkgs.length > 0 || pyEnv.startsWith('venv-')) && (
                <Checkbox
                  checked={removeDeps}
                  onChange={(e) => setRemoveDeps(e.target.checked)}
                  label={
                    pyEnv.startsWith('venv-')
                      ? `Delete isolated runtime/${pyEnv}/ folder`
                      : `Remove unused Python packages (${pyPkgs.join(', ')})`
                  }
                />
              )}

              {(mod.models || []).length > 0 && (
                <Checkbox
                  checked={removeModels}
                  onChange={(e) => setRemoveModels(e.target.checked)}
                  label="Also delete downloaded AI models for this tool"
                />
              )}

              {(mod.db_tables || []).length > 0 && (
                <Checkbox
                  checked={removeData}
                  onChange={(e) => setRemoveData(e.target.checked)}
                  label="Also delete saved presets / chat history (irreversible)"
                />
              )}
            </div>

            {removeData && (
              <Alert tone="warning" compact>
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Saved database records for this tool will be permanently removed.
                </span>
              </Alert>
            )}
          </>
        )}
      </div>

      <div className="px-4 py-3 border-t border-line-subtle bg-panel flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        {mode === 'install' ? (
          <Button
            variant="primary"
            size="sm"
            icon={Download}
            loading={busy}
            disabled={
              busy ||
              mod.gpu_blocked ||
              mod.core_incompatible ||
              notEnoughDisk ||
              (isUpdate && devGitMode && !forceDev)
            }
            onClick={() =>
              onConfirmInstall({ module_id: mod.id, install_models: selectedModels, force: forceDev })
            }
          >
            {isUpdate ? 'Update Now' : 'Install Now'}
          </Button>
        ) : (
          <Button
            variant="danger"
            size="sm"
            icon={Trash2}
            loading={busy}
            disabled={busy}
            onClick={() =>
              onConfirmUninstall({
                module_id: mod.id,
                remove_python_deps: removeDeps,
                remove_models: removeModels,
                remove_data: removeData,
              })
            }
          >
            Uninstall
          </Button>
        )}
      </div>
    </Modal>
  )
}
