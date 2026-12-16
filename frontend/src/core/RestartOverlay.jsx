import { AlertCircle, Loader2, RotateCw } from 'lucide-react'
import { Button } from '../components/ui'

export default function RestartOverlay({ state, onDismiss }) {
  if (!state) return null
  const isTimeout = state.phase === 'timeout'

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--bg-backdrop)', backdropFilter: 'blur(6px)' }}
    >
      <div className="w-full max-w-xs rounded-[var(--radius-md)] border border-line bg-surface p-5 text-center space-y-3 shadow-lg">
        <div className="flex justify-center">
          {isTimeout ? (
            <AlertCircle className="w-7 h-7 text-warning" />
          ) : (
            <Loader2 className="w-7 h-7 text-accent animate-spin" />
          )}
        </div>
        <div className="space-y-1">
          <p className="text-sm font-semibold text-ink">
            {isTimeout ? 'Still Restarting' : 'Restarting Fstudio'}
          </p>
          <p className="text-xs text-ink-muted leading-relaxed">{state.message}</p>
        </div>
        {isTimeout && (
          <div className="flex justify-center gap-2 pt-1">
            <Button size="sm" variant="ghost" onClick={onDismiss}>
              Dismiss
            </Button>
            <Button size="sm" variant="primary" icon={RotateCw} onClick={() => window.location.reload()}>
              Reload Page
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
