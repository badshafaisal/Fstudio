import { forwardRef } from 'react'

const SIZE_MAP = {
  xs: 'px-2 py-1 text-[11px]',
  sm: 'px-2.5 py-1.5 text-xs',
  md: 'px-3 py-2 text-xs',
}

const Input = forwardRef(function Input(
  { size = 'sm', mono = false, className = '', ...props },
  ref
) {
  return (
    <input
      ref={ref}
      className={`studio-input ${SIZE_MAP[size] || SIZE_MAP.sm} ${mono ? 'font-mono' : ''} ${className}`}
      {...props}
    />
  )
})

export default Input
