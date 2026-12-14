import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  Download,
  Film,
  Globe,
  Image as ImageIcon,
  Loader2,
  Music,
  Shield,
} from 'lucide-react'
import { API_URL } from '../../api/client.js'
import Modal from '../../components/ui/Modal.jsx'
import DownloadQueue from './DownloadQueue.jsx'

const MEDIA_TABS = [
  { id: 'video', label: 'Video', icon: Film, rootFolder: '02_Videos', defaultSub: 'Downloads' },
  { id: 'audio', label: 'Audio', icon: Music, rootFolder: '03_Audio', defaultSub: 'Music' },
  { id: 'image', label: 'Image', icon: ImageIcon, rootFolder: '04_Images_and_Thumbnails', defaultSub: 'Assets' },
]

const VIDEO_FORMATS = [
  { value: 'davinci_dnxhr', label: 'DaVinci .mov (DNxHR)' },
  { value: 'davinci_h264', label: 'DaVinci .mov (H.264)' },
]

const AUDIO_FORMATS = [
  { value: 'audio_wav', label: 'WAV 48kHz PCM' },
  { value: 'audio_mp3', label: 'MP3 High Quality' },
]

const QUALITY_OPTIONS = [
  { value: 'best', label: 'Best' },
  { value: '1080p', label: '1080p' },
  { value: '720p', label: '720p' },
  { value: '480p', label: '480p' },
]

function collectSubfolders(node, prefix = '') {
  if (!node || !node.children) return []
  const list = []
  for (const child of node.children) {
    if (child.type === 'folder') {
      const rel = prefix ? `${prefix}/${child.name}` : child.name
      list.push({ label: rel, path: child.path })
      list.push(...collectSubfolders(child, rel))
    }
  }
  return list
}

