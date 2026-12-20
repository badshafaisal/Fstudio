import { useCallback, useEffect, useRef, useState } from 'react'
import { GripHorizontal, LocateFixed, Maximize2, Minimize2, X } from 'lucide-react'
import IconButton from './IconButton.jsx'

function clampPos(x, y, width, height) {
  const safeW = Math.min(width || 720, Math.max(280, window.innerWidth - 16))
  const safeH = Math.min(height || 460, Math.max(200, window.innerHeight - 16))
  const maxX = Math.max(8, window.innerWidth - safeW - 8)
  const maxY = Math.max(8, window.innerHeight - Math.min(safeH, window.innerHeight - 16) - 8)
  return {
    x: Math.round(Math.max(8, Math.min(maxX, x))),
    y: Math.round(Math.max(8, Math.min(maxY, y))),
  }
}

function loadSavedPos(storageKey) {
  if (!storageKey) return null
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
      return { x: parsed.x, y: parsed.y }
    }
  } catch {
    // Ignore storage errors
  }
  return null
}

function savePos(storageKey, pos) {
  if (!storageKey || !pos) return
  try {
    localStorage.setItem(storageKey, JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) }))
  } catch {
    // Ignore storage quota errors
  }
}

export default function FloatingWindow({
  open,
  onClose,
  title,
  titleIcon = null,
  headerBadges = null,
  headerActions = null,
  defaultWidth = 'min(760px, calc(100vw - 32px))',
  storageKey = '',
  children,
}) {
  const [maximized, setMaximized] = useState(false)
  const [pos, setPos] = useState(() => loadSavedPos(storageKey))
  const [dragging, setDragging] = useState(false)
  const dragOffsetRef = useRef({ x: 0, y: 0 })
  const latestPosRef = useRef(pos)
  const boxRef = useRef(null)

  useEffect(() => {
    latestPosRef.current = pos
  }, [pos])

  const clampIntoViewport = useCallback(() => {
    const box = boxRef.current
    if (!box) return
    const rect = box.getBoundingClientRect()
    const cur = latestPosRef.current
    if (!cur) {
      const centered = clampPos(
        (window.innerWidth - rect.width) / 2,
        (window.innerHeight - rect.height) / 2,
        rect.width,
        rect.height
      )
      setPos(centered)
      return
    }
    const next = clampPos(cur.x, cur.y, rect.width, rect.height)
    if (next.x !== cur.x || next.y !== cur.y) {
      setPos(next)
    }
  }, [])

  // Restore saved position (or compute true viewport center) on open & keep clamped on window resize
  useEffect(() => {
    if (!open || maximized) return
    const saved = loadSavedPos(storageKey)
    if (saved) {
      latestPosRef.current = saved
      setPos(saved)
    }
    const raf = requestAnimationFrame(() => clampIntoViewport())
    window.addEventListener('resize', clampIntoViewport)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', clampIntoViewport)
    }
  }, [open, maximized, storageKey, clampIntoViewport])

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
      const next = clampPos(
        e.clientX - dragOffsetRef.current.x,
        e.clientY - dragOffsetRef.current.y,
        width,
        height
      )
      latestPosRef.current = next
      setPos(next)
    }
    const onPointerUp = () => {
      setDragging(false)
      if (latestPosRef.current) savePos(storageKey, latestPosRef.current)
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [dragging, storageKey])

  if (!open) return null

  const handleHeaderPointerDown = (e) => {
    if (maximized || e.target.closest('button')) return
    const rect = boxRef.current?.getBoundingClientRect()
    if (!rect) return
    dragOffsetRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    const start = { x: rect.left, y: rect.top }
    latestPosRef.current = start
    setPos(start)
    setDragging(true)
  }

  const handleResetCenter = () => {
    setMaximized(false)
    if (storageKey) {
      try {
        localStorage.removeItem(storageKey)
      } catch {
        // Ignore
      }
    }
    const box = boxRef.current
    const w = box?.offsetWidth || 760
    const h = box?.offsetHeight || 460
    const centered = clampPos((window.innerWidth - w) / 2, (window.innerHeight - h) / 2, w, h)
    latestPosRef.current = centered
    setPos(centered)
  }

  const floatingStyle = maximized
    ? { inset: '14px' }
    : pos
    ? { left: `${pos.x}px`, top: `${pos.y}px`, width: defaultWidth }
    : {
        left: `${Math.max(8, Math.round((window.innerWidth - 760) / 2))}px`,
        top: `${Math.max(16, Math.round((window.innerHeight - 480) / 2))}px`,
        width: defaultWidth,
      }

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
            {!maximized && pos && (
              <IconButton
                variant="ghost"
                size="xs"
                onClick={handleResetCenter}
                title="Re-center preview window"
              >
                <LocateFixed className="w-3.5 h-3.5" />
              </IconButton>
            )}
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
