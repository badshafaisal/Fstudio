import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'

export default function Toast({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) return null

  return (
    <div className="fixed bottom-9 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
      {toasts.map((toast) => {
        const borderStyle =
          toast.kind === 'error'
            ? { borderColor: 'var(--danger-border)' }
            : toast.kind === 'success'
            ? { borderColor: 'var(--accent-border)' }
            : { borderColor: 'var(--border-strong)' }
        return (
          <div
            key={toast.id}
            className="pointer-events-auto studio-animate-toast flex items-start gap-2 px-3 py-2 rounded-[var(--radius-sm)] border bg-surface text-xs text-ink"
            style={{ ...borderStyle, boxShadow: 'var(--shadow-md)' }}
          >
            {toast.kind === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 text-danger shrink-0 mt-0.5" />
            ) : toast.kind === 'success' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
            ) : (
              <Info className="w-3.5 h-3.5 text-info shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-relaxed text-ink">{toast.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss"
              className="text-ink-muted hover:text-ink cursor-pointer transition-colors"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
