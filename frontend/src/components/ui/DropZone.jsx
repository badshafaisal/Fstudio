export default function DropZone({ active = false, className = '', children, ...props }) {
  return (
    <div
      className={`rounded-[var(--radius-xs)] border border-dashed transition-colors ${
        active ? 'studio-drop-active' : 'border-line-strong bg-input'
      } ${className}`}
      {...props}
    >
      {children}
    </div>
  )
}
