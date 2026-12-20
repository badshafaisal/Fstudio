import { useState } from 'react'
import { HardDrive, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { formatBytes } from '../../api/client.js'
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  Panel,
  ProgressBar,
  Select,
} from '../../components/ui'

const CAP_OPTIONS = [
  { value: 0, label: 'Unlimited' },
  { value: 250, label: '250 MB' },
  { value: 500, label: '500 MB' },
  { value: 1024, label: '1 GB' },
  { value: 2048, label: '2 GB' },
]

export default function CacheCleanupPanel({
  caches,
  prefs,
  busyAction = '',
  onClearCaches,
  onUpdatePrefs,
}) {
  const [confirmLegacy, setConfirmLegacy] = useState(false)
  const items = caches?.items || []
  const safeTargets = items.filter((c) => c.safe_auto && c.bytes > 0).map((c) => c.key)
  const totalBytes = Math.max(1, items.reduce((sum, c) => sum + Number(c.bytes || 0), 0))
  const safeBytes = Number(caches?.safe_reclaimable_bytes || 0)
  const busy = busyAction === 'clear_cache'

  return (
    <Panel className="p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-accent shrink-0" />
            <h3 className="text-xs font-semibold text-ink">Cache Manager &amp; Startup Hygiene</h3>
          </div>
          <p className="text-[11px] text-ink-muted mt-0.5">
            Active download/encode temp files are automatically skipped while jobs are running.
          </p>
        </div>

        <Button
          size="sm"
          variant={safeBytes > 0 ? 'primary' : 'secondary'}
          icon={Trash2}
          disabled={safeTargets.length === 0 || busy}
          loading={busy}
          onClick={() => onClearCaches(safeTargets, 'Safe caches')}
        >
          Clean Safe Caches ({formatBytes(safeBytes)})
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {items.map((item) => {
          const isLegacy = item.key === 'hf_legacy'
          const pct = Math.min(100, (Number(item.bytes || 0) / totalBytes) * 100)
          return (
            <Card key={item.key} className="p-3 flex flex-col justify-between gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <HardDrive className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                    <span className="text-xs font-medium text-ink truncate">{item.label}</span>
                    <Badge tone={isLegacy ? 'warning' : 'accent'} size="xxs">
                      {isLegacy ? 'Manual' : 'Safe'}
                    </Badge>
                  </div>
                  <p className="text-[10px] font-mono text-ink-muted truncate mt-0.5" title={item.path}>
                    {item.path}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs font-semibold font-mono text-ink">
                    {formatBytes(item.bytes)}
                  </span>
                  <Button
                    size="xs"
                    variant={isLegacy ? 'danger' : 'ghost'}
                    icon={Trash2}
                    disabled={item.bytes <= 0 || busy}
                    onClick={() => {
                      if (isLegacy) setConfirmLegacy(true)
                      else onClearCaches([item.key], item.label)
                    }}
                  >
                    Clear
                  </Button>
                </div>
              </div>

              {item.warning && (
                <Alert tone="warning" compact>
                  {item.warning}
                </Alert>
              )}

              <ProgressBar value={pct} tone={isLegacy ? 'warning' : 'info'} height="h-1" />
            </Card>
          )
        })}
      </div>

      {prefs && onUpdatePrefs && (
        <div className="pt-2.5 border-t border-line-subtle flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-accent shrink-0" />
            <Checkbox
              label="Auto-clean orphaned temp files on Fstudio startup"
              checked={Boolean(prefs.auto_clean_tmp_on_boot)}
              onChange={(e) => onUpdatePrefs({ auto_clean_tmp_on_boot: e.target.checked })}
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-ink-muted">Preview proxy cap:</span>
            <Select
              size="xs"
              value={String(prefs.preview_cache_cap_mb ?? 0)}
              disabled={busyAction === 'prefs'}
              onChange={(e) => onUpdatePrefs({ preview_cache_cap_mb: Number(e.target.value) })}
            >
              {CAP_OPTIONS.map((opt) => (
                <option key={opt.value} value={String(opt.value)}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmLegacy}
        onClose={() => setConfirmLegacy(false)}
        onConfirm={() => {
          setConfirmLegacy(false)
          onClearCaches(['hf_legacy'], 'Legacy HuggingFace Cache')
        }}
        tone="danger"
        title="Clear Legacy HuggingFace Cache?"
        message="This permanently removes cache/hf. Any unmigrated AI models still inside cache/hf will have to be downloaded again unless moved first in Studio Manager."
        confirmLabel="Clear cache/hf"
        confirmIcon={Trash2}
      />
    </Panel>
  )
}
