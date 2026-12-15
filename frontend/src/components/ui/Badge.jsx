export default function Badge({
  tone = 'neutral',
  mono = false,
  size = 'xs',
  className = '',
  children,
  ...props
}) {
  const sizeCls =
    size === 'xxs'
      ? 'px-1.5 py-0.5 text-[9px] leading-none'
      : size === 'sm'
      ? 'px-2 py-1 text-[11px] leading-none'
      : 'px-1.5 py-0.5 text-[10px] leading-none'

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[var(--radius-xs)] border studio-badge-${tone} ${sizeCls} ${
        mono ? 'font-mono' : ''
      } ${className}`}
      {...props}
    >
      {children}
    </span>
  )
}
