const SIZE_MAP = {
  xs: 'h-7 px-2 text-[11px]',
  sm: 'h-8 px-2.5 text-xs',
  md: 'h-9 px-3 text-xs',
}

export default function Select({ size = 'sm', fullWidth = false, className = '', children, ...props }) {
  return (
    <select
      className={`studio-input cursor-pointer ${SIZE_MAP[size] || SIZE_MAP.sm} ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      {...props}
    >
      {children}
    </select>
  )
}
