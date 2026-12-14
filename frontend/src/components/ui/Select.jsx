const SIZE_MAP = {
  xs: 'px-2 py-1 text-[11px]',
  sm: 'px-2.5 py-1.5 text-xs',
  md: 'px-3 py-2 text-xs',
}

export default function Select({ size = 'sm', className = '', children, ...props }) {
  return (
    <select
      className={`studio-input cursor-pointer ${SIZE_MAP[size] || SIZE_MAP.sm} ${className}`}
      {...props}
    >
      {children}
    </select>
  )
}
