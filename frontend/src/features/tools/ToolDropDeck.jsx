import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileAudio,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  Sparkles,
  Subtitles,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react'
import { API_URL, formatBytes, rawFileUrl } from '../../api/client.js'
import DaVinciPreviewPlayer from '../editor/DaVinciPreviewPlayer.jsx'
import { DownloaderPanel } from '../downloader/DownloaderModal.jsx'

function collectAllFiles(node) {
  if (!node?.children) return []
  const list = []
  for (const child of node.children) {
    if (child.type === 'file') list.push(child)
    else if (child.type === 'folder') list.push(...collectAllFiles(child))
  }
  return list
}

function collectAudioSubfolders(project) {
  if (!project) return []
  const rootPath = `${project.path}/03_Audio`
  const audioNode = (project.children || []).find(
    (c) => c.type === 'folder' && c.name === '03_Audio'
  )
  const opts = []
  if (audioNode?.children) {
    for (const c of audioNode.children) {
      if (c.type === 'folder') opts.push({ label: `03_Audio/${c.name}`, path: c.path })
    }
  }
  if (opts.length === 0) {
    opts.push({ label: '03_Audio/Voiceover (auto-create)', path: `${rootPath}/Voiceover` })
  }
  opts.push({ label: '03_Audio (Root)', path: rootPath })
  return opts
}