export function DownloaderPanel({
  currentProject,
  projects,
  projectsRootName,
  jobs,
  onRefreshJobs,
  compact = false,
  autoFocus = false,
}) {
  const urlInputRef = useRef(null)

  const [mediaType, setMediaType] = useState('video')
  const [selectedProjectPath, setSelectedProjectPath] = useState('')
  const [selectedSubfolderPath, setSelectedSubfolderPath] = useState('')
  const [createSubfolder, setCreateSubfolder] = useState('')

  const [url, setUrl] = useState('')
  const [videoMode, setVideoMode] = useState('davinci_dnxhr')
  const [audioMode, setAudioMode] = useState('audio_wav')
  const [quality, setQuality] = useState('best')
  const [keepOriginal, setKeepOriginal] = useState(false)

  const [proxyOpen, setProxyOpen] = useState(false)
  const [proxyUrl, setProxyUrl] = useState('')
  const [useProxy, setUseProxy] = useState(false)
  const [savingProxy, setSavingProxy] = useState(false)
  const [proxySavedMsg, setProxySavedMsg] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const effectiveProject = useMemo(() => {
    if (currentProject) return currentProject
    if (selectedProjectPath) {
      return projects.find((p) => p.path === selectedProjectPath) || null
    }
    return projects[0] || null
  }, [currentProject, selectedProjectPath, projects])

  const activeTabMeta = useMemo(
    () => MEDIA_TABS.find((t) => t.id === mediaType) || MEDIA_TABS[0],
    [mediaType]
  )

  const scopedSubfolderOptions = useMemo(() => {
    if (!effectiveProject) return []
    const rootName = activeTabMeta.rootFolder
    const defaultSub = activeTabMeta.defaultSub
    const mediaRootPath = `${effectiveProject.path}/${rootName}`
    const defaultPath = `${mediaRootPath}/${defaultSub}`

    const mediaNode = (effectiveProject.children || []).find(
      (c) => c.type === 'folder' && c.name === rootName
    )

    const options = []
    if (mediaNode) {
      for (const s of collectSubfolders(mediaNode)) options.push(s)
      options.push({ label: `${rootName} (Root)`, path: mediaRootPath })
    } else {
      options.push({ label: `${defaultSub}`, path: defaultPath })
      options.push({ label: `${rootName} (Root)`, path: mediaRootPath })
    }

    const defaultIdx = options.findIndex((o) => o.path === defaultPath)
    if (defaultIdx > 0) {
      const [item] = options.splice(defaultIdx, 1)
      options.unshift(item)
    }
    return options
  }, [effectiveProject, activeTabMeta])

  useEffect(() => {
    if (scopedSubfolderOptions.length > 0) {
      setSelectedSubfolderPath(scopedSubfolderOptions[0].path)
    } else {
      setSelectedSubfolderPath('')
    }
  }, [scopedSubfolderOptions])

  const loadSettings = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/downloader/settings`)
      if (!res.ok) return
      const data = await res.json()
      const savedProxy = data.download_proxy || ''
      setProxyUrl(savedProxy)
      setUseProxy(Boolean(savedProxy))
      if (data.default_mode === 'davinci_dnxhr' || data.default_mode === 'davinci_h264') {
        setVideoMode(data.default_mode)
      }
      setKeepOriginal(Boolean(data.keep_original_file))
    } catch {
      // Ignore
    }
  }, [])

  useEffect(() => {
    loadSettings()
    if (autoFocus) setTimeout(() => urlInputRef.current?.focus(), 0)
  }, [loadSettings, autoFocus])

  const handleSaveProxy = async () => {
    setSavingProxy(true)
    setError('')
    setProxySavedMsg('')
    try {
      const res = await fetch(`${API_URL}/api/downloader/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          download_proxy: proxyUrl.trim(),
          default_mode: videoMode,
          keep_original_file: keepOriginal,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to save proxy settings')
      setProxyUrl(data.download_proxy || '')
      setUseProxy(Boolean(data.download_proxy))
      setProxySavedMsg(data.download_proxy ? 'Saved' : 'Cleared')
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingProxy(false)
    }
  }

  const handleStartDownload = async (e) => {
    e.preventDefault()
    const trimmedUrl = url.trim()
    if (!trimmedUrl) {
      setError('Paste a URL first.')
      return
    }
    if (!effectiveProject) {
      setError('Open or create a project first.')
      return
    }

    const mode =
      mediaType === 'video'
        ? videoMode
        : mediaType === 'audio'
        ? audioMode
        : 'image_auto'

    setSubmitting(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/downloader/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmedUrl,
          media_type: mediaType,
          target_folder: selectedSubfolderPath,
          create_subfolder: createSubfolder.trim(),
          mode,
          quality,
          keep_original: mediaType === 'video' ? keepOriginal : false,
          proxy_override: useProxy ? proxyUrl.trim() : '',
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to queue download')

      setUrl('')
      setCreateSubfolder('')
      if (onRefreshJobs) await onRefreshJobs()
      urlInputRef.current?.focus()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const resolvedPreview = [
    projectsRootName || 'StudioOS_Projects',
    selectedSubfolderPath,
    createSubfolder.trim(),
  ]
    .filter(Boolean)
    .join('/')

  // Compact side-by-side layout for top workspace bar (maximizes Media Gallery space below!)
  if (compact) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-stretch">
        {/* Left: Compact 2-Row Download Controls */}
        <form onSubmit={handleStartDownload} className="lg:col-span-8 space-y-1.5">
          {/* Row 1: Type Switch + URL Input + Add to Queue */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
            <div className="inline-flex rounded-[2px] border border-zinc-800 bg-zinc-950 p-0.5 shrink-0">
              {MEDIA_TABS.map((tab) => {
                const Icon = tab.icon
                const active = mediaType === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMediaType(tab.id)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-[2px] text-[11px] font-medium cursor-pointer ${
                      active
                        ? 'bg-emerald-600/25 text-emerald-300'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{tab.label}</span>
                  </button>
                )
              })}
            </div>

            <input
              ref={urlInputRef}
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={
                mediaType === 'image'
                  ? 'Paste image or YouTube URL...'
                  : 'Paste YouTube / video / audio URL...'
              }
              className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
            />

            <button
              type="submit"
              disabled={submitting || !effectiveProject}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] border border-emerald-600/70 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-50 text-xs font-medium text-emerald-300 shrink-0 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>+ Queue</span>
            </button>
          </div>

          {/* Row 2: Scoped Subfolder + Format + Quality + +Sub + Proxy */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <select
              value={selectedSubfolderPath}
              onChange={(e) => setSelectedSubfolderPath(e.target.value)}
              title={`Save to: ${resolvedPreview}/`}
              className="px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-950 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-500"
            >
              {scopedSubfolderOptions.map((opt) => (
                <option key={opt.path} value={opt.path}>
                  📁 {opt.label}
                </option>
              ))}
            </select>

            {mediaType === 'video' && (
              <>
                <select
                  value={videoMode}
                  onChange={(e) => setVideoMode(e.target.value)}
                  className="px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-950 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-500"
                >
                  {VIDEO_FORMATS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value)}
                  className="px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-950 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-500"
                >
                  {QUALITY_OPTIONS.map((q) => (
                    <option key={q.value} value={q.value}>
                      {q.label}
                    </option>
                  ))}
                </select>
              </>
            )}

            {mediaType === 'audio' && (
              <select
                value={audioMode}
                onChange={(e) => setAudioMode(e.target.value)}
                className="px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-950 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-500"
              >
                {AUDIO_FORMATS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}

            <input
              type="text"
              value={createSubfolder}
              onChange={(e) => setCreateSubfolder(e.target.value)}
              placeholder="+subfolder"
              className="w-24 px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-950 text-[11px] font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600"
            />

            {mediaType === 'video' && (
              <label className="inline-flex items-center gap-1 text-zinc-400 cursor-pointer select-none px-1">
                <input
                  type="checkbox"
                  checked={keepOriginal}
                  onChange={(e) => setKeepOriginal(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>Keep .mp4</span>
              </label>
            )}

            <button
              type="button"
              onClick={() => setProxyOpen((p) => !p)}
              className={`ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border text-[11px] cursor-pointer ${
                useProxy && proxyUrl.trim()
                  ? 'border-emerald-800 bg-emerald-950/50 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Globe className="w-3 h-3 text-sky-400" />
              <span>Proxy {useProxy && proxyUrl.trim() ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          {/* Optional Proxy Strip (only opens when clicked) */}
          {proxyOpen && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-800/80">
              <label className="inline-flex items-center gap-1 text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useProxy}
                  onChange={(e) => setUseProxy(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>Use</span>
              </label>
              <input
                type="text"
                value={proxyUrl}
                onChange={(e) => {
                  setProxyUrl(e.target.value)
                  if (e.target.value.trim() && !useProxy) setUseProxy(true)
                }}
                placeholder="http://127.0.0.1:7890 or socks5://user:pass@host:1080"
                className="flex-1 min-w-[180px] px-2 py-1 rounded-[2px] border border-zinc-700 bg-zinc-950 text-[11px] font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={handleSaveProxy}
                disabled={savingProxy}
                className="px-2 py-1 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
              >
                {savingProxy ? '...' : 'Save'}
              </button>
              {proxySavedMsg && (
                <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-400">
                  <Check className="w-3 h-3" />
                  {proxySavedMsg}
                </span>
              )}
            </div>
          )}

          {error && (
            <div className="text-[11px] text-red-400 flex items-center gap-1">
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span className="truncate">{error}</span>
            </div>
          )}
        </form>

        {/* Right: Side-by-Side Compact Background Queue */}
        <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-zinc-800 pt-2 lg:pt-0 lg:pl-2.5">
          <DownloadQueue jobs={jobs} onRefreshJobs={onRefreshJobs} compact />
        </div>
      </div>
    )
  }

  // Full modal layout (triggered from TopHeader Download URL button)
  return (
    <div className="space-y-3.5">
      <form onSubmit={handleStartDownload} className="space-y-3">
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[2px] border border-zinc-800 bg-zinc-950">
          {MEDIA_TABS.map((tab) => {
            const Icon = tab.icon
            const active = mediaType === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMediaType(tab.id)}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-[2px] text-xs font-medium cursor-pointer ${
                  active
                    ? 'bg-emerald-600/20 border border-emerald-600/60 text-emerald-300'
                    : 'border border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.id === 'video' ? 'Video (.mov)' : tab.label}</span>
              </button>
            )
          })}
        </div>

        {!currentProject && projects.length > 0 && (
          <select
            value={effectiveProject?.path || ''}
            onChange={(e) => setSelectedProjectPath(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100"
          >
            {projects.map((p) => (
              <option key={p.path} value={p.path}>
                {p.name}
              </option>
            ))}
          </select>
        )}

        <div className="flex gap-2">
          <input
            ref={urlInputRef}
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=..."
            className="flex-1 min-w-0 px-2.5 py-2 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={submitting || !effectiveProject}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[2px] border border-emerald-600/70 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-50 text-xs font-medium text-emerald-300 shrink-0 cursor-pointer"
          >
            {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>Add to Queue</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            value={selectedSubfolderPath}
            onChange={(e) => setSelectedSubfolderPath(e.target.value)}
            className="px-2 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100"
          >
            {scopedSubfolderOptions.map((opt) => (
              <option key={opt.path} value={opt.path}>
                {opt.label}
              </option>
            ))}
          </select>

          {mediaType === 'video' ? (
            <>
              <select
                value={videoMode}
                onChange={(e) => setVideoMode(e.target.value)}
                className="px-2 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100"
              >
                {VIDEO_FORMATS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <div className="flex gap-1.5">
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value)}
                  className="w-24 px-2 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100"
                >
                  {QUALITY_OPTIONS.map((q) => (
                    <option key={q.value} value={q.value}>
                      {q.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={createSubfolder}
                  onChange={(e) => setCreateSubfolder(e.target.value)}
                  placeholder="+sub"
                  className="flex-1 min-w-0 px-2 py-1.5 rounded-[2px] border border-zinc-800 bg-zinc-950 text-xs font-mono text-zinc-200"
                />
              </div>
            </>
          ) : mediaType === 'audio' ? (
            <>
              <select
                value={audioMode}
                onChange={(e) => setAudioMode(e.target.value)}
                className="px-2 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100"
              >
                {AUDIO_FORMATS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={createSubfolder}
                onChange={(e) => setCreateSubfolder(e.target.value)}
                placeholder="+subfolder"
                className="px-2 py-1.5 rounded-[2px] border border-zinc-800 bg-zinc-950 text-xs font-mono text-zinc-200"
              />
            </>
          ) : (
            <input
              type="text"
              value={createSubfolder}
              onChange={(e) => setCreateSubfolder(e.target.value)}
              placeholder="+subfolder (optional)"
              className="sm:col-span-2 px-2 py-1.5 rounded-[2px] border border-zinc-800 bg-zinc-950 text-xs font-mono text-zinc-200"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
          <span className="font-mono truncate">Save to: {resolvedPreview}/</span>
          <div className="flex items-center gap-3">
            {mediaType === 'video' && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={keepOriginal}
                  onChange={(e) => setKeepOriginal(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>Keep original</span>
              </label>
            )}
            <button
              type="button"
              onClick={() => setProxyOpen((p) => !p)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-zinc-800 bg-zinc-950 text-zinc-300 cursor-pointer"
            >
              <Shield className="w-3 h-3 text-sky-400" />
              <span>Proxy {useProxy && proxyUrl.trim() ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>

        {proxyOpen && (
          <div className="p-2.5 rounded-[2px] border border-zinc-800 bg-zinc-950 flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={useProxy}
                onChange={(e) => setUseProxy(e.target.checked)}
                className="accent-emerald-500"
              />
              <span>Use Proxy</span>
            </label>
            <input
              type="text"
              value={proxyUrl}
              onChange={(e) => {
                setProxyUrl(e.target.value)
                if (e.target.value.trim() && !useProxy) setUseProxy(true)
              }}
              placeholder="http://127.0.0.1:7890 or socks5://user:pass@host:1080"
              className="flex-1 min-w-[180px] px-2.5 py-1 rounded-[2px] border border-zinc-700 bg-zinc-900 text-xs font-mono text-zinc-100"
            />
            <button
              type="button"
              onClick={handleSaveProxy}
              disabled={savingProxy}
              className="px-2.5 py-1 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 cursor-pointer"
            >
              {savingProxy ? '...' : 'Save Default'}
            </button>
            {proxySavedMsg && <span className="text-[11px] text-emerald-400">{proxySavedMsg}</span>}
          </div>
        )}

        {error && (
          <div className="rounded-[2px] border border-red-900/70 bg-red-950/40 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}
      </form>

      <div className="pt-2 border-t border-zinc-800">
        <DownloadQueue jobs={jobs} onRefreshJobs={onRefreshJobs} />
      </div>
    </div>
  )
}

export default function DownloaderModal({
  open,
  onClose,
  currentProject,
  projects,
  projectsRootName,
  jobs,
  onRefreshJobs,
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Download Media URL"
      subtitle="· Runs in background queue"
      icon={Download}
      maxWidth="max-w-2xl"
    >
      <div className="p-4 overflow-y-auto">
        <DownloaderPanel
          currentProject={currentProject}
          projects={projects}
          projectsRootName={projectsRootName}
          jobs={jobs}
          onRefreshJobs={onRefreshJobs}
          autoFocus
        />
      </div>
    </Modal>
  )
}
