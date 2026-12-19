import { Loader2 } from 'lucide-react'

const SIZE_MAP = {
  xs: 'h-7 px-2.5 text-[11px]',
  sm: 'h-8 px-3 text-xs',
  md: 'h-9 px-3.5 text-xs',
}

export default function Button({
  variant = 'secondary',
  size = 'sm',
  icon: Icon = null,
  iconClassName = '',
  loading = false,
  className = '',
  type = 'button',
  children,
  ...props
}) {
  return (
    <button
      type={type}
      className={`studio-btn studio-btn-${variant} ${SIZE_MAP[size] || SIZE_MAP.sm} ${className}`}
      {...props}
    >
      {loading ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
      ) : Icon ? (
        <Icon className={`w-3.5 h-3.5 shrink-0 ${iconClassName}`} />
      ) : null}
      {children}
    </button>
  )
}
