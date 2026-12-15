export default function DropZone({ active = false, className = '', children, ...props }) {
  return (
    <div
      className={`rounded-[var(--radius-sm)] border border-dashed transition-all ${
        active ? 'studio-drop-active' : 'border-line hover:border-line-strong bg-input'
      } ${className}`}
      {...props}
    >
      {children}
    </div>
  )
}
