import { useEffect, useMemo, useState } from 'react'
import {
  Download,
  FileAudio,
  FilePlus,
  FileText,
  Film,
  Sparkles,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react'
import { API_URL } from '../../api/client.js'
import { ToolDeckShell } from '../../components/layout'
import { Alert, Badge, Button, DropZone, IconButton, MediaKindIcon, Select } from '../../components/ui'
import { DownloaderPanel } from '../downloader/DownloaderModal.jsx'
import GlobalInboxDeck from '../inbox/GlobalInboxDeck.jsx'
import SubtitleStudioDeck from '../subtitles/SubtitleStudioDeck.jsx'
import VoiceStudioDeck from '../voice/VoiceStudioDeck.jsx'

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
  selectedFile,
  onSelectFile,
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
  const projectTextFiles = useMemo(
    () =>
      collectAllFiles(currentProject).filter((f) => f.kind === 'text' || f.kind === 'subtitle'),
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

  // Media Bin takes ZERO top space — previews open in the draggable FloatingPreviewModal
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

  // 0. Quick Script & Prompt Editor Deck (1-click open or create script)
  if (activeTool === 'script_editor') {
    const scriptsFolderExists = (currentProject?.children || []).some(
      (c) => c.type === 'folder' && c.name === '01_Scripts_and_Prompts'
    )
    const defaultScriptFolder = scriptsFolderExists
      ? `${currentProject.path}/01_Scripts_and_Prompts`
      : currentProject.path

    const handleNewScript = async () => {
      const name = window.prompt('New script or prompt filename:', 'new_script.md')
      if (!name || !name.trim()) return
      const trimmed = name.trim()
      const targetPath = `${defaultScriptFolder}/${trimmed}`
      try {
        const res = await fetch(`${API_URL}/api/projects/file`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: targetPath, content: '' }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.detail || 'Failed to create file')
        await onRefreshProjects()
        if (onSelectFile) {
          const lower = trimmed.toLowerCase()
          onSelectFile({
            name: trimmed,
            path: data.path || targetPath,
            type: 'file',
            kind:
              lower.endsWith('.srt') || lower.endsWith('.vtt') || lower.endsWith('.ass')
                ? 'subtitle'
                : 'text',
            size: 0,
          })
        }
        if (onNotify) onNotify(`Created "${trimmed}"`, 'success')
      } catch (err) {
        if (onNotify) onNotify(err.message, 'error')
      }
    }

    return (
      <ToolDeckShell
        title="Script Editor"
        subtitle="· Click any file to edit live (Ctrl+S to save)"
        icon={FileText}
        iconClassName="text-info"
        onClose={() => onSelectTool('media_bin')}
        headerExtra={
          <Button
            variant="primary"
            size="xs"
            icon={FilePlus}
            onClick={handleNewScript}
          >
            New Script
          </Button>
        }
      >
        {projectTextFiles.length === 0 ? (
          <p className="text-xs text-ink-muted py-1">
            No scripts or text files in this project yet. Click &ldquo;New Script&rdquo; to create one.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {projectTextFiles.map((f) => (
              <Button
                key={f.path}
                variant="secondary"
                size="xs"
                onClick={() => onSelectFile && onSelectFile(f)}
                title={f.path}
              >
                <MediaKindIcon kind={f.kind} className="w-3 h-3 shrink-0" />
                <span className="max-w-[180px] truncate">{f.name}</span>
              </Button>
            ))}
          </div>
        )}
      </ToolDeckShell>
    )
  }

  // 0.5 AI Voice Studio (Chatterbox-Turbo 350M — GPU-only isolated engine)
  if (activeTool === 'voice_studio') {
    return (
      <VoiceStudioDeck
        currentProject={currentProject}
        droppedFile={droppedFile}
        onClose={() => onSelectTool('media_bin')}
        onRefreshProjects={onRefreshProjects}
        onNotify={onNotify}
      />
    )
  }

  // 1. Ultra-Compact Side-by-Side URL Downloader Bar
  if (activeTool === 'downloader') {
    return (
      <ToolDeckShell
        title="URL Downloader"
        icon={Download}
        iconClassName="text-info"
        onClose={() => onSelectTool('media_bin')}
      >
        <DownloaderPanel
          currentProject={currentProject}
          projects={projects}
          projectsRootName={projectsRootName}
          jobs={downloadJobs}
          onRefreshJobs={onRefreshJobs}
          compact
          autoFocus
        />
      </ToolDeckShell>
    )
  }

  // 1.5 Global Downloads Watch Folder
  if (activeTool === 'global_inbox') {
    return (
      <GlobalInboxDeck
        currentProject={currentProject}
        activeFolder={activeFolder}
        selectedFile={selectedFile}
        onSelectFile={onSelectFile}
        inboxVersion={inboxVersion}
        onClose={() => onSelectTool('media_bin')}
        onOpenSettings={onOpenSettings}
        onRefreshProjects={onRefreshProjects}
        onNotify={onNotify}
      />
    )
  }

  // 2. Compact Single-Bar Video -> Audio Converter
  if (activeTool === 'video_to_audio') {
    return (
      <ToolDeckShell
        title="Video → Audio"
        subtitle="· Drop any video card here"
        icon={FileAudio}
        iconClassName="text-warning"
        dropActive={dragActive}
        onClose={() => onSelectTool('media_bin')}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="flex flex-wrap items-center gap-2">
          <DropZone
            active={dragActive}
            className="flex-1 min-w-[200px] px-2.5 py-1.5 flex items-center justify-between gap-2"
          >
            {audioSource ? (
              <div className="flex items-center gap-1.5 min-w-0">
                <Film className="w-3.5 h-3.5 text-info shrink-0" />
                <span className="text-xs text-ink truncate">{audioSource.name}</span>
                <IconButton
                  variant="ghost"
                  size="xs"
                  onClick={() => setAudioSource(null)}
                  className="shrink-0"
                >
                  <X className="w-3 h-3" />
                </IconButton>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Drop video here</span>
              </div>
            )}

            {projectVideos.length > 0 && (
              <Select
                size="xs"
                value={audioSource?.path || ''}
                onChange={(e) => {
                  const match = projectVideos.find((v) => v.path === e.target.value)
                  setAudioSource(match || null)
                  setAudioResult(null)
                  setAudioError('')
                }}
                className="max-w-[160px]"
              >
                <option value="">Pick clip...</option>
                {projectVideos.map((v) => (
                  <option key={v.path} value={v.path}>
                    {v.name}
                  </option>
                ))}
              </Select>
            )}
          </DropZone>

          <Select value={audioFormat} onChange={(e) => setAudioFormat(e.target.value)}>
            <option value="audio_wav">WAV 48kHz</option>
            <option value="audio_mp3">MP3</option>
          </Select>

          <Select value={audioTarget} onChange={(e) => setAudioTarget(e.target.value)}>
            {audioFolders.map((f) => (
              <option key={f.path} value={f.path}>
                {f.label}
              </option>
            ))}
          </Select>

          <Button
            variant="primary"
            size="md"
            icon={FileAudio}
            loading={convertingAudio}
            onClick={handleConvertVideoToAudio}
            disabled={convertingAudio || !audioSource}
            className="shrink-0"
          >
            {convertingAudio ? 'Extracting...' : 'Extract'}
          </Button>
        </div>

        {audioResult && (
          <Alert tone="success" compact>
            Saved: {audioResult.output_file}
          </Alert>
        )}
        {audioError && (
          <Alert tone="error" compact>
            {audioError}
          </Alert>
        )}
      </ToolDeckShell>
    )
  }

  // 2.5 AI Whisper & WYSIWYG Subtitle Studio (.srt + Transparent ProRes 4444 .mov)
  if (activeTool === 'subtitles') {
    return (
      <SubtitleStudioDeck
        currentProject={currentProject}
        droppedFile={droppedFile}
        onClose={() => onSelectTool('media_bin')}
        onRefreshProjects={onRefreshProjects}
        onNotify={onNotify}
      />
    )
  }

  // 3. Compact Drop Bar for Upcoming Tools (Step 14)
  const meta = {
    image_gen: {
      title: 'Image Generator',
      icon: Wand2,
      accent: 'text-purple',
      desc: 'Generate thumbnails & visual assets directly into 04_Images_and_Thumbnails/.',
    },
    ai_chat: {
      title: 'AI Script Agent (Step 14)',
      icon: Sparkles,
      accent: 'text-pink',
      desc: 'Gemini / Groq / OpenRouter chat with sandboxed project file tools mounts here.',
    },
  }[activeTool]

  if (!meta) return null

  return (
    <ToolDeckShell
      title={meta.title}
      subtitle={meta.desc}
      icon={meta.icon}
      iconClassName={meta.accent}
      dropActive={dragActive}
      onClose={() => onSelectTool('media_bin')}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      headerExtra={
        droppedFile ? (
          <Badge tone="accent" mono size="sm">
            {droppedFile.name}
          </Badge>
        ) : null
      }
    />
  )
}
