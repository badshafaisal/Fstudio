import { X } from 'lucide-react'
import { IconButton, Panel } from '../ui'

export default function ToolDeckShell({
  title,
  subtitle = '',
  subtitleTitle = '',
  icon: Icon = null,
  iconClassName = 'text-accent',
  headerLeading = null,
  headerExtra = null,
  onClose = null,
  dropActive = false,
  scrollBody = true,
  bodyClassName = '',
  className = '',
  children,
  ...props
}) {
  const hasChildren = children !== null && children !== undefined && children !== false

  return (
    <Panel
      animate
      dropActive={dropActive}
      className={`flex flex-col flex-1 min-w-0 w-full min-h-0 max-h-full overflow-hidden ${className}`}
      {...props}
    >
      <div
        className={`shrink-0 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 ${
          hasChildren ? 'border-b border-line-subtle' : ''
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {headerLeading}
          {Icon && <Icon className={`w-3.5 h-3.5 shrink-0 ${iconClassName}`} />}
          <span className="text-xs font-semibold text-ink shrink-0">{title}</span>
          {subtitle && (
            <span
              className="text-[11px] font-normal text-ink-muted truncate"
              title={subtitleTitle || (typeof subtitle === 'string' ? subtitle : undefined)}
            >
              {subtitle}
            </span>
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

      {hasChildren && (
        <div
          className={`flex-1 min-w-0 w-full min-h-0 overflow-x-hidden px-3.5 py-2.5 flex flex-col ${
            scrollBody ? 'studio-scroll gap-2.5' : 'overflow-hidden'
          } ${bodyClassName}`}
        >
          {children}
        </div>
      )}
    </Panel>
  )
}
