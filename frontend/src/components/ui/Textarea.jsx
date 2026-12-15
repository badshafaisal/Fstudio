import { forwardRef } from 'react'

const Textarea = forwardRef(function Textarea(
  { mono = false, className = '', ...props },
  ref
) {
  return (
    <textarea
      ref={ref}
      className={`studio-input px-3 py-2 text-xs leading-relaxed resize-y ${
        mono ? 'font-mono' : 'font-sans'
      } ${className}`}
      {...props}
    />
  )
})

export default Textarea
