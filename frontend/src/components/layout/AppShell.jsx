export default function AppShell({ header, sidebar, footer, children }) {
  return (
    <div className="h-screen flex flex-col bg-canvas text-ink overflow-hidden">
      {header}
      <div className="flex-1 flex overflow-hidden">
        {sidebar}
        {children}
      </div>
      {footer}
    </div>
  )
}
