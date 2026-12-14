export default function Panel({
  as: Tag = 'section',
  dropActive = false,
  animate = false,
  className = '',
  children,
  ...props
}) {
  return (
    <Tag
      className={`studio-panel ${dropActive ? 'studio-drop-active' : ''} ${
        animate ? 'studio-animate-deck' : ''
      } ${className}`}
      {...props}
    >
      {children}
    </Tag>
  )
}
