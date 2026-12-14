import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

export default function Modal({
  open,
  onClose,
  title,
  subtitle = '',
  icon: Icon = null,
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
      className={`m-auto w-full ${maxWidth} rounded-[3px] border border-zinc-800 bg-zinc-900 text-zinc-100 p-0 shadow-2xl backdrop:bg-black/70`}
    >
      {open && (
        <div className="flex flex-col max-h-[88vh]">
          {title && (
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100 min-w-0">
                {Icon && <Icon className="w-4 h-4 text-emerald-400 shrink-0" />}
                <span className="truncate">{title}</span>
                {subtitle && (
                  <span className="text-[11px] font-normal text-zinc-500 truncate">{subtitle}</span>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {children}
        </div>
      )}
    </dialog>
  )
}