export default function ToolDropDeck({
  activeTool,
  onSelectTool,
  currentProject,
  projects,
  projectsRootName,
  selectedFile,
  onClearSelectedFile,
  droppedFile,
  onDropFile,
  downloadJobs,
  onRefreshJobs,
  onRefreshProjects,
  onNotify,
}) {
  const [dragActive, setDragActive] = useState(false)

  // Video -> Audio converter state
  const [audioSource, setAudioSource] = useState(null)
  const [audioFormat, setAudioFormat] = useState('audio_wav')
  const [audioTarget, setAudioTarget] = useState('')
  const [convertingAudio, setConvertingAudio] = useState(false)
  const [audioResult, setAudioResult] = useState(null)
  const [audioError, setAudioError] = useState('')

  const projectVideos = useMemo(
    () => collectAllFiles(currentProject).filter((f) => f.kind === 'video'),
    [currentProject]
  )
  const audioFolders = useMemo(() => collectAudioSubfolders(currentProject), [currentProject])

  useEffect(() => {
    if (audioFolders.length > 0 && !audioTarget) {
      setAudioTarget(audioFolders[0].path)
    }
  }, [audioFolders, audioTarget])

  useEffect(() => {
    if (droppedFile && droppedFile.kind === 'video') {
      setAudioSource(droppedFile)
      setAudioResult(null)
      setAudioError('')
    }
  }, [droppedFile])

  const handleDragOver = (e) => {
    if (e.dataTransfer.types.includes('application/x-studioos-file')) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setDragActive(true)
    }
  }

  const handleDragLeave = () => setDragActive(false)

  const handleDrop = (e) => {
    setDragActive(false)
    const raw = e.dataTransfer.getData('application/x-studioos-file')
    if (!raw) return
    e.preventDefault()
    try {
      const file = JSON.parse(raw)
      if (onDropFile) onDropFile(file)
      if (activeTool === 'video_to_audio') {
        if (file.kind === 'video') {
          setAudioSource(file)
          setAudioResult(null)
          setAudioError('')
        } else {
          setAudioError('Please drop a video file (.mov, .mp4, .mkv) for Video → Audio.')
        }
      }
    } catch {
      // Ignore malformed drag payload
    }
  }

  const handleConvertVideoToAudio = async () => {
    if (!audioSource) {
      setAudioError('Drop a video from the gallery below or choose one from the dropdown.')
      return
    }
    setConvertingAudio(true)
    setAudioError('')
    setAudioResult(null)
    try {
      const res = await fetch(`${API_URL}/api/tools/video-to-audio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_path: audioSource.path,
          target_folder: audioTarget || `${currentProject.path}/03_Audio`,
          format: audioFormat,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Audio extraction failed')
      setAudioResult(data)
      await onRefreshProjects()
      if (onNotify) onNotify(`Extracted ${data.name} into audio folder`, 'success')
    } catch (err) {
      setAudioError(err.message)
    } finally {
      setConvertingAudio(false)
    }
  }

  // 1. URL Downloader Deck
  if (activeTool === 'downloader') {
    return (
      <section className="rounded-[3px] border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <Download className="w-4 h-4 text-sky-400" />
            <span>URL Media Downloader</span>
            <span className="text-[11px] font-normal text-zinc-500">
              · Auto-saves to Videos (.mov), Audio, or Images
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSelectTool('media_bin')}
            className="p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            title="Minimize tool deck"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <DownloaderPanel
          currentProject={currentProject}
          projects={projects}
          projectsRootName={projectsRootName}
          jobs={downloadJobs}
          onRefreshJobs={onRefreshJobs}
          compact
          autoFocus
        />
      </section>
    )
  }

  // 2. Video -> Audio Converter Deck (Drag & Drop from Gallery!)
  if (activeTool === 'video_to_audio') {
    return (
      <section
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-[3px] border p-4 space-y-3 transition-colors ${
          dragActive
            ? 'border-emerald-500 bg-emerald-950/20'
            : 'border-zinc-800 bg-zinc-900/60'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <FileAudio className="w-4 h-4 text-amber-400" />
            <span>Video → Audio Converter</span>
            <span className="text-[11px] font-normal text-zinc-500">
              · Drag any video card from the gallery below into this deck
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSelectTool('media_bin')}
            className="p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          {/* Drop Zone */}
          <div
            className={`lg:col-span-5 rounded-[2px] border border-dashed p-3 flex flex-col justify-center gap-2 ${
              dragActive
                ? 'border-emerald-400 bg-emerald-950/30'
                : 'border-zinc-700 bg-zinc-950/80'
            }`}
          >
            {audioSource ? (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Film className="w-4 h-4 text-sky-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-100 truncate">{audioSource.name}</p>
                    <p className="text-[10px] font-mono text-zinc-500 truncate">{audioSource.path}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAudioSource(null)}
                  className="p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="text-center py-2 space-y-1">
                <UploadCloud className="w-5 h-5 text-zinc-500 mx-auto" />
                <p className="text-xs text-zinc-300">Drop a video card here</p>
                <p className="text-[10px] text-zinc-500">or pick one from your project below</p>
              </div>
            )}

            {projectVideos.length > 0 && (
              <select
                value={audioSource?.path || ''}
                onChange={(e) => {
                  const match = projectVideos.find((v) => v.path === e.target.value)
                  setAudioSource(match || null)
                  setAudioResult(null)
                  setAudioError('')
                }}
                className="w-full px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-900 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-500"
              >
                <option value="">Select a video from this project...</option>
                {projectVideos.map((v) => (
                  <option key={v.path} value={v.path}>
                    {v.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Options + Convert Trigger */}
          <div className="lg:col-span-7 flex flex-col justify-between gap-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Output Format</label>
                <select
                  value={audioFormat}
                  onChange={(e) => setAudioFormat(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
                >
                  <option value="audio_wav">WAV (48kHz PCM — DaVinci Ready)</option>
                  <option value="audio_mp3">MP3 (High Quality)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Save To Audio Folder</label>
                <select
                  value={audioTarget}
                  onChange={(e) => setAudioTarget(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
                >
                  {audioFolders.map((f) => (
                    <option key={f.path} value={f.path}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 text-xs">
                {audioResult && (
                  <span className="inline-flex items-center gap-1.5 text-emerald-400 truncate">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Saved: {audioResult.output_file}</span>
                  </span>
                )}
                {audioError && (
                  <span className="inline-flex items-center gap-1.5 text-red-400">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{audioError}</span>
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleConvertVideoToAudio}
                disabled={convertingAudio || !audioSource}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[2px] border border-emerald-600/70 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-50 text-xs font-medium text-emerald-300 shrink-0 cursor-pointer"
              >
                {convertingAudio ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileAudio className="w-3.5 h-3.5" />
                )}
                <span>{convertingAudio ? 'Extracting...' : 'Extract Audio'}</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    )
  }

  // 3. Upcoming Modular Studio Tool Decks (Ready Drop Zones for Steps 13 & 14)
  if (activeTool === 'subtitles' || activeTool === 'image_gen' || activeTool === 'ai_chat') {
    const meta = {
      subtitles: {
        title: 'AI Subtitle Studio (Whisper + ProRes Alpha .mov)',
        icon: Subtitles,
        accent: 'text-emerald-400',
        desc: 'Drag a video or audio clip from the gallery below. Step 13 mounts Faster-Whisper transcription, 16:9 WYSIWYG overlay editor, SQLite presets, and .srt / alpha .mov export right here.',
      },
      image_gen: {
        title: 'Thumbnail & Image Generator',
        icon: Wand2,
        accent: 'text-purple-400',
        desc: 'Generate thumbnails & visual assets directly into 04_Images_and_Thumbnails/ and drag them straight into your project gallery.',
      },
      ai_chat: {
        title: 'Multi-AI Script & File Agent',
        icon: Sparkles,
        accent: 'text-pink-400',
        desc: 'Step 14 mounts Gemini, Groq, and OpenRouter chat with sandboxed read/write tools scoped strictly to this project.',
      },
    }[activeTool]
    const Icon = meta.icon

    return (
      <section
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-[3px] border p-4 space-y-2.5 transition-colors ${
          dragActive ? 'border-emerald-500 bg-emerald-950/20' : 'border-zinc-800 bg-zinc-900/60'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <Icon className={`w-4 h-4 ${meta.accent}`} />
            <span>{meta.title}</span>
          </div>
          <button
            type="button"
            onClick={() => onSelectTool('media_bin')}
            className="p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <p className="text-xs text-zinc-400 leading-relaxed">{meta.desc}</p>

        {droppedFile && (
          <div className="rounded-[2px] border border-emerald-800/70 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200 flex items-center justify-between gap-2">
            <span className="truncate font-mono">Loaded clip: {droppedFile.path}</span>
            <button
              type="button"
              onClick={() => onDropFile(null)}
              className="text-emerald-400 hover:text-emerald-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </section>
    )
  }

  // 4. Default Media Bin Monitor (when a file is clicked in the gallery)
  if (!selectedFile) return null

  if (selectedFile.kind === 'video') {
    return (
      <DaVinciPreviewPlayer
        file={selectedFile}
        onClose={onClearSelectedFile}
        onSendToTool={(toolId, file) => {
          if (onDropFile) onDropFile(file)
          onSelectTool(toolId)
        }}
      />
    )
  }

  if (selectedFile.kind === 'image') {
    return (
      <section className="rounded-[3px] border border-zinc-800 bg-zinc-950 overflow-hidden">
        <div className="px-3 py-2 border-b border-zinc-800 bg-zinc-900/70 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ImageIcon className="w-3.5 h-3.5 text-purple-400 shrink-0" />
            <span className="text-xs font-medium text-zinc-100 truncate">{selectedFile.name}</span>
            <span className="text-[11px] text-zinc-500">{formatBytes(selectedFile.size)}</span>
          </div>
          <button
            type="button"
            onClick={onClearSelectedFile}
            className="p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="bg-black/80 p-3 flex items-center justify-center max-h-[340px]">
          <img
            src={rawFileUrl(selectedFile.path)}
            alt={selectedFile.name}
            className="max-h-[310px] max-w-full object-contain rounded-[2px]"
          />
        </div>
      </section>
    )
  }

  if (selectedFile.kind === 'audio') {
    return (
      <section className="rounded-[3px] border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Music className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-xs font-medium text-zinc-100 truncate">{selectedFile.name}</span>
            <span className="text-[11px] text-zinc-500">{formatBytes(selectedFile.size)}</span>
          </div>
          <button
            type="button"
            onClick={onClearSelectedFile}
            className="p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <audio
          key={selectedFile.path}
          controls
          src={rawFileUrl(selectedFile.path)}
          className="w-full h-9"
        />
      </section>
    )
  }

  return (
    <section className="rounded-[3px] border border-zinc-800 bg-zinc-900/70 p-4 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <FileText className="w-4 h-4 text-sky-400 shrink-0" />
        <div className="min-w-0">
          <p className="text-xs font-medium text-zinc-100 truncate">{selectedFile.name}</p>
          <p className="text-[11px] font-mono text-zinc-500 truncate">
            {selectedFile.path} · {formatBytes(selectedFile.size)}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-[11px] text-zinc-500">Live editor mounts in Step 12</span>
        <button
          type="button"
          onClick={onClearSelectedFile}
          className="p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </section>
  )
}
