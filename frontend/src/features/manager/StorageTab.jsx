import { FolderOpen, HardDrive, Trash2 } from 'lucide-react'
import { formatBytes } from '../../api/client.js'
import { Alert, Badge, Button, Card, ProgressBar } from '../../components/ui'

export default function StorageTab({
  storageData,
  busyAction,
  onClearCaches,
  onOpenFolder,
}) {
  if (!storageData) {
    return <div className="py-8 text-center text-xs text-ink-muted">Calculating disk usage...</div>
  }

  const sections = storageData.sections || []
  const totalBytes = Math.max(1, Number(storageData.total_studio_bytes || 0))
  const safeClearable = sections.filter(
    (s) => s.clearable && s.cache_key !== 'hf_legacy' && s.bytes > 0
  )
  const safeClearableBytes = safeClearable.reduce((sum, s) => sum + s.bytes, 0)

  return (
    <div className="space-y-3.5">
      {/* Top Drive Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <Card className="p-3 space-y-0.5">
          <p className="text-[10px] uppercase tracking-wider text-ink-muted">StudioOS Footprint</p>
          <p className="text-base font-semibold font-mono text-ink">
            {formatBytes(storageData.total_studio_bytes)}
          </p>
          <p className="text-[10px] text-ink-muted">Excludes user projects</p>
        </Card>
        <Card className="p-3 space-y-0.5">
          <p className="text-[10px] uppercase tracking-wider text-ink-muted">Drive Free Space</p>
          <p className="text-base font-semibold font-mono text-accent">
            {formatBytes(storageData.root_disk_free_bytes)}
          </p>
          <p className="text-[10px] text-ink-muted">
            of {formatBytes(storageData.root_disk_total_bytes)}
          </p>
        </Card>
        <Card className="p-3 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-wider text-ink-muted">Safe Caches</span>
            <span className="text-xs font-mono text-ink-2">{formatBytes(safeClearableBytes)}</span>
          </div>
          <Button
            size="xs"
            variant="secondary"
            icon={Trash2}
            disabled={safeClearable.length === 0 || busyAction === 'clear_cache'}
            loading={busyAction === 'clear_cache'}
            onClick={() => onClearCaches(safeClearable.map((s) => s.cache_key))}
          >
            Clear All Safe Caches
          </Button>
        </Card>
      </div>

      {storageData.legacy_unmigrated_count > 0 && (
        <Alert tone="warning" compact>
          {storageData.legacy_unmigrated_count} unmigrated model(s) remain in{' '}
          <span className="font-mono">cache/hf</span>. Move them in the Model Manager tab before clearing Legacy Cache.
        </Alert>
      )}

      {/* Breakdown Rows */}
      <div className="space-y-1.5">
        {sections.map((s) => {
          const pct = Math.min(100, (s.bytes / totalBytes) * 100)
          const isLegacyHf = s.cache_key === 'hf_legacy'
          return (
            <Card key={s.id} className="px-3 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <HardDrive className="w-3 h-3 text-ink-muted shrink-0" />
                    <span className="text-xs font-medium text-ink truncate">{s.label}</span>
                    {s.clearable && (
                      <Badge tone={isLegacyHf ? 'warning' : 'neutral'}>
                        {isLegacyHf ? 'Migrate First' : 'Cache'}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[10px] font-mono text-ink-muted truncate" title={s.path}>
                    {s.path}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-mono text-ink">{formatBytes(s.bytes)}</span>
                  {s.clearable && s.bytes > 0 && (
                    <Button
                      size="xs"
                      variant={isLegacyHf ? 'danger' : 'ghost'}
                      icon={Trash2}
                      disabled={busyAction === 'clear_cache'}
                      onClick={() => {
                        if (
                          !isLegacyHf ||
                          window.confirm('Clear cache/hf? Any unmigrated legacy models will be deleted.')
                        ) {
                          onClearCaches([s.cache_key])
                        }
                      }}
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </div>
              <ProgressBar value={pct} tone={s.clearable ? 'warning' : 'accent'} height="h-1" />
            </Card>
          )
        })}
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button size="xs" variant="ghost" icon={FolderOpen} onClick={() => onOpenFolder('root')}>
          Open StudioOS Root Folder
        </Button>
      </div>
    </div>
  )
}
