import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileAudio,
  Film,
  Loader2,
  Sparkles,
  Subtitles,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react'
import { API_URL } from '../../api/client.js'
import { DownloaderPanel } from '../downloader/DownloaderModal.jsx'
import GlobalInboxDeck from '../inbox/GlobalInboxDeck.jsx'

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
    opts.push({ label: '03_Audio/Voiceover', path: `${rootPath}/Voiceover` })
  }
  opts.push({ label: '03_Audio (Root)', path: rootPath })
  return opts
}

export default function ToolDropDeck({
  activeTool,
  onSelectTool,
  currentProject,
  activeFolder,
  projects,
  projectsRootName,
  droppedFile,
  onDropFile,
  downloadJobs,
  onRefreshJobs,
  onRefreshProjects,
  onOpenSettings,
  inboxVersion,
  onNotify,
}) {
  const [dragActive, setDragActive] = useState(false)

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

  // Media Bin mode takes ZERO top space — previews open in the draggable FloatingPreviewModal!
  if (activeTool === 'media_bin') {
    return null
  }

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
          setAudioError('Drop a video file (.mov, .mp4, .mkv) for Video → Audio.')
        }
      }
    } catch {
      // Ignore
    }
  }

  const handleConvertVideoToAudio = async () => {
    if (!audioSource) {
      setAudioError('Drop a video card or pick one from the dropdown.')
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

  // 1. Ultra-Compact Side-by-Side URL Downloader Bar
  if (activeTool === 'downloader') {
    return (
      <section className="rounded-[3px] border border-zinc-800 bg-zinc-900/70 px-3 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>URL Downloader</span>
          </div>
          <button
            type="button"
            onClick={() => onSelectTool('media_bin')}
            className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
            title="Hide downloader bar"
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

  // 1.5 Global Downloads Watch Folder (Accessible from every project!)
  if (activeTool === 'global_inbox') {
    return (
      <GlobalInboxDeck
        currentProject={currentProject}
        activeFolder={activeFolder}
        inboxVersion={inboxVersion}
        onClose={() => onSelectTool('media_bin')}
        onOpenSettings={onOpenSettings}
        onRefreshProjects={onRefreshProjects}
        onNotify={onNotify}
      />
    )
  }

  // 2. Compact Single-Bar Video -> Audio Converter (Drag & Drop from Gallery!)
  if (activeTool === 'video_to_audio') {
    return (
      <section
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-[3px] border px-3 py-2.5 space-y-2 transition-colors ${
          dragActive
            ? 'border-emerald-500 bg-emerald-950/25'
            : 'border-zinc-800 bg-zinc-900/70'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
            <FileAudio className="w-3.5 h-3.5 text-amber-400" />
            <span>Video → Audio</span>
            <span className="font-normal text-zinc-500">· Drop any video card here</span>
          </div>
          <button
            type="button"
            onClick={() => onSelectTool('media_bin')}
            className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`flex-1 min-w-[200px] px-2.5 py-1.5 rounded-[2px] border border-dashed flex items-center justify-between gap-2 ${
              dragActive ? 'border-emerald-400 bg-emerald-950/40' : 'border-zinc-700 bg-zinc-950'
            }`}
          >
            {audioSource ? (
              <div className="flex items-center gap-1.5 min-w-0">
                <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="text-xs text-zinc-200 truncate">{audioSource.name}</span>
                <button
                  type="button"
                  onClick={() => setAudioSource(null)}
                  className="text-zinc-500 hover:text-zinc-200 cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Drop video here</span>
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
                className="max-w-[160px] px-1.5 py-0.5 rounded-[2px] border border-zinc-800 bg-zinc-900 text-[11px] text-zinc-300"
              >
                <option value="">Pick clip...</option>
                {projectVideos.map((v) => (
                  <option key={v.path} value={v.path}>
                    {v.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <select
            value={audioFormat}
            onChange={(e) => setAudioFormat(e.target.value)}
            className="px-2 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100"
          >
            <option value="audio_wav">WAV 48kHz</option>
            <option value="audio_mp3">MP3</option>
          </select>

          <select
            value={audioTarget}
            onChange={(e) => setAudioTarget(e.target.value)}
            className="px-2 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100"
          >
            {audioFolders.map((f) => (
              <option key={f.path} value={f.path}>
                📁 {f.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleConvertVideoToAudio}
            disabled={convertingAudio || !audioSource}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] border border-emerald-600/70 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-50 text-xs font-medium text-emerald-300 shrink-0 cursor-pointer"
          >
            {convertingAudio ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileAudio className="w-3.5 h-3.5" />
            )}
            <span>{convertingAudio ? 'Extracting...' : 'Extract'}</span>
          </button>
        </div>

        {(audioResult || audioError) && (
          <div className="text-[11px]">
            {audioResult && (
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <CheckCircle2 className="w-3 h-3" />
                Saved: {audioResult.output_file}
              </span>
            )}
            {audioError && (
              <span className="inline-flex items-center gap-1 text-red-400">
                <AlertCircle className="w-3 h-3" />
                {audioError}
              </span>
            )}
          </div>
        )}
      </section>
    )
  }

  // 3. Compact Drop Bar for Upcoming Tools (Steps 13 & 14)
  const meta = {
    subtitles: {
      title: 'Subtitle Studio (Step 13)',
      icon: Subtitles,
      accent: 'text-emerald-400',
      desc: 'Drop a video/audio clip — Whisper transcription + 16:9 WYSIWYG + Alpha .mov export mounts here.',
    },
    image_gen: {
      title: 'Image Generator',
      icon: Wand2,
      accent: 'text-purple-400',
      desc: 'Generate thumbnails & visual assets directly into 04_Images_and_Thumbnails/.',
    },
    ai_chat: {
      title: 'AI Script Agent (Step 14)',
      icon: Sparkles,
      accent: 'text-pink-400',
      desc: 'Gemini / Groq / OpenRouter chat with sandboxed project file tools mounts here.',
    },
  }[activeTool]

  if (!meta) return null
  const Icon = meta.icon

  return (
    <section
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`rounded-[3px] border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-colors ${
        dragActive ? 'border-emerald-500 bg-emerald-950/25' : 'border-zinc-800 bg-zinc-900/70'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Icon className={`w-3.5 h-3.5 shrink-0 ${meta.accent}`} />
        <span className="text-xs font-semibold text-zinc-200 shrink-0">{meta.title}</span>
        <span className="text-[11px] text-zinc-500 truncate">{meta.desc}</span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {droppedFile && (
          <span className="px-2 py-0.5 rounded-[2px] border border-emerald-800 bg-emerald-950/50 text-[11px] font-mono text-emerald-300">
            {droppedFile.name}
          </span>
        )}
        <button
          type="button"
          onClick={() => onSelectTool('media_bin')}
          className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </section>
  )
}
