import { AlertCircle, CheckCircle2, Info } from 'lucide-react'

const TONE_MAP = {
  error: { cls: 'studio-badge-danger', icon: AlertCircle },
  success: { cls: 'studio-badge-accent', icon: CheckCircle2 },
  info: { cls: 'studio-badge-info', icon: Info },
  warning: { cls: 'studio-badge-warning', icon: AlertCircle },
}

export default function Alert({ tone = 'error', compact = false, className = '', children }) {
  const { cls, icon: Icon } = TONE_MAP[tone] || TONE_MAP.error
  return (
    <div
      className={`rounded-[var(--radius-xs)] border flex items-start gap-1.5 ${cls} ${
        compact ? 'px-2 py-1 text-[11px]' : 'px-3 py-2 text-xs'
      } ${className}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0 mt-0.5" />
      <span className="min-w-0 break-words">{children}</span>
    </div>
  )
}
