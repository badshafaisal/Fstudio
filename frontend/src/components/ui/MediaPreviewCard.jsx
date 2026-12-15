import { useEffect, useRef, useState } from 'react'
import { Film, Pause, Play } from 'lucide-react'
import { isProxyVideo, rawFileUrl, videoStreamUrl } from '../../api/client.js'
import Badge from './Badge.jsx'
import Button from './Button.jsx'
import MediaCard from './MediaCard.jsx'
import MediaKindIcon from './MediaKindIcon.jsx'

const WIDE_RATIO = 16 / 9

function VideoPreviewCard({
  item,
  selected,
  dragging,
  topRightActions,
  alwaysShowActions,
  footerMeta,
  onSelect,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const videoRef = useRef(null)
  const [hovering, setHovering] = useState(false)
  const [scrubPct, setScrubPct] = useState(0)
  const [thumbFailed, setThumbFailed] = useState(false)
  const [aspectRatio, setAspectRatio] = useState(WIDE_RATIO)

  const streamUrl = videoStreamUrl(item)
  const proxyVideo = isProxyVideo(item)
  const ext = item.name.includes('.') ? item.name.split('.').pop().toUpperCase() : 'VID'
  const isVertical = aspectRatio < 0.85

  const handleMouseEnter = () => {
    setHovering(true)
    const v = videoRef.current
    if (v && !thumbFailed) {
      v.muted = true
      v.play().catch(() => {})
    }
  }

  const handleMouseMove = (e) => {
    const v = videoRef.current
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    setScrubPct(ratio * 100)
    v.currentTime = ratio * v.duration
  }

  const handleMouseLeave = () => {
    setHovering(false)
    const v = videoRef.current
    if (v) {
      v.pause()
      if (Number.isFinite(v.duration) && v.duration > 0) {
        v.currentTime = 0
      }
    }
    setScrubPct(0)
  }

  return (
    <MediaCard
      item={item}
      ratio={aspectRatio}
      selected={selected}
      dragging={dragging}
      hideSize={isVertical}
      footerMeta={isVertical ? '' : footerMeta}
      topRightActions={topRightActions}
      alwaysShowActions={alwaysShowActions}
      stageClassName="bg-stage"
      stageProps={{
        onMouseEnter: handleMouseEnter,
        onMouseMove: handleMouseMove,
        onMouseLeave: handleMouseLeave,
      }}
      onClick={() => onSelect && onSelect(item)}
      onRename={onRename ? (e) => onRename(e, item) : undefined}
      onDelete={onDelete ? (e) => onDelete(e, item) : undefined}
      onDragStart={onDragStart ? (e) => onDragStart(e, item) : undefined}
      onDragEnd={onDragEnd}
      topLeftBadges={
        <>
          <Badge tone="info" mono size="xxs" style={{ backgroundColor: 'var(--bg-overlay)' }}>
            {ext}
          </Badge>
          {proxyVideo && !isVertical && (
            <Badge tone="purple" size="xxs" style={{ backgroundColor: 'var(--bg-overlay)' }}>
              PROXY
            </Badge>
          )}
        </>
      }
    >
      {!thumbFailed ? (
        <video
          ref={videoRef}
          src={streamUrl}
          muted
          loop
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            const vw = e.currentTarget.videoWidth
            const vh = e.currentTarget.videoHeight
            if (vw > 0 && vh > 0) setAspectRatio(vw / vh)
          }}
          onError={() => setThumbFailed(true)}
          className="w-full h-full object-cover block"
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-stage-ink-muted">
          <Film className="w-5 h-5" />
          <span className="text-[9px]">Preview</span>
        </div>
      )}

      {!hovering && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="w-7 h-7 rounded-full studio-overlay-pill flex items-center justify-center opacity-85 group-hover:opacity-100 transition-opacity">
            <Play className="w-3 h-3 text-ink fill-current ml-0.5" />
          </div>
        </div>
      )}

      {hovering && (
        <>
          <div
            className="absolute top-0 bottom-0 w-[1.5px] bg-accent pointer-events-none"
            style={{ left: `${scrubPct}%` }}
          />
          <div className="absolute bottom-1 left-1.5 right-1.5 h-1 rounded-full bg-stage/80 overflow-hidden pointer-events-none">
            <div className="h-full rounded-full bg-accent-solid" style={{ width: `${scrubPct}%` }} />
          </div>
        </>
      )}
    </MediaCard>
  )
}

