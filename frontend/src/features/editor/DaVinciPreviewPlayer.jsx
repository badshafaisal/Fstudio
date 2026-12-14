import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FileAudio,
  Film,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { formatBytes, isProxyVideo, videoStreamUrl } from '../../api/client.js'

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
  }, [file?.path])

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

  const toggleMute = () => {
    const v = videoRef.current
    if (!v) return
    const nextMuted = !muted
    userMutedRef.current = nextMuted
    v.muted = nextMuted
    setMuted(nextMuted)
    if (!nextMuted && volumeRef.current <= 0.01) {
      volumeRef.current = 0.85
      v.volume = 0.85
      setVolume(0.85)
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

  return (
    <div
      ref={stageRef}
      className={`${
        embedded
          ? 'flex-1 min-h-0 flex flex-col bg-zinc-950 overflow-hidden'
          : 'rounded-[3px] border border-zinc-800 bg-zinc-950 overflow-hidden flex flex-col'
      }`}
    >
      {/* Monitor Header Strip */}
      {!embedded && (
        <div className="px-3 py-2 border-b border-zinc-800/90 bg-zinc-900/70 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="text-xs font-medium text-zinc-100 truncate" title={file.path}>
              {file.name}
            </span>
            {proxyBadge && (
              <span className="px-1.5 py-0.5 rounded-[2px] border border-purple-800/80 bg-purple-950/50 text-[10px] text-purple-300 shrink-0">
                MP4 Proxy
              </span>
            )}
            <span className="hidden sm:inline text-[11px] text-zinc-500 shrink-0">
              {formatBytes(file.size)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setHoverPlayEnabled((p) => !p)}
              title="Toggle DaVinci hover-to-play preview"
              className={`px-2 py-0.5 rounded-[2px] border text-[10px] cursor-pointer ${
                hoverPlayEnabled
                  ? 'border-emerald-700/70 bg-emerald-950/50 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-500'
              }`}
            >
              Hover Play {hoverPlayEnabled ? 'ON' : 'OFF'}
            </button>

            {onSendToTool && (
              <>
                <button
                  type="button"
                  onClick={() => onSendToTool('video_to_audio', file)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
                >
                  <FileAudio className="w-3 h-3 text-amber-400" />
                  <span className="hidden sm:inline">Extract Audio</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendToTool('subtitles', file)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
                >
                  <Subtitles className="w-3 h-3 text-emerald-400" />
                  <span className="hidden sm:inline">Subtitles</span>
                </button>
              </>
            )}

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                title="Close monitor"
                className="p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Video Stage */}
      <div
        onMouseEnter={handleStageMouseEnter}
        onMouseLeave={handleStageMouseLeave}
        onClick={togglePlay}
        className={`relative bg-black flex items-center justify-center cursor-pointer select-none group ${
          embedded
            ? maximized
              ? 'flex-1 min-h-0'
              : 'h-[320px] sm:h-[360px]'
            : 'h-[280px] sm:h-[340px]'
        }`}
      >
        {!error ? (
          <video
            key={file.path}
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
              // Auto-play with sound immediately when opened from a gallery click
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
            <p className="text-xs text-zinc-300">Could not load browser preview for this clip.</p>
            <p className="text-[11px] text-zinc-500 font-mono">{file.path}</p>
          </div>
        )}

        {loading && !error && (
          <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center gap-2 pointer-events-none">
            <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
            <span className="text-[11px] text-zinc-300">
              {proxyBadge ? 'Preparing MP4 proxy preview...' : 'Loading video...'}
            </span>
          </div>
        )}

        {/* Center Play Overlay when Paused */}
        {!playing && !loading && !error && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-12 h-12 rounded-full bg-zinc-950/80 border border-zinc-700/80 flex items-center justify-center shadow-lg group-hover:scale-105 transition-transform">
              <Play className="w-5 h-5 text-emerald-400 fill-emerald-400 ml-0.5" />
            </div>
          </div>
        )}

        {/* Live Timecode Overlay (DaVinci Resolve Style) */}
        {!error && (
          <div className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-[2px] bg-black/75 border border-zinc-800/80 font-mono text-[11px] text-zinc-200 pointer-events-none">
            {formatTimecode(currentTime)}{' '}
            <span className="text-zinc-500">/ {formatTimecode(duration)}</span>
          </div>
        )}
      </div>

      {/* DaVinci-Style Scrubber + Transport Controls */}
      <div className="px-3 py-2 bg-zinc-900/90 border-t border-zinc-800 space-y-2">
        {/* Timeline Scrubber */}
        <div
          ref={trackRef}
          onClick={handleSeekClick}
          onMouseMove={handleTrackMouseMove}
          onMouseLeave={() => setHoverTime(null)}
          className="relative h-3 flex items-center cursor-pointer group/track"
        >
          <div className="w-full h-1 rounded-[1px] bg-zinc-800 overflow-hidden relative">
            <div
              className="h-full bg-emerald-400"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Playhead thumb */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-zinc-950 shadow pointer-events-none"
            style={{ left: `${progressPct}%` }}
          />

          {/* Hover time preview */}
          {hoverTime !== null && (
            <div
              className="absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded-[2px] bg-zinc-950 border border-zinc-700 font-mono text-[10px] text-zinc-200 pointer-events-none"
              style={{ left: `${hoverPct}%` }}
            >
              {formatTimecode(hoverTime)}
            </div>
          )}
        </div>

        {/* Transport Bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => seekBy(-5)}
              title="Back 5s"
              className="p-1.5 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 text-zinc-300 cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              title={playing ? 'Pause' : 'Play'}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[2px] border border-emerald-600/70 bg-emerald-600/20 hover:bg-emerald-600/30 text-xs font-medium text-emerald-300 cursor-pointer"
            >
              {playing ? (
                <>
                  <Pause className="w-3.5 h-3.5 fill-emerald-300" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-emerald-300" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => seekBy(5)}
              title="Forward 5s"
              className="p-1.5 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 text-zinc-300 cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>

            <span className="ml-1 font-mono text-[11px] text-zinc-400">
              {formatTimecode(currentTime)} / {formatTimecode(duration)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {embedded && (
              <button
                type="button"
                onClick={() => setHoverPlayEnabled((p) => !p)}
                title="Toggle hover-to-play preview"
                className={`px-1.5 py-1 rounded-[2px] border text-[10px] cursor-pointer ${
                  hoverPlayEnabled
                    ? 'border-emerald-700/70 bg-emerald-950/50 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-500'
                }`}
              >
                Hover {hoverPlayEnabled ? 'ON' : 'OFF'}
              </button>
            )}

            <button
              type="button"
              onClick={cycleSpeed}
              title="Playback speed"
              className="px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 text-[11px] font-mono text-zinc-300 cursor-pointer"
            >
              {speed}x
            </button>

            <button
              type="button"
              onClick={() => setLoop((l) => !l)}
              title="Toggle loop"
              className={`p-1.5 rounded-[2px] border cursor-pointer ${
                loop
                  ? 'border-emerald-700 bg-emerald-950/60 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMute}
                title={muted ? 'Unmute' : 'Mute'}
                className={`p-1 cursor-pointer ${
                  muted ? 'text-red-400 hover:text-red-300' : 'text-zinc-300 hover:text-white'
                }`}
              >
                {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={muted ? 0 : volume}
                onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                className="w-16 accent-emerald-400 cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={toggleFullscreen}
              title="Fullscreen"
              className="p-1.5 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
