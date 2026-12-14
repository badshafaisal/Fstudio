import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'

export default function Toast({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) return null

  return (
    <div className="fixed bottom-9 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
      {toasts.map((toast) => {
        const isError = toast.kind === 'error'
        const isSuccess = toast.kind === 'success'
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-2 px-3 py-2 rounded-[3px] border shadow-xl text-xs ${
              isError
                ? 'border-red-800/80 bg-zinc-950 text-red-200'
                : isSuccess
                ? 'border-emerald-800/80 bg-zinc-950 text-emerald-200'
                : 'border-zinc-700 bg-zinc-950 text-zinc-200'
            }`}
          >
            {isError ? (
              <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
            ) : isSuccess ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-relaxed">{toast.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss"
              className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
