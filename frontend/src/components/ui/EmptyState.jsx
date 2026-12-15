export default function EmptyState({
  title,
  description = '',
  compact = false,
  dashed = true,
  action = null,
  className = '',
}) {
  return (
    <div
      className={`rounded-[var(--radius-md)] border ${
        dashed ? 'border-dashed border-line' : 'border-line-subtle'
      } bg-panel text-center ${
        compact ? 'py-4 px-3 space-y-1' : 'py-10 px-4 space-y-1.5'
      } ${className}`}
    >
      <p className="text-xs font-medium text-ink-2">{title}</p>
      {description && <p className="text-[11px] text-ink-muted">{description}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  )
}
