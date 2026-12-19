const SIZE_MAP = {
  xs: 'h-7 w-7 p-0',
  sm: 'h-8 w-8 p-0',
  md: 'h-9 w-9 p-0',
}

const ICON_SIZE_MAP = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-3.5 h-3.5',
  md: 'w-4 h-4',
}

export default function IconButton({
  variant = 'subtle',
  size = 'sm',
  active = false,
  icon: Icon = null,
  label = '',
  href = '',
  className = '',
  type = 'button',
  title,
  'aria-label': ariaLabel,
  children,
  ...props
}) {
  const effectiveVariant = active ? 'primary' : variant
  const cls = `studio-btn studio-btn-${effectiveVariant} shrink-0 ${SIZE_MAP[size] || SIZE_MAP.sm} ${className}`
  const content = children ?? (Icon ? <Icon className={ICON_SIZE_MAP[size] || ICON_SIZE_MAP.sm} /> : null)
  const resolvedTitle = title || label || undefined
  const resolvedAria = ariaLabel || label || title || undefined

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        title={resolvedTitle}
        aria-label={resolvedAria}
        className={cls}
        {...props}
      >
        {content}
      </a>
    )
  }

  return (
    <button
      type={type}
      title={resolvedTitle}
      aria-label={resolvedAria}
      className={cls}
      {...props}
    >
      {content}
    </button>
  )
}
