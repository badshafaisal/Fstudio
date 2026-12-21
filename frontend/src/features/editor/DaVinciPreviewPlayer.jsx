import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Film,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { formatBytes, isProxyVideo, videoStreamUrl } from '../../api/client.js'
import { getModuleIcon } from '../../core/iconMap.js'
import { Badge, Button, IconButton } from '../../components/ui'

function formatTimecode(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '00:00'
  const mins = Math.floor(sec / 60)
  const secs = Math.floor(sec % 60)
  const tenths = Math.floor((sec % 1) * 10)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`
}

const SPEEDS = [0.5, 1, 1.5, 2]

export default function DaVinciPreviewPlayer({
  file,
  onClose,
  onSendToTool,
  quickActions = [],
  embedded = false,
  maximized = false,
}) {
  const videoRef = useRef(null)
  const stageRef = useRef(null)
  const trackRef = useRef(null)

  const [playing, setPlaying] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [muted, setMuted] = useState(false)
  const [volume, setVolume] = useState(0.9)
  const [loop, setLoop] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [hoverPlayEnabled, setHoverPlayEnabled] = useState(false)
  const [hoverTime, setHoverTime] = useState(null)
  const [hoverPct, setHoverPct] = useState(0)
  const manualPlayRef = useRef(false)
  const userMutedRef = useRef(false)
  const volumeRef = useRef(0.9)

  const srcUrl = videoStreamUrl(file)
  const proxyBadge = isProxyVideo(file)

  useEffect(() => {
    setPlaying(false)
    setLoading(true)
    setError(false)
    setCurrentTime(0)
    setDuration(0)
    manualPlayRef.current = false
  }, [file?.source, file?.path])

  const playWithAudioPreference = useCallback(async (isManual = false) => {
    const v = videoRef.current
    if (!v) return
    v.volume = volumeRef.current
    v.muted = userMutedRef.current
    setMuted(userMutedRef.current)
    if (isManual) manualPlayRef.current = true
    try {
      await v.play()
    } catch {
      // Browser autoplay policy blocked unmuted playback before interaction; fallback once without locking userMutedRef
      if (!isManual && !v.muted) {
        v.muted = true
        setMuted(true)
        v.play().catch(() => {})
      }
    }
  }, [])

  const togglePlay = useCallback(() => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) {
      playWithAudioPreference(true)
    } else {
      manualPlayRef.current = false
      v.pause()
    }
  }, [playWithAudioPreference])

  const seekBy = useCallback((delta) => {
    const v = videoRef.current
    if (!v || !Number.isFinite(v.duration)) return
    v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + delta))
  }, [])

  const toggleMute = useCallback(() => {
    const v = videoRef.current
    if (!v) return
    const nextMuted = !userMutedRef.current
    userMutedRef.current = nextMuted
    v.muted = nextMuted
    setMuted(nextMuted)
    if (!nextMuted && volumeRef.current <= 0.01) {
      volumeRef.current = 0.85
      v.volume = 0.85
      setVolume(0.85)
    }
  }, [])

  // CapCut / Pro Editor keyboard transport shortcuts (Space, Left/Right, M)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.code === 'Space') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        seekBy(-5)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        seekBy(5)
      } else if (e.key === 'm' || e.key === 'M') {
        toggleMute()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [togglePlay, seekBy, toggleMute])

  const handleStageMouseEnter = () => {
    const v = videoRef.current
    if (!v || !hoverPlayEnabled || manualPlayRef.current || error) return
    if (v.paused) {
      playWithAudioPreference(false)
    }
  }

  const handleStageMouseLeave = () => {
    const v = videoRef.current
    if (!v || !hoverPlayEnabled || manualPlayRef.current) return
    if (!v.paused) {
      v.pause()
    }
  }

  const handleSeekClick = (e) => {
    const v = videoRef.current
    const track = trackRef.current
    if (!v || !track || !duration) return
    const rect = track.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    v.currentTime = ratio * duration
  }

  const handleTrackMouseMove = (e) => {
    const track = trackRef.current
    if (!track || !duration) return
    const rect = track.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    setHoverPct(ratio * 100)
    setHoverTime(ratio * duration)
  }

  const handleVolumeChange = (nextVol) => {
    const v = videoRef.current
    const clamped = Math.max(0, Math.min(1, nextVol))
    volumeRef.current = clamped
    setVolume(clamped)
    const isMuted = clamped <= 0.01
    userMutedRef.current = isMuted
    setMuted(isMuted)
    if (v) {
      v.volume = clamped
      v.muted = isMuted
    }
  }

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(speed)
    const next = SPEEDS[(idx + 1) % SPEEDS.length]
    setSpeed(next)
    if (videoRef.current) videoRef.current.playbackRate = next
  }

  const toggleFullscreen = () => {
    const el = stageRef.current
    if (!el) return
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {})
    } else {
      el.requestFullscreen?.().catch(() => {})
    }
  }

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0

  useEffect(() => {
    const el = videoRef.current
    if (el && srcUrl && el.getAttribute('src') !== srcUrl) {
      el.setAttribute('src', srcUrl)
      el.load()
    }
    return () => {
      if (!el) return
      try {
        el.pause()
        el.removeAttribute('src')
        el.load()
      } catch {
        // Ignore cleanup errors
      }
    }
  }, [srcUrl])

  return (
    <div
      ref={stageRef}
      className={
        embedded
          ? 'flex-1 min-h-0 flex flex-col bg-canvas overflow-hidden'
          : 'rounded-[var(--radius-md)] border border-line-subtle bg-canvas overflow-hidden flex flex-col'
      }
    >
      {/* Monitor Header Strip (standalone mode) */}
      {!embedded && (
        <div className="px-3.5 py-2.5 border-b border-line-subtle bg-panel flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Film className="w-3.5 h-3.5 text-info shrink-0" />
            <span className="text-xs font-medium text-ink truncate" title={file.path}>
              {file.name}
            </span>
            {proxyBadge && (
              <Badge tone="purple" size="xs" className="shrink-0">
                MP4 Proxy
              </Badge>
            )}
            <span className="hidden sm:inline text-[11px] text-ink-muted shrink-0">
              {formatBytes(file.size)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              variant={hoverPlayEnabled ? 'primary' : 'ghost'}
              size="xs"
              onClick={() => setHoverPlayEnabled((p) => !p)}
              title="Toggle hover-to-play preview"
            >
              Hover Play {hoverPlayEnabled ? 'ON' : 'OFF'}
            </Button>

            {onSendToTool &&
              quickActions.map((act) => {
                const Icon = getModuleIcon(act.icon || act.module?.icon)
                return (
                  <Button
                    key={`${act.moduleId}:${act.id}`}
                    variant="secondary"
                    size="xs"
                    icon={Icon}
                    iconClassName={`w-3 h-3 ${act.module?.accent || 'text-accent'}`}
                    onClick={() => onSendToTool(act.target_tool || act.moduleId, file)}
                  >
                    <span className="hidden sm:inline">{act.label}</span>
                  </Button>
                )
              })}

            {onClose && (
              <IconButton variant="ghost" size="xs" onClick={onClose} title="Close monitor">
                <X className="w-3.5 h-3.5" />
              </IconButton>
            )}
          </div>
        </div>
      )}

      {/* Cinema Video Stage */}
      <div
        onMouseEnter={handleStageMouseEnter}
        onMouseLeave={handleStageMouseLeave}
        onClick={togglePlay}
        className={`relative bg-stage flex items-center justify-center cursor-pointer select-none group ${
          embedded
            ? maximized
              ? 'flex-1 min-h-0'
              : 'h-[320px] sm:h-[360px]'
            : 'h-[280px] sm:h-[340px]'
        }`}
      >
        {!error ? (
          <video
            key={`${file.source || 'project'}:${file.path}`}
            ref={videoRef}
            src={srcUrl}
            loop={loop}
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              setDuration(v.duration || 0)
              v.volume = volumeRef.current
              v.muted = userMutedRef.current
              v.playbackRate = speed
              setLoading(false)
              if (embedded) {
                playWithAudioPreference(true)
              }
            }}
            onCanPlay={() => setLoading(false)}
            onWaiting={() => setLoading(true)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onError={() => {
              setLoading(false)
              setError(true)
            }}
            className="w-full h-full object-contain"
          />
        ) : (
          <div className="text-center px-4 space-y-1.5">
            <p className="text-xs text-stage-ink">Could not load browser preview for this clip.</p>
            <p className="text-[11px] text-stage-ink-muted font-mono">{file.path}</p>
          </div>
        )}

        {loading && !error && (
          <div className="absolute inset-0 bg-stage/60 flex flex-col items-center justify-center gap-2 pointer-events-none">
            <Loader2 className="w-5 h-5 text-accent animate-spin" />
            <span className="text-[11px] text-stage-ink">
              {proxyBadge ? 'Preparing MP4 proxy preview...' : 'Loading video...'}
            </span>
          </div>
        )}

        {!playing && !loading && !error && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div
              className="w-12 h-12 rounded-full studio-overlay-pill flex items-center justify-center group-hover:scale-105 transition-transform"
              style={{ boxShadow: 'var(--shadow-md)' }}
            >
              <Play className="w-5 h-5 text-accent fill-current ml-0.5" />
            </div>
          </div>
        )}

        {!error && (
          <div className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full studio-overlay-pill font-mono text-[11px] pointer-events-none">
            {formatTimecode(currentTime)}{' '}
            <span className="text-ink-muted">/ {formatTimecode(duration)}</span>
          </div>
        )}
      </div>

      {/* CapCut-Style Minimal Scrubber + Transport Controls */}
      <div className="px-3.5 py-2.5 bg-surface border-t border-line-subtle space-y-2 shrink-0">
        {/* Pill Timeline Scrubber */}
        <div
          ref={trackRef}
          onClick={handleSeekClick}
          onMouseMove={handleTrackMouseMove}
          onMouseLeave={() => setHoverTime(null)}
          className="relative h-3.5 flex items-center cursor-pointer group/track"
        >
          <div className="w-full h-1 group-hover/track:h-1.5 transition-all rounded-full bg-elevated overflow-hidden relative">
            <div
              className="h-full rounded-full bg-accent-solid"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-accent border-2 border-surface transition-transform group-hover/track:scale-125 pointer-events-none"
            style={{ left: `${progressPct}%`, boxShadow: 'var(--shadow-sm)' }}
          />

          {hoverTime !== null && (
            <div
              className="absolute -top-6 -translate-x-1/2 px-2 py-0.5 rounded-full studio-overlay-pill font-mono text-[10px] pointer-events-none"
              style={{ left: `${hoverPct}%` }}
            >
              {formatTimecode(hoverTime)}
            </div>
          )}
        </div>

        {/* Clean Borderless Transport Bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <IconButton variant="ghost" size="sm" onClick={() => seekBy(-5)} title="Back 5s (←)">
              <SkipBack className="w-3.5 h-3.5" />
            </IconButton>

            <Button
              variant="primary"
              size="sm"
              onClick={togglePlay}
              title={playing ? 'Pause (Space)' : 'Play (Space)'}
              className="rounded-full px-3.5"
            >
              {playing ? (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play</span>
                </>
              )}
            </Button>

            <IconButton variant="ghost" size="sm" onClick={() => seekBy(5)} title="Forward 5s (→)">
              <SkipForward className="w-3.5 h-3.5" />
            </IconButton>

            <span className="ml-1.5 font-mono text-[11px] text-ink-muted">
              {formatTimecode(currentTime)} / {formatTimecode(duration)}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {embedded && (
              <Button
                variant={hoverPlayEnabled ? 'primary' : 'ghost'}
                size="xs"
                onClick={() => setHoverPlayEnabled((p) => !p)}
                title="Toggle hover-to-play preview"
              >
                Hover {hoverPlayEnabled ? 'ON' : 'OFF'}
              </Button>
            )}

            <Button
              variant="ghost"
              size="xs"
              onClick={cycleSpeed}
              title="Playback speed"
              className="font-mono"
            >
              {speed}x
            </Button>

            <IconButton
              variant="ghost"
              size="sm"
              active={loop}
              onClick={() => setLoop((l) => !l)}
              title="Toggle loop"
            >
              <Repeat className="w-3.5 h-3.5" />
            </IconButton>

            <div className="flex items-center gap-1.5 px-1">
              <IconButton
                variant="ghost"
                size="xs"
                onClick={toggleMute}
                title={muted ? 'Unmute (M)' : 'Mute (M)'}
                className={muted ? 'text-danger' : ''}
              >
                {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </IconButton>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={muted ? 0 : volume}
                onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                className="w-16 studio-range"
              />
            </div>

            <IconButton variant="ghost" size="sm" onClick={toggleFullscreen} title="Fullscreen">
              <Maximize2 className="w-3.5 h-3.5" />
            </IconButton>
          </div>
        </div>
      </div>
    </div>
  )
}