function ImagePreviewCard({
  item,
  selected,
  dragging,
  topRightActions,
  alwaysShowActions,
  footerMeta,
  onSelect,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const [aspectRatio, setAspectRatio] = useState(1.2)
  const isVertical = aspectRatio < 0.85

  return (
    <MediaCard
      item={item}
      ratio={aspectRatio}
      selected={selected}
      dragging={dragging}
      hideSize={isVertical}
      footerMeta={isVertical ? '' : footerMeta}
      topRightActions={topRightActions}
      alwaysShowActions={alwaysShowActions}
      stageClassName="bg-input flex items-center justify-center"
      footerIcon={<MediaKindIcon kind="image" className="w-3 h-3 shrink-0" />}
      onClick={() => onSelect && onSelect(item)}
      onRename={onRename ? (e) => onRename(e, item) : undefined}
      onDelete={onDelete ? (e) => onDelete(e, item) : undefined}
      onDragStart={onDragStart ? (e) => onDragStart(e, item) : undefined}
      onDragEnd={onDragEnd}
      topLeftBadges={
        <Badge tone="purple" mono size="xxs" style={{ backgroundColor: 'var(--bg-overlay)' }}>
          IMG
        </Badge>
      }
    >
      <img
        src={rawFileUrl(item)}
        alt={item.name}
        loading="lazy"
        onLoad={(e) => {
          const nw = e.currentTarget.naturalWidth
          const nh = e.currentTarget.naturalHeight
          if (nw > 0 && nh > 0) setAspectRatio(nw / nh)
        }}
        className="w-full h-full object-cover block studio-thumb-zoom"
      />
    </MediaCard>
  )
}

function AudioPreviewCard({
  item,
  selected,
  dragging,
  activeAuditionKey,
  onAuditionStart,
  topRightActions,
  alwaysShowActions,
  footerMeta,
  onSelect,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const audioRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const auditionKey = `${item.source || 'project'}:${item.path}`

  useEffect(() => {
    const a = audioRef.current
    if (a && !a.paused && activeAuditionKey && activeAuditionKey !== auditionKey) {
      a.pause()
    }
  }, [activeAuditionKey, auditionKey])

  const togglePlay = (e) => {
    e.stopPropagation()
    const a = audioRef.current
    if (!a) return
    if (a.paused) {
      if (onAuditionStart) onAuditionStart(auditionKey)
      a.play().catch(() => {})
    } else {
      a.pause()
    }
  }

  return (
    <MediaCard
      item={item}
      ratio={1.35}
      selected={selected}
      dragging={dragging}
      footerMeta={footerMeta}
      topRightActions={topRightActions}
      alwaysShowActions={alwaysShowActions}
      stageClassName="bg-input flex flex-col items-center justify-center gap-2.5 px-3"
      footerIcon={<MediaKindIcon kind="audio" className="w-3 h-3 shrink-0" />}
      onClick={() => onSelect && onSelect(item)}
      onRename={onRename ? (e) => onRename(e, item) : undefined}
      onDelete={onDelete ? (e) => onDelete(e, item) : undefined}
      onDragStart={onDragStart ? (e) => onDragStart(e, item) : undefined}
      onDragEnd={onDragEnd}
      topLeftBadges={
        <Badge tone="warning" mono size="xxs">
          AUDIO
        </Badge>
      }
    >
      <div className="flex items-end gap-1 h-7">
        {[40, 75, 55, 95, 65, 85, 45, 70, 90, 50, 60, 35].map((h, idx) => (
          <span
            key={idx}
            style={{ height: `${h}%` }}
            className={`w-1 rounded-full bg-warning transition-opacity ${
              playing ? 'opacity-100 animate-pulse' : 'opacity-40 group-hover:opacity-75'
            }`}
          />
        ))}
      </div>

      <Button variant="warning" size="xs" onClick={togglePlay}>
        {playing ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
        <span>{playing ? 'Pause' : 'Audition'}</span>
      </Button>

      <audio
        ref={audioRef}
        src={rawFileUrl(item)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        className="hidden"
      />
    </MediaCard>
  )
}

/**
 * Single Global Media Preview Card used by BOTH MediaGallery and Global Downloads.
 * Automatically renders DaVinci hover-scrub video, adaptive-ratio image, inline audio audition, or file badge.
 */
export default function MediaPreviewCard({
  item,
  selected = false,
  dragging = false,
  activeAuditionKey = '',
  onAuditionStart,
  topRightActions = null,
  alwaysShowActions = false,
  footerMeta = null,
  onSelect,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  if (item.kind === 'video') {
    return (
      <VideoPreviewCard
        item={item}
        selected={selected}
        dragging={dragging}
        topRightActions={topRightActions}
        alwaysShowActions={alwaysShowActions}
        footerMeta={footerMeta}
        onSelect={onSelect}
        onRename={onRename}
        onDelete={onDelete}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      />
    )
  }

  if (item.kind === 'image') {
    return (
      <ImagePreviewCard
        item={item}
        selected={selected}
        dragging={dragging}
        topRightActions={topRightActions}
        alwaysShowActions={alwaysShowActions}
        footerMeta={footerMeta}
        onSelect={onSelect}
        onRename={onRename}
        onDelete={onDelete}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      />
    )
  }

  if (item.kind === 'audio') {
    return (
      <AudioPreviewCard
        item={item}
        selected={selected}
        dragging={dragging}
        activeAuditionKey={activeAuditionKey}
        onAuditionStart={onAuditionStart}
        topRightActions={topRightActions}
        alwaysShowActions={alwaysShowActions}
        footerMeta={footerMeta}
        onSelect={onSelect}
        onRename={onRename}
        onDelete={onDelete}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      />
    )
  }

  return (
    <MediaCard
      item={item}
      ratio={1.15}
      selected={selected}
      dragging={dragging}
      footerMeta={footerMeta}
      topRightActions={topRightActions}
      alwaysShowActions={alwaysShowActions}
      stageClassName="bg-input flex flex-col items-center justify-center gap-1.5 p-2"
      onClick={() => onSelect && onSelect(item)}
      onRename={onRename ? (e) => onRename(e, item) : undefined}
      onDelete={onDelete ? (e) => onDelete(e, item) : undefined}
      onDragStart={onDragStart ? (e) => onDragStart(e, item) : undefined}
      onDragEnd={onDragEnd}
    >
      <MediaKindIcon kind={item.kind} className="w-6 h-6 shrink-0" />
      <span className="text-[9px] font-mono uppercase text-ink-muted">
        {item.name.includes('.') ? `.${item.name.split('.').pop()}` : item.kind}
      </span>
    </MediaCard>
  )
}
