import { Loader2, RefreshCw } from 'lucide-react'
import { Button, Panel } from '../components/ui'
import ModuleErrorBoundary from './ModuleErrorBoundary.jsx'
import { clearModuleBundleCache, useModuleComponent } from './moduleRuntime.jsx'

export default function ModuleSlot({
  module,
  exportName,
  props = {},
  compact = false,
  fallback = null,
  onOpenManager,
}) {
  const { status, Component, error, needsReload } = useModuleComponent(module, exportName)

  if (!module || !exportName) return fallback

  if (status === 'loading' || status === 'idle') {
    if (compact) return null
    return (
      <Panel className="p-4 flex items-center justify-center gap-2 text-xs text-ink-muted">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
        <span>Loading {module.name || module.id}...</span>
      </Panel>
    )
  }

  if (status === 'error' || !Component) {
    if (compact) return null
    return (
      <Panel className="p-4 flex flex-col gap-2">
        <div className="text-xs font-medium text-ink">
          {needsReload ? `${module.name || module.id} is ready` : `Could not load ${module.name || module.id}`}
        </div>
        <p className="text-[11px] text-ink-muted">{error?.message || 'Module UI bundle unavailable.'}</p>
        <div className="flex items-center gap-2">
          <Button
            size="xs"
            variant="primary"
            icon={RefreshCw}
            onClick={() => {
              clearModuleBundleCache(module.id)
              window.location.reload()
            }}
          >
            Reload App
          </Button>
        </div>
      </Panel>
    )
  }

  return (
    <ModuleErrorBoundary
      moduleId={module.id}
      moduleName={module.name || module.id}
      compact={compact}
      onOpenManager={onOpenManager}
      onReload={() => clearModuleBundleCache(module.id)}
    >
      <Component {...props} />
    </ModuleErrorBoundary>
  )
}
