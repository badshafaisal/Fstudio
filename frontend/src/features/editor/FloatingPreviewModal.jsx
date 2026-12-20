import { useCallback, useEffect, useState } from 'react'
import { Blocks } from 'lucide-react'
import { API_URL, formatBytes, isProxyVideo, rawFileUrl } from '../../api/client.js'
import { getModuleIcon } from '../../core/iconMap.js'
import { useModuleRegistry } from '../../core/moduleRuntime.jsx'
import ModuleSlot from '../../core/ModuleSlot.jsx'
import { Badge, Button, FloatingWindow, MediaKindIcon } from '../../components/ui'
import DaVinciPreviewPlayer from './DaVinciPreviewPlayer.jsx'

function ReadOnlyTextPreview({ file, maximized, onOpenManager }) {
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    fetch(rawFileUrl(file))
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((content) => alive && setText(content))
      .catch((err) => alive && setError(err.message || 'Could not load text'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [file])

  return (
    <div className={`flex flex-col bg-canvas ${maximized ? 'flex-1 min-h-0' : 'h-[420px]'}`}>
      <div className="px-3.5 py-2 border-b border-line-subtle bg-panel flex items-center justify-between gap-2 text-[11px] text-ink-muted shrink-0">
        <span>Read-only preview — install Script Editor to edit live.</span>
        {onOpenManager && (
          <Button size="xs" variant="subtle" icon={Blocks} onClick={onOpenManager}>
            Install Script Editor
          </Button>
        )}
      </div>
      {loading ? (
        <div className="flex-1 flex items-center justify-center text-xs text-ink-muted">Loading...</div>
      ) : error ? (
        <div className="flex-1 flex items-center justify-center text-xs text-danger">{error}</div>
      ) : (
        <pre className="flex-1 min-h-0 overflow-auto p-4 text-xs font-mono text-ink-2 whitespace-pre-wrap break-words leading-relaxed">
          {text}
        </pre>
      )}
    </div>
  )
}

export default function FloatingPreviewModal({
  file,
  onClose,
  onSendToTool,
  onRefreshProjects,
  onOpenManager,
  onNotify,
}) {
  const { previewActionsFor, textEditorModule } = useModuleRegistry()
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
  const quickActions = !isInboxFile && onSendToTool ? previewActionsFor(file.kind) : []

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
      storageKey="fstudio:floating-preview-pos:v1"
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
            <span title="Unsaved changes" className="w-2 h-2 rounded-full bg-warning shrink-0" />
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
        quickActions.length > 0 ? (
          <>
            {quickActions.map((act) => {
              const Icon = getModuleIcon(act.icon || act.module?.icon)
              return (
                <Button
                  key={`${act.moduleId}:${act.id}`}
                  variant="secondary"
                  size="xs"
                  icon={Icon}
                  iconClassName={`w-3 h-3 ${act.module?.accent || 'text-accent'}`}
                  onClick={() => onSendToTool(act.target_tool || act.moduleId, file)}
                  title={`Open in ${act.module?.name || act.label}`}
                >
                  <span className="hidden sm:inline">{act.label}</span>
                </Button>
              )
            })}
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
            quickActions={quickActions}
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
          textEditorModule ? (
            <ModuleSlot
              key={file.path}
              module={textEditorModule}
              exportName={textEditorModule.ui_slots.preview_text_editor}
              onOpenManager={onOpenManager}
              props={{
                file,
                maximized,
                onSaved: () => onRefreshProjects?.(),
                onDirtyChange: setEditorDirty,
                onNotify,
              }}
            />
          ) : (
            <ReadOnlyTextPreview
              key={file.path}
              file={file}
              maximized={maximized}
              onOpenManager={onOpenManager}
            />
          )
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
