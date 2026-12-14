import { useEffect, useState } from 'react'
import { Check, Copy, FileAudio, Subtitles } from 'lucide-react'
import { formatBytes, isProxyVideo, rawFileUrl } from '../../api/client.js'
import { Badge, Button, FloatingWindow, MediaKindIcon } from '../../components/ui'
import DaVinciPreviewPlayer from './DaVinciPreviewPlayer.jsx'

export default function FloatingPreviewModal({ file, onClose, onSendToTool }) {
  const [textContent, setTextContent] = useState('')
  const [textLoading, setTextLoading] = useState(false)
  const [textError, setTextError] = useState('')
  const [copied, setCopied] = useState(false)
  const [imgDims, setImgDims] = useState(null)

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

  if (!file) return null

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(textContent)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Ignore clipboard errors
    }
  }

  const lineCount = textContent ? textContent.split('\n').length : 0

  return (
    <FloatingWindow
      open={Boolean(file)}
      onClose={onClose}
      title={file.name}
      titleIcon={<MediaKindIcon kind={file.kind} className="w-3.5 h-3.5 shrink-0" />}
      headerBadges={
        <>
          {file.kind === 'video' && isProxyVideo(file) && (
            <Badge tone="purple" size="xs" className="shrink-0">
              MP4 Proxy
            </Badge>
          )}
          <span className="hidden sm:inline text-[10px] text-ink-muted shrink-0">
            {formatBytes(file.size)}
            {imgDims ? ` · ${imgDims.w}×${imgDims.h}` : ''}
          </span>
        </>
      }
      headerActions={
        file.kind === 'video' && onSendToTool ? (
          <>
            <Button
              variant="secondary"
              size="xs"
              icon={FileAudio}
              iconClassName="w-3 h-3 text-warning"
              onClick={() => onSendToTool('video_to_audio', file)}
              title="Send clip to Video → Audio Converter"
            >
              <span className="hidden sm:inline">Audio</span>
            </Button>
            <Button
              variant="secondary"
              size="xs"
              icon={Subtitles}
              iconClassName="w-3 h-3 text-accent"
              onClick={() => onSendToTool('subtitles', file)}
              title="Open in Subtitle Studio"
            >
              <span className="hidden sm:inline">Subs</span>
            </Button>
          </>
        ) : null
      }
    >
      {({ maximized }) =>
        file.kind === 'video' ? (
          <DaVinciPreviewPlayer
            file={file}
            embedded
            maximized={maximized}
            onClose={onClose}
            onSendToTool={onSendToTool}
          />
        ) : file.kind === 'image' ? (
          <div
            className={`bg-stage flex items-center justify-center p-3 overflow-auto ${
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
              className="max-w-full max-h-full object-contain rounded-[var(--radius-xs)]"
            />
          </div>
        ) : file.kind === 'audio' ? (
          <div
            className={`p-6 bg-canvas flex flex-col items-center justify-center gap-4 ${
              maximized ? 'flex-1' : 'min-h-[200px]'
            }`}
          >
            <div className="flex items-end gap-1.5 h-12">
              {[35, 70, 50, 95, 65, 85, 45, 75, 100, 55, 80, 40, 60, 90, 50, 70].map((h, i) => (
                <span
                  key={i}
                  style={{ height: `${h}%` }}
                  className="w-1.5 rounded-[1px] bg-warning opacity-70"
                />
              ))}
            </div>
            <p className="text-xs font-mono text-ink-2 truncate max-w-full">{file.path}</p>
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
            className={`flex flex-col bg-canvas ${
              maximized ? 'flex-1 min-h-0' : 'h-[360px] sm:h-[420px]'
            }`}
          >
            <div className="px-3 py-1.5 border-b border-line bg-panel flex items-center justify-between text-[11px] text-ink-2 shrink-0">
              <span className="font-mono truncate">{file.path}</span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-ink-muted">{lineCount} lines</span>
                <Button variant="secondary" size="xs" onClick={handleCopyText}>
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-accent" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </Button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-3">
              {textLoading ? (
                <p className="text-xs text-ink-muted">Loading file...</p>
              ) : textError ? (
                <p className="text-xs text-danger">{textError}</p>
              ) : (
                <pre className="text-xs font-mono text-ink whitespace-pre-wrap break-words leading-relaxed">
                  {textContent || '(Empty file)'}
                </pre>
              )}
            </div>
          </div>
        ) : (
          <div className="p-6 text-center space-y-2 bg-canvas">
            <div className="flex justify-center">
              <MediaKindIcon kind={file.kind} className="w-8 h-8" />
            </div>
            <p className="text-xs text-ink">{file.name}</p>
            <p className="text-[11px] font-mono text-ink-muted">
              {file.path} · {formatBytes(file.size)}
            </p>
          </div>
        )
      }
    </FloatingWindow>
  )
}
