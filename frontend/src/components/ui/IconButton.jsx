const SIZE_MAP = {
  xs: 'p-1',
  sm: 'p-1.5',
  md: 'p-2',
}

export default function IconButton({
  variant = 'subtle',
  size = 'sm',
  active = false,
  className = '',
  type = 'button',
  children,
  ...props
}) {
  const effectiveVariant = active ? 'primary' : variant
  return (
    <button
      type={type}
      className={`studio-btn studio-btn-${effectiveVariant} ${SIZE_MAP[size] || SIZE_MAP.sm} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}
