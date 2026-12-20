import { useEffect, useRef, useState } from 'react'
import { Film, Pause, Play } from 'lucide-react'
import { API_URL, isProxyVideo, mediaThumbUrl, rawFileUrl, videoStreamUrl } from '../../api/client.js'
import Badge from './Badge.jsx'
import Button from './Button.jsx'
import MediaCard from './MediaCard.jsx'
import MediaKindIcon from './MediaKindIcon.jsx'

const WIDE_RATIO = 16 / 9
const HOVER_MOUNT_DELAY_MS = 180

/** Explicitly tear down a Chromium WebMediaPlayer pipeline so threads & GPU frames free immediately. */
function releaseMediaElement(el) {
  if (!el) return
  try {
    el.pause()
    el.removeAttribute('src')
    el.load()
  } catch {
    // Ignore cleanup errors during unmount
  }
}

function VideoPreviewCard({
  item,
  selected,
  dragging,
  topRightActions,
  alwaysShowActions,
  footerMeta,
  onSelect,
  onMove,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const videoRef = useRef(null)
  const hoverTimerRef = useRef(null)
  const [hovering, setHovering] = useState(false)
  const [videoMounted, setVideoMounted] = useState(false)
  const [videoReady, setVideoReady] = useState(false)
  const [videoFailed, setVideoFailed] = useState(false)
  const [scrubPct, setScrubPct] = useState(0)
  const [thumbFailed, setThumbFailed] = useState(false)
  const [aspectRatio, setAspectRatio] = useState(WIDE_RATIO)

  const thumbUrl = mediaThumbUrl(item)
  const streamUrl = videoStreamUrl(item)
  const proxyVideo = isProxyVideo(item)
  const ext = item.name.includes('.') ? item.name.split('.').pop().toUpperCase() : 'VID'
  const isVertical = aspectRatio < 0.85

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current)
      releaseMediaElement(videoRef.current)
    }
  }, [])

  const handleMouseEnter = () => {
    setHovering(true)
    if (videoFailed) return
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current)
    hoverTimerRef.current = window.setTimeout(() => {
      setVideoMounted(true)
    }, HOVER_MOUNT_DELAY_MS)
  }

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    setScrubPct(ratio * 100)
    const v = videoRef.current
    if (v && Number.isFinite(v.duration) && v.duration > 0) {
      v.currentTime = ratio * v.duration
    }
  }

  const handleMouseLeave = () => {
    setHovering(false)
    setScrubPct(0)
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
    releaseMediaElement(videoRef.current)
    setVideoReady(false)
    setVideoMounted(false)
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
      onMove={onMove ? (e) => onMove(e, item) : undefined}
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
      {/* Lightweight JPEG poster thumbnail at rest (zero <video> decoders until hover!) */}
      {!thumbFailed ? (
        <img
          src={thumbUrl}
          alt={item.name}
          loading="lazy"
          decoding="async"
          onLoad={(e) => {
            const nw = e.currentTarget.naturalWidth
            const nh = e.currentTarget.naturalHeight
            if (nw > 0 && nh > 0) setAspectRatio(nw / nh)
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

      {/* Single on-demand <video> mounted ONLY while actively hovering this card */}
      {videoMounted && !videoFailed && (
        <video
          ref={videoRef}
          src={streamUrl}
          muted
          loop
          autoPlay
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            const vw = e.currentTarget.videoWidth
            const vh = e.currentTarget.videoHeight
            if (vw > 0 && vh > 0) setAspectRatio(vw / vh)
          }}
          onCanPlay={() => setVideoReady(true)}
          onError={() => {
            releaseMediaElement(videoRef.current)
            setVideoFailed(true)
            setVideoMounted(false)
          }}
          className={`absolute inset-0 w-full h-full object-cover block transition-opacity duration-150 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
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
  onMove,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const [aspectRatio, setAspectRatio] = useState(1.2)
  const [useRawFallback, setUseRawFallback] = useState(false)
  const isVertical = aspectRatio < 0.85
  const imgSrc = useRawFallback ? rawFileUrl(item) : mediaThumbUrl(item)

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
      onMove={onMove ? (e) => onMove(e, item) : undefined}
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
        src={imgSrc}
        alt={item.name}
        loading="lazy"
        decoding="async"
        onLoad={(e) => {
          const nw = e.currentTarget.naturalWidth
          const nh = e.currentTarget.naturalHeight
          if (nw > 0 && nh > 0) setAspectRatio(nw / nh)
        }}
        onError={() => {
          if (!useRawFallback) setUseRawFallback(true)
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
  onMove,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const audioRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const auditionKey = `${item.source || 'project'}:${item.path}`

  useEffect(() => {
    if (playing && activeAuditionKey && activeAuditionKey !== auditionKey) {
      releaseMediaElement(audioRef.current)
      setPlaying(false)
    }
  }, [activeAuditionKey, auditionKey, playing])

  useEffect(() => {
    return () => releaseMediaElement(audioRef.current)
  }, [])

  const togglePlay = (e) => {
    e.stopPropagation()
    if (!playing) {
      onAuditionStart?.(auditionKey)
      setPlaying(true)
    } else {
      releaseMediaElement(audioRef.current)
      setPlaying(false)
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
      onMove={onMove ? (e) => onMove(e, item) : undefined}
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

      {/* Mount <audio> ONLY while actively auditioning — zero idle WebMediaPlayers */}
      {playing && (
        <audio
          ref={audioRef}
          src={rawFileUrl(item)}
          autoPlay
          preload="auto"
          onEnded={() => {
            releaseMediaElement(audioRef.current)
            setPlaying(false)
          }}
          onError={() => {
            releaseMediaElement(audioRef.current)
            setPlaying(false)
          }}
          className="hidden"
        />
      )}
    </MediaCard>
  )
}

const SNIPPET_CACHE = new Map()

function TextPreviewCard({
  item,
  selected,
  dragging,
  topRightActions,
  alwaysShowActions,
  footerMeta,
  onSelect,
  onMove,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
}) {
  const hostRef = useRef(null)
  const cacheKey = `${item.path}:${item.modified || 0}:${item.size || 0}`
  const [lines, setLines] = useState(() => SNIPPET_CACHE.get(cacheKey) || null)
  const ext = item.name.includes('.') ? item.name.split('.').pop().toUpperCase() : 'TXT'
  const isProjectFile = item.source !== 'inbox'

  useEffect(() => {
    if (!isProjectFile || !item.path || SNIPPET_CACHE.has(cacheKey)) return undefined
    const node = hostRef.current
    if (!node) return undefined
    let active = true
    const obs = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        obs.disconnect()
        fetch(`${API_URL}/api/files/snippet?path=${encodeURIComponent(item.path)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!active || !data) return
            const nextLines = Array.isArray(data.lines) ? data.lines : []
            if (SNIPPET_CACHE.size > 400) SNIPPET_CACHE.clear()
            SNIPPET_CACHE.set(cacheKey, nextLines)
            setLines(nextLines)
          })
          .catch(() => {})
      },
      { rootMargin: '120px' }
    )
    obs.observe(node)
    return () => {
      active = false
      obs.disconnect()
    }
  }, [cacheKey, isProjectFile, item.path])

  const hasPreview = Array.isArray(lines) && lines.length > 0

  return (
    <MediaCard
      item={item}
      ratio={1.25}
      selected={selected}
      dragging={dragging}
      footerMeta={footerMeta}
      topRightActions={topRightActions}
      alwaysShowActions={alwaysShowActions}
      stageClassName="bg-input"
      footerIcon={<MediaKindIcon kind={item.kind} className="w-3 h-3 shrink-0" />}
      onClick={() => onSelect && onSelect(item)}
      onMove={onMove ? (e) => onMove(e, item) : undefined}
      onRename={onRename ? (e) => onRename(e, item) : undefined}
      onDelete={onDelete ? (e) => onDelete(e, item) : undefined}
      onDragStart={onDragStart ? (e) => onDragStart(e, item) : undefined}
      onDragEnd={onDragEnd}
      topLeftBadges={
        <Badge tone={item.kind === 'subtitle' ? 'accent' : 'info'} mono size="xxs" style={{ backgroundColor: 'var(--bg-overlay)' }}>
          {ext}
        </Badge>
      }
    >
      <div ref={hostRef} className="w-full h-full relative overflow-hidden">
        {hasPreview ? (
          <div className="w-full h-full px-2.5 pt-7 pb-2 text-[10px] leading-[1.42] text-ink-2 font-sans space-y-0.5 select-none">
            {lines.slice(0, 5).map((ln, idx) => (
              <p
                key={idx}
                className={`truncate ${idx === 0 ? 'font-semibold text-ink' : 'text-ink-2/90'}`}
              >
                {ln}
              </p>
            ))}
            <div
              className="absolute inset-x-0 bottom-0 h-5 pointer-events-none"
              style={{ background: 'linear-gradient(to bottom, transparent, var(--bg-input))' }}
            />
          </div>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-2">
            <MediaKindIcon kind={item.kind} className="w-6 h-6 shrink-0" />
            <span className="text-[9px] font-mono uppercase text-ink-muted">.{ext}</span>
          </div>
        )}
      </div>
    </MediaCard>
  )
}

/**
 * Single Global Media Preview Card used by BOTH MediaGallery and Global Downloads.
 * Uses lightweight cached poster thumbnails at rest and mounts at most one <video>/<audio>
 * pipeline on hover/audition so large projects (100+ videos) never hit Chromium's SIGILL limit.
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
  onMove,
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
        onMove={onMove}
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
        onMove={onMove}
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
        onMove={onMove}
        onRename={onRename}
        onDelete={onDelete}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      />
    )
  }

  if (item.kind === 'text' || item.kind === 'subtitle') {
    return (
      <TextPreviewCard
        item={item}
        selected={selected}
        dragging={dragging}
        topRightActions={topRightActions}
        alwaysShowActions={alwaysShowActions}
        footerMeta={footerMeta}
        onSelect={onSelect}
        onMove={onMove}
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
      onMove={onMove ? (e) => onMove(e, item) : undefined}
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
