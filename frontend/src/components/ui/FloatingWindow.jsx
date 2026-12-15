import { useEffect, useRef, useState } from 'react'
import { GripHorizontal, Maximize2, Minimize2, X } from 'lucide-react'
import IconButton from './IconButton.jsx'

export default function FloatingWindow({
  open,
  onClose,
  title,
  titleIcon = null,
  headerBadges = null,
  headerActions = null,
  defaultWidth = 'min(760px, calc(100vw - 32px))',
  children,
}) {
  const [maximized, setMaximized] = useState(false)
  const [pos, setPos] = useState(null)
  const [dragging, setDragging] = useState(false)
  const dragOffsetRef = useRef({ x: 0, y: 0 })
  const boxRef = useRef(null)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  useEffect(() => {
    if (!dragging) return
    const onPointerMove = (e) => {
      const box = boxRef.current
      const width = box?.offsetWidth || 640
      const height = box?.offsetHeight || 420
      const maxX = Math.max(8, window.innerWidth - width - 8)
      const maxY = Math.max(8, window.innerHeight - Math.min(height, 120) - 8)
      const nextX = Math.max(8, Math.min(maxX, e.clientX - dragOffsetRef.current.x))
      const nextY = Math.max(8, Math.min(maxY, e.clientY - dragOffsetRef.current.y))
      setPos({ x: nextX, y: nextY })
    }
    const onPointerUp = () => setDragging(false)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [dragging])

  if (!open) return null

  const handleHeaderPointerDown = (e) => {
    if (maximized || e.target.closest('button')) return
    const rect = boxRef.current?.getBoundingClientRect()
    if (!rect) return
    dragOffsetRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    setPos({ x: rect.left, y: rect.top })
    setDragging(true)
  }

  const floatingStyle = maximized
    ? { inset: '14px' }
    : pos
    ? { left: `${pos.x}px`, top: `${pos.y}px`, width: defaultWidth }
    : { left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: defaultWidth }

  return (
    <>
      {maximized && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 studio-animate-fade"
          style={{ backgroundColor: 'var(--bg-backdrop)', backdropFilter: 'blur(6px)' }}
        />
      )}

      <div
        ref={boxRef}
        style={floatingStyle}
        className={`fixed z-50 studio-floating-window studio-animate-pop flex flex-col overflow-hidden ${
          maximized ? 'h-[calc(100vh-28px)]' : 'max-h-[86vh]'
        } ${dragging ? 'select-none studio-card-selected' : ''}`}
      >
        <div
          onPointerDown={handleHeaderPointerDown}
          onDoubleClick={() => setMaximized((m) => !m)}
          className={`px-3.5 py-2.5 border-b border-line-subtle bg-panel flex items-center justify-between gap-2 shrink-0 select-none ${
            maximized ? '' : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {!maximized && <GripHorizontal className="w-3.5 h-3.5 text-ink-muted shrink-0" />}
            {titleIcon}
            <span className="text-xs font-medium text-ink truncate" title={title}>
              {title}
            </span>
            {headerBadges}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {headerActions}
            <IconButton
              variant="ghost"
              size="xs"
              onClick={() => setMaximized((m) => !m)}
              title={maximized ? 'Restore floating window' : 'Full window view'}
            >
              {maximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </IconButton>
            <IconButton
              variant="ghost"
              size="xs"
              onClick={onClose}
              title="Close (Esc)"
              className="hover:text-danger"
            >
              <X className="w-3.5 h-3.5" />
            </IconButton>
          </div>
        </div>

        {typeof children === 'function' ? children({ maximized }) : children}
      </div>
    </>
  )
}
