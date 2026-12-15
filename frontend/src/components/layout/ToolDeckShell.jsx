import { X } from 'lucide-react'
import { IconButton, Panel } from '../ui'

export default function ToolDeckShell({
  title,
  subtitle = '',
  icon: Icon = null,
  iconClassName = 'text-accent',
  headerExtra = null,
  onClose = null,
  dropActive = false,
  className = '',
  children,
  ...props
}) {
  return (
    <Panel
      animate
      dropActive={dropActive}
      className={`px-3.5 py-2.5 space-y-2.5 ${className}`}
      {...props}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {Icon && <Icon className={`w-3.5 h-3.5 shrink-0 ${iconClassName}`} />}
          <span className="text-xs font-semibold text-ink shrink-0">{title}</span>
          {subtitle && (
            <span className="text-[11px] font-normal text-ink-muted truncate">{subtitle}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {headerExtra}
          {onClose && (
            <IconButton variant="ghost" size="xs" onClick={onClose} title="Close deck">
              <X className="w-3.5 h-3.5" />
            </IconButton>
          )}
        </div>
      </div>

      {children}
    </Panel>
  )
}
