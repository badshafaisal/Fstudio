import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  FolderCog,
  FolderOpen,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { formatBytes } from '../../api/client.js'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  ProgressBar,
  Select,
} from '../../components/ui'

export default function ModelsTab({
  modelsData,
  jobs = [],
  busyAction,
  onRescan,
  onInstallModel,
  onImportModel,
  onDeleteModel,
  onMigrateLegacy,
  onSetModelsDir,
  onOpenFolder,
  onCancelJob,
}) {
  const [category, setCategory] = useState('all')
  const [showImport, setShowImport] = useState(false)
  const [editingDir, setEditingDir] = useState(false)
  const [dirInput, setDirInput] = useState('')

  const [impType, setImpType] = useState('huggingface')
  const [impSource, setImpSource] = useState('')
  const [impCat, setImpCat] = useState('custom')
  const [impName, setImpName] = useState('')
  const [impToken, setImpToken] = useState('')

  const categories = modelsData?.categories || []
  const items = modelsData?.items || []
  const legacyItems = modelsData?.legacy_items || []
  const legacyBytes = Number(modelsData?.legacy_total_bytes || 0)

  const activeJobByModel = useMemo(() => {
    const map = new Map()
    for (const j of jobs) {
      if (['model_install', 'model_import'].includes(j.kind) && j.target_id) {
        if (!['completed', 'error', 'cancelled'].includes(j.status)) map.set(j.target_id, j)
      }
    }
    return map
  }, [jobs])

  const migrateJob = useMemo(
    () => jobs.find((j) => j.kind === 'model_migrate' && !['completed', 'error', 'cancelled'].includes(j.status)),
    [jobs]
  )

  const filtered = useMemo(
    () => (category === 'all' ? items : items.filter((m) => m.category === category)),
    [items, category]
  )

  const handleImportSubmit = async (e) => {
    e.preventDefault()
    if (!impSource.trim() || !impName.trim()) return
    await onImportModel({
      source_type: impType,
      source: impSource.trim(),
      category: impCat,
      folder_name: impName.trim(),
      hf_token: impToken.trim(),
    })
    setImpSource('')
    setImpName('')
    setImpToken('')
    setShowImport(false)
  }

  return (
    <div className="space-y-3">
      {/* Models Root Bar */}
      <div className="rounded-[var(--radius-sm)] border border-line-subtle bg-input px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        {editingDir ? (
          <div className="flex flex-1 min-w-[220px] items-center gap-1.5">
            <Input
              mono
              value={dirInput}
              onChange={(e) => setDirInput(e.target.value)}
              placeholder="./models or D:/AI_Models"
              className="flex-1 min-w-0"
            />
            <Button
              size="xs"
              variant="primary"
              loading={busyAction === 'set_models_dir'}
              onClick={async () => {
                if (!dirInput.trim()) return
                await onSetModelsDir(dirInput.trim())
                setEditingDir(false)
              }}
            >
              Save
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setEditingDir(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <div className="min-w-0 flex-1 text-[11px] flex items-center gap-2">
            <span className="text-ink-muted shrink-0">Models folder:</span>
            <span className="font-mono text-accent truncate" title={modelsData?.models_root || ''}>
              {modelsData?.models_root || './models'}
            </span>
          </div>
        )}

        <div className="flex items-center gap-1 shrink-0">
          <Button
            size="xs"
            variant="ghost"
            icon={FolderCog}
            onClick={() => {
              setDirInput(modelsData?.models_root || './models')
              setEditingDir((v) => !v)
            }}
            title="Move models root to another drive or partition"
          >
            Change
          </Button>
          <Button
            size="xs"
            variant="ghost"
            icon={FolderOpen}
            onClick={() => onOpenFolder('models', category === 'all' ? '' : category)}
            title="Open models folder in OS file manager"
          >
            Open
          </Button>
          <Button size="xs" variant="ghost" icon={RefreshCw} onClick={onRescan}>
            Rescan
          </Button>
          <Button
            size="xs"
            variant={showImport ? 'primary' : 'secondary'}
            icon={Plus}
            onClick={() => setShowImport((v) => !v)}
          >
            Import
          </Button>
        </div>
      </div>

      {/* 1-Click Legacy Cache Migration Banner */}
      {legacyItems.length > 0 && (
        <Alert tone="info">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs space-y-0.5 min-w-0">
              <p className="font-medium text-ink">
                Found {legacyItems.length} legacy model(s) in cache/hf ({formatBytes(legacyBytes)})
              </p>
              <p className="text-[11px] text-ink-2">
                Move them into portable real files inside <span className="font-mono">models/</span> (0 MB download, USB/Windows copy-safe).
              </p>
            </div>
            <Button
              size="xs"
              variant="primary"
              icon={ArrowRightLeft}
              loading={Boolean(migrateJob) || busyAction === 'migrate_legacy'}
              onClick={onMigrateLegacy}
            >
              Move to models/
            </Button>
          </div>
          {migrateJob && (
            <div className="mt-2 space-y-1">
              <ProgressBar value={migrateJob.percent || 10} tone="info" />
              <p className="text-[10px] text-ink-muted">{migrateJob.detail}</p>
            </div>
          )}
        </Alert>
      )}

      {/* External HuggingFace / Direct URL Import Drawer */}
      {showImport && (
        <form
          onSubmit={handleImportSubmit}
          className="rounded-[var(--radius-sm)] border border-line-subtle bg-panel p-3 space-y-2.5 studio-animate-deck"
        >
          <p className="text-xs font-semibold text-ink">Import External Model (Real Portable Files)</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Select size="xs" value={impType} onChange={(e) => setImpType(e.target.value)}>
              <option value="huggingface">Hugging Face Repo ID</option>
              <option value="url">Direct URL (.safetensors / .gguf / .zip)</option>
            </Select>
            <Select size="xs" value={impCat} onChange={(e) => setImpCat(e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  models/{c.id}/
                </option>
              ))}
            </Select>
            <Input
              value={impName}
              onChange={(e) => setImpName(e.target.value)}
              placeholder="Folder name (e.g. my-lora)"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Input
              mono
              value={impSource}
              onChange={(e) => setImpSource(e.target.value)}
              placeholder={impType === 'huggingface' ? 'org/repo-name' : 'https://.../model.safetensors'}
              className="sm:col-span-2"
              required
            />
            {impType === 'huggingface' && (
              <Input
                mono
                type="password"
                value={impToken}
                onChange={(e) => setImpToken(e.target.value)}
                placeholder="HF token (optional)"
              />
            )}
          </div>
          <div className="flex justify-end gap-1.5">
            <Button size="xs" variant="ghost" onClick={() => setShowImport(false)}>
              Cancel
            </Button>
            <Button
              size="xs"
              variant="primary"
              type="submit"
              icon={Download}
              loading={busyAction === 'model_import'}
            >
              Download Model
            </Button>
          </div>
        </form>
      )}

      {/* ComfyUI-Style Category Strip */}
      <div className="studio-tab-bar" role="tablist" aria-label="Model categories">
        <button
          type="button"
          role="tab"
          aria-selected={category === 'all'}
          onClick={() => setCategory('all')}
          className="studio-tab"
        >
          All ({items.length})
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={category === c.id}
            onClick={() => setCategory(c.id)}
            className="studio-tab"
            title={c.description}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Model List */}
      {filtered.length === 0 ? (
        <EmptyState
          title={`No models in models/${category === 'all' ? '' : `${category}/`} yet`}
          description="Drop downloaded model files/folders into this folder and click Rescan, or use Import above."
        />
      ) : (
        <div className="space-y-1.5">
          {filtered.map((m) => {
            const activeJob = activeJobByModel.get(m.id)
            const statusTone =
              m.status === 'installed'
                ? 'accent'
                : m.status === 'legacy_cache'
                ? 'info'
                : m.status === 'incomplete'
                ? 'warning'
                : 'neutral'
            const statusLabel =
              m.status === 'installed'
                ? 'Ready'
                : m.status === 'legacy_cache'
                ? 'Legacy Cache'
                : m.status === 'incomplete'
                ? 'Incomplete'
                : 'Not Installed'

            return (
              <Card key={m.id} className="px-3 py-2.5 flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-ink truncate">{m.name}</span>
                      <Badge tone="neutral" mono>
                        {m.category}
                      </Badge>
                      <Badge tone={statusTone}>
                        {m.status === 'installed' && <CheckCircle2 className="w-2.5 h-2.5" />}
                        {m.status === 'incomplete' && <AlertTriangle className="w-2.5 h-2.5" />}
                        {statusLabel}
                      </Badge>
                      {!m.in_catalog && <Badge tone="purple">Manual</Badge>}
                    </div>
                    <p className="text-[11px] text-ink-muted truncate mt-0.5">
                      {m.description || m.id}
                      {m.vram_hint
                        ? /ram|cpu/i.test(m.vram_hint)
                          ? ` · ${m.vram_hint}`
                          : ` · VRAM ${m.vram_hint}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono text-ink-2">
                      {m.size_bytes > 0
                        ? formatBytes(m.size_bytes)
                        : m.estimated_mb
                        ? `~${m.estimated_mb} MB`
                        : '—'}
                    </span>

                    {m.in_catalog && (m.status === 'not_installed' || m.status === 'incomplete') && (
                      <Button
                        size="xs"
                        variant="primary"
                        icon={Download}
                        disabled={Boolean(activeJob)}
                        onClick={() => onInstallModel(m.id)}
                      >
                        {m.status === 'incomplete' ? 'Repair' : 'Download'}
                      </Button>
                    )}

                    {m.status === 'installed' && (
                      <Button
                        size="xs"
                        variant="ghost"
                        icon={FolderOpen}
                        onClick={() => onOpenFolder('models', m.category, m.folder_name)}
                        title="Open model folder"
                      />
                    )}

                    {['installed', 'legacy_cache', 'incomplete'].includes(m.status) && (
                      <Button
                        size="xs"
                        variant="danger"
                        icon={Trash2}
                        disabled={Boolean(activeJob) || busyAction === `model_del:${m.category}/${m.folder_name}`}
                        onClick={() => {
                          if (window.confirm(`Delete "${m.name}" from disk?`)) {
                            onDeleteModel(m.category, m.folder_name)
                          }
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </div>

                {activeJob && (
                  <div className="space-y-1 pt-0.5">
                    <ProgressBar value={activeJob.percent || 8} tone="info" />
                    <div className="flex items-center justify-between text-[10px] text-ink-muted">
                      <span className="truncate">{activeJob.detail || activeJob.status}</span>
                      <button
                        type="button"
                        onClick={() => onCancelJob(activeJob.job_id)}
                        className="text-danger hover:underline cursor-pointer"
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
    </div>
  )
}
