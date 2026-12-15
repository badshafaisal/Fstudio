import { useCallback, useEffect, useState } from 'react'
import { FileAudio, Subtitles } from 'lucide-react'
import { API_URL, formatBytes, isProxyVideo, rawFileUrl } from '../../api/client.js'
import { Badge, Button, FloatingWindow, MediaKindIcon } from '../../components/ui'
import DaVinciPreviewPlayer from './DaVinciPreviewPlayer.jsx'
import ScriptEditor from './ScriptEditor.jsx'

export default function FloatingPreviewModal({
  file,
  onClose,
  onSendToTool,
  onRefreshProjects,
  onNotify,
}) {
  const [imgDims, setImgDims] = useState(null)
  const [mediaInfo, setMediaInfo] = useState(null)
  const [editorDirty, setEditorDirty] = useState(false)

  useEffect(() => {
    setImgDims(null)
    setMediaInfo(null)
    setEditorDirty(false)

    if (!file || file.source === 'inbox' || (file.kind !== 'video' && file.kind !== 'audio')) return
    let active = true
    fetch(`${API_URL}/api/files/media-info?path=${encodeURIComponent(file.path)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setMediaInfo(data)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [file])

  const handleRequestClose = useCallback(() => {
    if (editorDirty) {
      if (!window.confirm('You have unsaved text edits. Close without saving?')) {
        return
      }
    }
    setEditorDirty(false)
    onClose()
  }, [editorDirty, onClose])

  if (!file) return null

  const isInboxFile = file.source === 'inbox'
  const isTextEditable = !isInboxFile && (file.kind === 'text' || file.kind === 'subtitle')
  const mediaMetaLabel =
    mediaInfo && file.kind === 'video'
      ? [
          mediaInfo.width && mediaInfo.height ? `${mediaInfo.width}×${mediaInfo.height}` : '',
          mediaInfo.fps ? `${mediaInfo.fps}fps` : '',
          mediaInfo.video_codec || '',
        ]
          .filter(Boolean)
          .join(' · ')
      : mediaInfo && file.kind === 'audio'
      ? [mediaInfo.audio_codec || '', mediaInfo.duration ? `${mediaInfo.duration.toFixed(1)}s` : '']
          .filter(Boolean)
          .join(' · ')
      : ''

  return (
    <FloatingWindow
      open={Boolean(file)}
      onClose={handleRequestClose}
      title={file.name}
      defaultWidth={
        isTextEditable
          ? 'min(820px, calc(100vw - 32px))'
          : 'min(760px, calc(100vw - 32px))'
      }
      titleIcon={<MediaKindIcon kind={file.kind} className="w-3.5 h-3.5 shrink-0" />}
      headerBadges={
        <>
          {isInboxFile && (
            <Badge tone="info" size="xs" className="shrink-0">
              Global Downloads
            </Badge>
          )}
          {editorDirty && (
            <span
              title="Unsaved changes"
              className="w-2 h-2 rounded-full bg-warning shrink-0"
            />
          )}
          {file.kind === 'video' && isProxyVideo(file) && (
            <Badge tone="purple" size="xs" className="shrink-0">
              MP4 Proxy
            </Badge>
          )}
          {mediaMetaLabel && (
            <span className="hidden md:inline text-[10px] font-mono text-ink-muted shrink-0">
              {mediaMetaLabel}
            </span>
          )}
          <span className="hidden sm:inline text-[10px] text-ink-muted shrink-0">
            {formatBytes(file.size)}
            {imgDims ? ` · ${imgDims.w}×${imgDims.h}` : ''}
          </span>
        </>
      }
      headerActions={
        !isInboxFile && (file.kind === 'video' || file.kind === 'audio') && onSendToTool ? (
          <>
            {file.kind === 'video' && (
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
            )}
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
            onClose={handleRequestClose}
            onSendToTool={isInboxFile ? undefined : onSendToTool}
          />
        ) : file.kind === 'image' ? (
          <div
            className={`bg-stage flex items-center justify-center p-3 overflow-auto ${
              maximized ? 'flex-1 min-h-0' : 'h-[360px] sm:h-[420px]'
            }`}
          >
            <img
              src={rawFileUrl(file)}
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
                  className="w-1.5 rounded-full bg-warning opacity-70"
                />
              ))}
            </div>
            <p className="text-xs font-mono text-ink-2 truncate max-w-full">{file.path}</p>
            <audio
              key={`${file.source || 'project'}:${file.path}`}
              controls
              autoPlay
              src={rawFileUrl(file)}
              className="w-full max-w-lg h-10"
            />
          </div>
        ) : isTextEditable ? (
          <ScriptEditor
            key={file.path}
            file={file}
            maximized={maximized}
            onSaved={() => {
              if (onRefreshProjects) onRefreshProjects()
            }}
            onDirtyChange={setEditorDirty}
            onNotify={onNotify}
          />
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
