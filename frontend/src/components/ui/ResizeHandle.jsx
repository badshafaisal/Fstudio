import { useCallback, useRef, useState } from 'react'

/**
 * Global split-pane resize border handle supporting BOTH:
 * - orientation="horizontal" (top/bottom split, row-resize)
 * - orientation="vertical"   (left/right split, col-resize)
 * Supports smooth pointer-capture dragging, keyboard arrow keys, and double-click / Home reset.
 */
export default function ResizeHandle({
  orientation = 'horizontal',
  invertDelta = false,
  currentSize,
  currentHeight,
  minSize,
  maxSize,
  minHeight = 96,
  maxHeight = 720,
  onResizeStart,
  onResize,
  onResizeEnd,
  onReset,
  label,
  className = '',
}) {
  const isVertical = orientation === 'vertical'
  const resolvedCurrent = currentSize ?? currentHeight
  const resolvedMin = minSize ?? minHeight
  const resolvedMax = maxSize ?? maxHeight
  const resolvedLabel =
    label ||
    (isVertical
      ? 'Resize side panel width. Drag horizontally or use Left and Right arrow keys. Double-click or press Home to reset.'
      : 'Resize tool panel height. Drag vertically or use Up and Down arrow keys. Double-click or press Home to reset.')

  const handleRef = useRef(null)
  const dragRef = useRef(null)
  const [dragging, setDragging] = useState(false)
  const [announcement, setAnnouncement] = useState('')

  const clamp = useCallback(
    (val) => Math.round(Math.max(resolvedMin, Math.min(resolvedMax, val))),
    [resolvedMin, resolvedMax]
  )

  const announce = useCallback((msg) => {
    setAnnouncement(msg)
    window.setTimeout(() => setAnnouncement(''), 1200)
  }, [])

  const handlePointerDown = (e) => {
    if (e.button !== 0) return
    const startVal = onResizeStart ? onResizeStart() : resolvedCurrent || resolvedMin
    dragRef.current = {
      pointerId: e.pointerId,
      startPos: isVertical ? e.clientX : e.clientY,
      startVal,
      moved: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
  }

  const handlePointerMove = (e) => {
    const drag = dragRef.current
    if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const rawDelta = (isVertical ? e.clientX : e.clientY) - drag.startPos
    if (!drag.moved && Math.abs(rawDelta) < 2) return
    drag.moved = true
    const signedDelta = invertDelta ? -rawDelta : rawDelta
    onResize(clamp(drag.startVal + signedDelta))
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
    const growKey = isVertical ? (invertDelta ? 'ArrowLeft' : 'ArrowRight') : 'ArrowDown'
    const shrinkKey = isVertical ? (invertDelta ? 'ArrowRight' : 'ArrowLeft') : 'ArrowUp'

    if (e.key === growKey) {
      e.preventDefault()
      const base = onResizeStart ? onResizeStart() : resolvedCurrent || resolvedMin
      onResize(clamp(base + step))
      if (onResizeEnd) onResizeEnd()
      announce(isVertical ? 'Panel widened' : 'Panel expanded')
    } else if (e.key === shrinkKey) {
      e.preventDefault()
      const base = onResizeStart ? onResizeStart() : resolvedCurrent || resolvedMin
      onResize(clamp(base - step))
      if (onResizeEnd) onResizeEnd()
      announce(isVertical ? 'Panel narrowed' : 'Panel collapsed')
    } else if (e.key === 'Home') {
      e.preventDefault()
      if (onReset) onReset()
      announce('Panel size reset')
    }
  }

  return (
    <div className={`shrink-0 ${isVertical ? 'h-full flex' : ''} ${className}`}>
      <div
        ref={handleRef}
        role="separator"
        tabIndex={0}
        aria-orientation={orientation}
        aria-label={resolvedLabel}
        aria-valuemin={Math.round(resolvedMin)}
        aria-valuemax={Math.round(resolvedMax)}
        aria-valuenow={resolvedCurrent ? Math.round(resolvedCurrent) : undefined}
        data-dragging={dragging ? 'true' : 'false'}
        title="Drag border to resize · Double-click to reset"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        onDoubleClick={() => {
          if (onReset) onReset()
          announce('Panel size reset')
        }}
        onKeyDown={handleKeyDown}
        className={isVertical ? 'studio-resize-handle-vertical group' : 'studio-resize-handle group'}
      >
        <span
          className={isVertical ? 'studio-resize-pill-vertical' : 'studio-resize-pill'}
          aria-hidden="true"
        />
      </div>
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>
    </div>
  )
}
