import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import IconButton from './IconButton.jsx'

export default function Modal({
  open,
  onClose,
  title,
  subtitle = '',
  icon: Icon = null,
  iconClassName = 'text-accent',
  maxWidth = 'max-w-lg',
  children,
}) {
  const dialogRef = useRef(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [open])

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose()
      }}
      className={`m-auto w-full ${maxWidth} studio-dialog studio-animate-pop p-0`}
    >
      {open && (
        <div className="flex flex-col max-h-[88vh]">
          {title && (
            <div className="px-5 py-3.5 border-b border-line-subtle flex items-center justify-between gap-3 shrink-0 bg-panel">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink min-w-0">
                {Icon && <Icon className={`w-4 h-4 shrink-0 ${iconClassName}`} />}
                <span className="truncate">{title}</span>
                {subtitle && (
                  <span className="text-[11px] font-normal text-ink-muted truncate">{subtitle}</span>
                )}
              </div>
              <IconButton variant="ghost" size="xs" onClick={onClose} aria-label="Close">
                <X className="w-4 h-4" />
              </IconButton>
            </div>
          )}
          {children}
        </div>
      )}
    </dialog>
  )
}
