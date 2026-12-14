import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Copy,
  File,
  FileAudio,
  FileText,
  Film,
  GripHorizontal,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Music,
  Subtitles,
  X,
} from 'lucide-react'
import { formatBytes, isProxyVideo, rawFileUrl } from '../../api/client.js'
import DaVinciPreviewPlayer from './DaVinciPreviewPlayer.jsx'

function getKindIcon(kind) {
  switch (kind) {
    case 'video':
      return <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />
    case 'image':
      return <ImageIcon className="w-3.5 h-3.5 text-purple-400 shrink-0" />
    case 'audio':
      return <Music className="w-3.5 h-3.5 text-amber-400 shrink-0" />
    case 'subtitle':
      return <Subtitles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
    case 'text':
      return <FileText className="w-3.5 h-3.5 text-sky-300 shrink-0" />
    default:
      return <File className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
  }
}

export default function FloatingPreviewModal({ file, onClose, onSendToTool }) {
  const [maximized, setMaximized] = useState(false)
  const [pos, setPos] = useState(null)
  const [dragging, setDragging] = useState(false)
  const dragOffsetRef = useRef({ x: 0, y: 0 })
  const boxRef = useRef(null)

  // Text / Script preview state
  const [textContent, setTextContent] = useState('')
  const [textLoading, setTextLoading] = useState(false)
  const [textError, setTextError] = useState('')
  const [copied, setCopied] = useState(false)

  // Image natural dimensions
  const [imgDims, setImgDims] = useState(null)

  // Close on Escape
  useEffect(() => {
    if (!file) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [file, onClose])

  // Load text content for text/subtitle files
  useEffect(() => {
    if (!file) return
    setImgDims(null)
    setCopied(false)
    if (file.kind === 'text' || file.kind === 'subtitle') {
      let active = true
      setTextLoading(true)
      setTextError('')
      fetch(rawFileUrl(file.path))
        .then((res) => {
          if (!res.ok) throw new Error('Could not read text file')
          return res.text()
        })
        .then((txt) => {
          if (active) setTextContent(txt)
        })
        .catch((err) => {
          if (active) setTextError(err.message)
        })
        .finally(() => {
          if (active) setTextLoading(false)
        })
      return () => {
        active = false
      }
    }
    setTextContent('')
  }, [file])

  // Pointer drag handling for freely moving the floating preview window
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

  if (!file) return null

  const handleHeaderPointerDown = (e) => {
    if (maximized) return
    if (e.target.closest('button')) return
    const rect = boxRef.current?.getBoundingClientRect()
    if (!rect) return
    dragOffsetRef.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    }
    setPos({ x: rect.left, y: rect.top })
    setDragging(true)
  }

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(textContent)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Ignore clipboard errors
    }
  }

  const floatingStyle = maximized
    ? { inset: '12px' }
    : pos
    ? { left: `${pos.x}px`, top: `${pos.y}px`, width: 'min(740px, calc(100vw - 32px))' }
    : {
        left: '50%',
        top: '50%',
        transform: 'translate(-50%, -50%)',
        width: 'min(740px, calc(100vw - 32px))',
      }

  const lineCount = textContent ? textContent.split('\n').length : 0

  return (
    <>
      {/* Light backdrop only when maximized so floating mode lets you interact behind it */}
      {maximized && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-[1px]"
        />
      )}

      <div
        ref={boxRef}
        style={floatingStyle}
        className={`fixed z-50 rounded-[3px] border border-zinc-700/90 bg-zinc-950 text-zinc-100 shadow-2xl shadow-black/80 flex flex-col overflow-hidden ${
          maximized ? 'h-[calc(100vh-24px)]' : 'max-h-[85vh]'
        } ${dragging ? 'select-none ring-1 ring-emerald-500/60' : ''}`}
      >
        {/* Draggable Window Title Bar */}
        <div
          onPointerDown={handleHeaderPointerDown}
          onDoubleClick={() => setMaximized((m) => !m)}
          className={`px-3 py-2 border-b border-zinc-800 bg-zinc-900/95 flex items-center justify-between gap-2 shrink-0 select-none ${
            maximized ? '' : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {!maximized && <GripHorizontal className="w-3.5 h-3.5 text-zinc-600 shrink-0" />}
            {getKindIcon(file.kind)}
            <span className="text-xs font-medium text-zinc-100 truncate" title={file.path}>
              {file.name}
            </span>
            {file.kind === 'video' && isProxyVideo(file) && (
              <span className="px-1.5 py-0.5 rounded-[2px] border border-purple-800/80 bg-purple-950/60 text-[10px] text-purple-300 shrink-0">
                MP4 Proxy
              </span>
            )}
            <span className="hidden sm:inline text-[10px] text-zinc-500 shrink-0">
              {formatBytes(file.size)}
              {imgDims ? ` · ${imgDims.w}×${imgDims.h}` : ''}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {file.kind === 'video' && onSendToTool && (
              <>
                <button
                  type="button"
                  onClick={() => onSendToTool('video_to_audio', file)}
                  title="Send clip to Video → Audio Converter"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
                >
                  <FileAudio className="w-3 h-3 text-amber-400" />
                  <span className="hidden sm:inline">Audio</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendToTool('subtitles', file)}
                  title="Open in Subtitle Studio"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
                >
                  <Subtitles className="w-3 h-3 text-emerald-400" />
                  <span className="hidden sm:inline">Subs</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setMaximized((m) => !m)}
              title={maximized ? 'Restore floating window' : 'Full window view'}
              className="p-1 rounded-[2px] text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
            >
              {maximized ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close preview (Esc)"
              className="p-1 rounded-[2px] text-zinc-400 hover:text-red-400 hover:bg-zinc-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Body Content by Media Kind */}
        {file.kind === 'video' ? (
          <DaVinciPreviewPlayer
            file={file}
            embedded
            maximized={maximized}
            onClose={onClose}
            onSendToTool={onSendToTool}
          />
        ) : file.kind === 'image' ? (
          <div
            className={`bg-black flex items-center justify-center p-3 overflow-auto ${
              maximized ? 'flex-1 min-h-0' : 'h-[360px] sm:h-[420px]'
            }`}
          >
            <img
              src={rawFileUrl(file.path)}
              alt={file.name}
              onLoad={(e) =>
                setImgDims({
                  w: e.currentTarget.naturalWidth,
                  h: e.currentTarget.naturalHeight,
                })
              }
              className="max-w-full max-h-full object-contain rounded-[2px]"
            />
          </div>
        ) : file.kind === 'audio' ? (
          <div
            className={`p-6 bg-zinc-950 flex flex-col items-center justify-center gap-4 ${
              maximized ? 'flex-1' : 'min-h-[200px]'
            }`}
          >
            <div className="flex items-end gap-1.5 h-12">
              {[35, 70, 50, 95, 65, 85, 45, 75, 100, 55, 80, 40, 60, 90, 50, 70].map((h, i) => (
                <span
                  key={i}
                  style={{ height: `${h}%` }}
                  className="w-1.5 rounded-[1px] bg-amber-400/60"
                />
              ))}
            </div>
            <p className="text-xs font-mono text-zinc-400 truncate max-w-full">{file.path}</p>
            <audio
              key={file.path}
              controls
              autoPlay
              src={rawFileUrl(file.path)}
              className="w-full max-w-lg h-10"
            />
          </div>
        ) : file.kind === 'text' || file.kind === 'subtitle' ? (
          <div
            className={`flex flex-col bg-zinc-950 ${
              maximized ? 'flex-1 min-h-0' : 'h-[360px] sm:h-[420px]'
            }`}
          >
            <div className="px-3 py-1.5 border-b border-zinc-800/80 bg-zinc-900/50 flex items-center justify-between text-[11px] text-zinc-400 shrink-0">
              <span className="font-mono truncate">{file.path}</span>
              <div className="flex items-center gap-2 shrink-0">
                <span>{lineCount} lines</span>
                <button
                  type="button"
                  onClick={handleCopyText}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-3">
              {textLoading ? (
                <p className="text-xs text-zinc-500">Loading file...</p>
              ) : textError ? (
                <p className="text-xs text-red-400">{textError}</p>
              ) : (
                <pre className="text-xs font-mono text-zinc-200 whitespace-pre-wrap break-words leading-relaxed">
                  {textContent || '(Empty file)'}
                </pre>
              )}
            </div>
          </div>
        ) : (
          <div className="p-6 text-center space-y-2">
            <File className="w-8 h-8 text-zinc-500 mx-auto" />
            <p className="text-xs text-zinc-300">{file.name}</p>
            <p className="text-[11px] font-mono text-zinc-500">
              {file.path} · {formatBytes(file.size)}
            </p>
          </div>
        )}
      </div>
    </>
  )
}
