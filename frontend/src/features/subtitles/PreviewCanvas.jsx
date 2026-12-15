import { useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { rawFileUrl, videoStreamUrl } from '../../api/client.js'
import { Badge, IconButton } from '../../components/ui'

function formatClock(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00.0'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  const t = Math.floor((sec % 1) * 10)
  return `${m}:${String(s).padStart(2, '0')}.${t}`
}

function alignmentStyles(alignment = 2) {
  // ASS numpad alignment 1..9 -> CSS transform anchor + textAlign
  const col = (alignment - 1) % 3 // 0=left, 1=center, 2=right
  const row = Math.floor((alignment - 1) / 3) // 0=bottom, 1=middle, 2=top
  const tx = col === 0 ? '0%' : col === 1 ? '-50%' : '-100%'
  const ty = row === 0 ? '-100%' : row === 1 ? '-50%' : '0%'
  const textAlign = col === 0 ? 'left' : col === 1 ? 'center' : 'right'
  return { transform: `translate(${tx}, ${ty})`, textAlign }
}

export default function PreviewCanvas({
  draft,
  sourceItem,
  currentTime,
  onTimeChange,
  seekTarget,
}) {
  const stageRef = useRef(null)
  const mediaRef = useRef(null)
  const [stageWidth, setStageWidth] = useState(480)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [duration, setDuration] = useState(Number(draft?.duration || 0))

  const isVideo = sourceItem?.kind === 'video'
  const mediaSrc = sourceItem
    ? isVideo
      ? videoStreamUrl(sourceItem)
      : rawFileUrl(sourceItem)
    : draft?.source_path
    ? rawFileUrl(draft.source_path)
    : ''

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const update = () => setStageWidth(el.clientWidth || 480)
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    if (draft?.duration && Number(draft.duration) > 0) {
      setDuration(Number(draft.duration))
    }
  }, [draft?.duration])

  useEffect(() => {
    const el = mediaRef.current
    if (!el || seekTarget == null || !Number.isFinite(seekTarget.time)) return
    el.currentTime = Math.max(0, seekTarget.time)
    onTimeChange(seekTarget.time)
  }, [seekTarget, onTimeChange])

  const togglePlay = () => {
    const el = mediaRef.current
    if (!el) return
    if (el.paused) {
      el.play().catch(() => {})
    } else {
      el.pause()
    }
  }

  const toggleMute = () => {
    const el = mediaRef.current
    const next = !muted
    setMuted(next)
    if (el) el.muted = next
  }

  const handleScrub = (e) => {
    const val = parseFloat(e.target.value)
    onTimeChange(val)
    if (mediaRef.current && Number.isFinite(val)) {
      mediaRef.current.currentTime = val
    }
  }

  const canvasW = Number(draft?.canvas_width || 1920)
  const canvasH = Number(draft?.canvas_height || 1080)
  const isVertical = canvasH > canvasW
  const scale = stageWidth / canvasW

  const style = draft?.style || {}
  const activeSegment = useMemo(() => {
    const segs = draft?.segments || []
    return (
      segs.find((s) => currentTime >= Number(s.start) && currentTime <= Number(s.end)) ||
      (currentTime === 0 && segs.length > 0 ? segs[0] : null)
    )
  }, [draft?.segments, currentTime])

  const scaledFontPx = Math.max(10, Math.round(Number(style.font_size || 58) * scale))
  const scaledStrokePx = Math.max(0, Number(style.outline_width || 3) * scale)
  const anchor = alignmentStyles(style.alignment || 2)
  const outlineColor = style.outline_color || '#000000'

  const textShadow =
    scaledStrokePx > 0
      ? [
          `${scaledStrokePx}px ${scaledStrokePx}px 0 ${outlineColor}`,
          `${-scaledStrokePx}px ${scaledStrokePx}px 0 ${outlineColor}`,
          `${scaledStrokePx}px ${-scaledStrokePx}px 0 ${outlineColor}`,
          `${-scaledStrokePx}px ${-scaledStrokePx}px 0 ${outlineColor}`,
          `0 ${Math.max(1, scaledStrokePx)}px ${Math.max(2, scaledStrokePx * 2)}px rgba(0,0,0,0.65)`,
        ].join(', ')
      : 'none'

  return (
    <div className="rounded-[var(--radius-sm)] border border-line-subtle bg-stage overflow-hidden flex flex-col">
      {/* Proportional 16:9 or 9:16 WYSIWYG Canvas Stage */}
      <div className="relative w-full flex items-center justify-center bg-stage p-1.5">
        <div
          ref={stageRef}
          onClick={togglePlay}
          style={{
            aspectRatio: `${canvasW} / ${canvasH}`,
            maxHeight: isVertical ? '250px' : '220px',
          }}
          className="relative w-full overflow-hidden rounded-[var(--radius-xs)] bg-stage border border-line-subtle cursor-pointer select-none flex items-center justify-center"
        >
          {isVideo && mediaSrc ? (
            <video
              ref={mediaRef}
              src={mediaSrc}
              muted={muted}
              playsInline
              preload="metadata"
              onLoadedMetadata={(e) => {
                if (Number.isFinite(e.currentTarget.duration)) {
                  setDuration(e.currentTarget.duration)
                }
              }}
              onTimeUpdate={(e) => onTimeChange(e.currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              className="w-full h-full object-contain block"
            />
          ) : (
            <>
              {/* Subtle transparent-checker feel for voice-only Alpha .mov preview */}
              <div
                className="w-full h-full flex items-center justify-center"
                style={{
                  backgroundImage:
                    'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)',
                  backgroundSize: '14px 14px',
                }}
              >
                {!activeSegment && (
                  <span className="text-[11px] text-stage-ink-muted">
                    Transparent Alpha Overlay ({canvasW}×{canvasH})
                  </span>
                )}
              </div>
              {mediaSrc && (
                <audio
                  ref={mediaRef}
                  src={mediaSrc}
                  muted={muted}
                  preload="metadata"
                  onLoadedMetadata={(e) => {
                    if (Number.isFinite(e.currentTarget.duration)) {
                      setDuration(e.currentTarget.duration)
                    }
                  }}
                  onTimeUpdate={(e) => onTimeChange(e.currentTarget.currentTime)}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={() => setPlaying(false)}
                  className="hidden"
                />
              )}
            </>
          )}

          {/* Resolution Badge */}
          <div className="absolute top-1.5 left-1.5 pointer-events-none">
            <Badge tone="neutral" mono size="xxs" style={{ backgroundColor: 'var(--bg-overlay)' }}>
              {canvasW}×{canvasH} · {style.animation_type || 'popup'}
            </Badge>
          </div>

          {/* Live Synced WYSIWYG Subtitle Overlay */}
          {activeSegment && (
            <div
              style={{
                position: 'absolute',
                left: `${Math.round(Number(style.pos_x ?? 0.5) * 1000) / 10}%`,
                top: `${Math.round(Number(style.pos_y ?? 0.84) * 1000) / 10}%`,
                maxWidth: '90%',
                fontFamily: style.font_family || 'Arial, sans-serif',
                fontSize: `${scaledFontPx}px`,
                lineHeight: 1.2,
                fontWeight: 700,
                color: style.primary_color || '#FFFFFF',
                textShadow,
                pointerEvents: 'none',
                ...anchor,
              }}
            >
              {activeSegment.words?.length > 0 ? (
                <span className="inline-flex flex-wrap justify-center gap-x-[0.26em] gap-y-[0.08em]">
                  {activeSegment.words.map((w, idx) => {
                    const isSpoken =
                      playing &&
                      currentTime >= Number(w.start) &&
                      currentTime <= Number(w.end) + 0.04
                    const isMarker =
                      Boolean(w.marker) || (style.animation_type === 'marker' && isSpoken)
                    const isHighlight =
                      Boolean(w.highlight) ||
                      ((style.animation_type === 'popup' || style.animation_type === 'bounce') &&
                        isSpoken)

                    return (
                      <span
                        key={`${activeSegment.id}-${idx}`}
                        style={{
                          color: isMarker
                            ? style.primary_color || '#FFFFFF'
                            : isHighlight
                            ? style.highlight_color || '#FACC15'
                            : style.primary_color || '#FFFFFF',
                          backgroundColor: isMarker
                            ? style.highlight_color || '#EF4444'
                            : 'transparent',
                          padding: isMarker ? '0.02em 0.18em' : 0,
                          borderRadius: isMarker ? '0.14em' : 0,
                          transform:
                            isSpoken && style.animation_type === 'bounce'
                              ? 'scale(1.08)'
                              : 'none',
                          display: 'inline-block',
                          transition: 'transform 80ms ease-out',
                        }}
                      >
                        {w.text}
                      </span>
                    )
                  })}
                </span>
              ) : (
                <span>{activeSegment.text}</span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Compact Scrubber Transport Strip */}
      <div className="px-2.5 py-1.5 bg-surface border-t border-line-subtle flex items-center gap-2">
        <IconButton
          variant={playing ? 'primary' : 'secondary'}
          size="xs"
          onClick={togglePlay}
          disabled={!mediaSrc}
          title={playing ? 'Pause preview' : 'Play synced preview'}
        >
          {playing ? (
            <Pause className="w-3 h-3 fill-current" />
          ) : (
            <Play className="w-3 h-3 fill-current" />
          )}
        </IconButton>

        <input
          type="range"
          min="0"
          max={duration > 0 ? duration : 1}
          step="0.05"
          value={Math.min(currentTime, duration > 0 ? duration : 1)}
          onChange={handleScrub}
          className="flex-1 min-w-0 h-1 studio-range"
          aria-label="Subtitle preview timeline"
        />

        <span className="text-[10px] font-mono text-ink-muted shrink-0">
          {formatClock(currentTime)} / {formatClock(duration)}
        </span>

        <IconButton
          variant="ghost"
          size="xs"
          onClick={toggleMute}
          title={muted ? 'Unmute' : 'Mute'}
        >
          {muted ? <VolumeX className="w-3 h-3 text-danger" /> : <Volume2 className="w-3 h-3" />}
        </IconButton>
      </div>
    </div>
  )
}
