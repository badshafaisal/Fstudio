export default function Card({
  selected = false,
  dragging = false,
  dropActive = false,
  className = '',
  children,
  ...props
}) {
  return (
    <div
      className={`studio-card ${selected ? 'studio-card-selected' : ''} ${
        dropActive ? 'studio-drop-active' : ''
      } ${dragging ? 'opacity-35 scale-95' : ''} ${className}`}
      {...props}
    >
      {children}
    </div>
  )
}
