import { forwardRef } from 'react'

const SIZE_MAP = {
  xs: 'h-7 px-2 text-[11px]',
  sm: 'h-8 px-2.5 text-xs',
  md: 'h-9 px-3 text-xs',
}

const Input = forwardRef(function Input(
  { size = 'sm', mono = false, fullWidth = false, className = '', ...props },
  ref
) {
  return (
    <input
      ref={ref}
      className={`studio-input ${SIZE_MAP[size] || SIZE_MAP.sm} ${mono ? 'font-mono' : ''} ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      {...props}
    />
  )
})

export default Input
