/**
 * Standardized grid-safe form field wrapper.
 * Guarantees a fixed single-line label row (h-4) across every column in a CSS Grid
 * so adjacent inputs always align on the exact same horizontal baseline.
 * Quick-pick chips, hints, or validation notes belong in `footer` (below the input).
 */
export default function FormField({
  label,
  icon: Icon = null,
  hint = null,
  tone = 'default',
  footer = null,
  htmlFor,
  className = '',
  children,
}) {
  const labelTone =
    tone === 'accent'
      ? 'text-accent font-semibold'
      : tone === 'warning'
      ? 'text-warning font-semibold'
      : 'text-ink-2 font-medium'

  return (
    <div className={`flex flex-col gap-1 min-w-0 ${className}`}>
      {(label || hint) && (
        <div className="h-4 flex items-center justify-between gap-1.5 min-w-0">
          {label ? (
            <label
              htmlFor={htmlFor}
              className={`inline-flex items-center gap-1 text-[10.5px] leading-none truncate ${labelTone}`}
            >
              {Icon && <Icon className="w-3 h-3 shrink-0" />}
              <span className="truncate">{label}</span>
            </label>
          ) : (
            <span />
          )}
          {hint && <span className="text-[10px] leading-none text-ink-muted shrink-0">{hint}</span>}
        </div>
      )}
      <div className="studio-field-slot flex items-center gap-1 min-w-0">{children}</div>
      {footer && <div className="min-w-0">{footer}</div>}
    </div>
  )
}
