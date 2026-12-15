import { useCallback, useRef, useState } from 'react'

/**
 * Global horizontal split-pane resize border handle.
 * Supports smooth pointer-capture dragging, keyboard ArrowUp/ArrowDown/Home,
 * and double-click to reset to default height.
 */
export default function ResizeHandle({
  currentHeight,
  minHeight = 96,
  maxHeight = 720,
  onResizeStart,
  onResize,
  onResizeEnd,
  onReset,
  label = 'Resize tool panel height. Drag vertically or use Up and Down arrow keys. Double-click or press Home to reset.',
  className = '',
}) {
  const handleRef = useRef(null)
  const dragRef = useRef(null)
  const [dragging, setDragging] = useState(false)
  const [announcement, setAnnouncement] = useState('')

  const clamp = useCallback(
    (h) => Math.round(Math.max(minHeight, Math.min(maxHeight, h))),
    [minHeight, maxHeight]
  )

  const announce = useCallback((msg) => {
    setAnnouncement(msg)
    window.setTimeout(() => setAnnouncement(''), 1200)
  }, [])

  const handlePointerDown = (e) => {
    if (e.button !== 0) return
    const startHeight = onResizeStart ? onResizeStart() : currentHeight || minHeight
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeight,
      moved: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
  }

  const handlePointerMove = (e) => {
    const drag = dragRef.current
    if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const deltaY = e.clientY - drag.startY
    if (!drag.moved && Math.abs(deltaY) < 2) return
    drag.moved = true
    onResize(clamp(drag.startHeight + deltaY))
  }

  const finishDrag = () => {
    if (!dragRef.current) return
    const wasMoved = dragRef.current.moved
    dragRef.current = null
    setDragging(false)
    if (wasMoved && onResizeEnd) onResizeEnd()
  }

  const handleKeyDown = (e) => {
    const step = e.shiftKey ? 64 : 24
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const base = onResizeStart ? onResizeStart() : currentHeight || minHeight
      const next = clamp(base + step)
      onResize(next)
      if (onResizeEnd) onResizeEnd()
      announce('Tool panel expanded')
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      const base = onResizeStart ? onResizeStart() : currentHeight || minHeight
      const next = clamp(base - step)
      onResize(next)
      if (onResizeEnd) onResizeEnd()
      announce('Tool panel collapsed')
    } else if (e.key === 'Home') {
      e.preventDefault()
      if (onReset) onReset()
      announce('Tool panel height reset')
    }
  }

  return (
    <div className={`shrink-0 ${className}`}>
      <div
        ref={handleRef}
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label={label}
        aria-valuemin={Math.round(minHeight)}
        aria-valuemax={Math.round(maxHeight)}
        aria-valuenow={currentHeight ? Math.round(currentHeight) : undefined}
        data-dragging={dragging ? 'true' : 'false'}
        title="Drag border to resize · Double-click to reset"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        onDoubleClick={() => {
          if (onReset) onReset()
          announce('Tool panel height reset')
        }}
        onKeyDown={handleKeyDown}
        className="studio-resize-handle group"
      >
        <span className="studio-resize-pill" aria-hidden="true" />
      </div>
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>
    </div>
  )
}
