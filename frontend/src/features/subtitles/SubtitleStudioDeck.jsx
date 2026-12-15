import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  Film,
  Loader2,
  Music,
  Save,
  Sparkles,
  Subtitles,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react'
import { API_URL } from '../../api/client.js'
import { ToolDeckShell } from '../../components/layout'
import {
  Alert,
  Badge,
  Button,
  DropZone,
  IconButton,
  Input,
  ProgressBar,
  Select,
} from '../../components/ui'
import PresetPanel from './PresetPanel.jsx'
import PreviewCanvas from './PreviewCanvas.jsx'
import SegmentEditor from './SegmentEditor.jsx'

const EXPORT_MODES = [
  { value: 'srt', label: 'SRT Only (.srt)' },
  { value: 'both', label: 'SRT + Alpha .mov (ProRes 4444)' },
  { value: 'mov', label: 'Alpha .mov Only (ProRes 4444)' },
]

const CANVAS_PRESETS = [
  { value: '1920x1080', label: '16:9 (1920×1080)', w: 1920, h: 1080 },
  { value: '1080x1920', label: '9:16 Shorts (1080×1920)', w: 1080, h: 1920 },
]

const DEFAULT_STYLE = {
  preset_name: 'Pop Yellow',
  font_family: 'Arial',
  font_size: 62,
  primary_color: '#FFFFFF',
  highlight_color: '#FACC15',
  outline_color: '#000000',
  outline_width: 3.0,
  alignment: 2,
  pos_x: 0.5,
  pos_y: 0.84,
  animation_type: 'popup',
}

function collectAllFiles(node) {
  if (!node?.children) return []
  const list = []
  for (const child of node.children) {
    if (child.type === 'file') list.push(child)
    else if (child.type === 'folder') list.push(...collectAllFiles(child))
  }
  return list
}

function collectSubtitleFolders(project) {
  if (!project) return []
  const rootPath = `${project.path}/05_Subtitles`
  const subNode = (project.children || []).find(
    (c) => c.type === 'folder' && c.name === '05_Subtitles'
  )
  const opts = [{ label: '05_Subtitles', path: rootPath }]
  if (subNode?.children) {
    for (const c of subNode.children) {
      if (c.type === 'folder') opts.push({ label: `05_Subtitles/${c.name}`, path: c.path })
    }
  }
  opts.push({ label: `${project.name} (Root)`, path: project.path })
  return opts
}

export default function SubtitleStudioDeck({
  currentProject,
  droppedFile,
  onClose,
  onRefreshProjects,
  onNotify,
}) {
  const seenCompletedRef = useRef(new Set())
  const jobsInitRef = useRef(false)

  const [status, setStatus] = useState(null)
  const [presets, setPresets] = useState([])
  const [jobs, setJobs] = useState([])
  const [error, setError] = useState('')
  const [dragActive, setDragActive] = useState(false)

  // Transcribe Form Controls
  const [sourceFile, setSourceFile] = useState(null)
  const [model, setModel] = useState('small')
  const [language, setLanguage] = useState('auto')
  const [exportMode, setExportMode] = useState('srt')
  const [canvasKey, setCanvasKey] = useState('1920x1080')
  const [maxWords, setMaxWords] = useState(5)
  const [targetFolder, setTargetFolder] = useState('')
  const [outputStem, setOutputStem] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Live WYSIWYG Draft State
  const [draftPath, setDraftPath] = useState('')
  const [draft, setDraft] = useState(null)
  const [draftDirty, setDraftDirty] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)
  const [reExportMode, setReExportMode] = useState('both')
  const [reExporting, setReExporting] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [seekTarget, setSeekTarget] = useState(null)

  const allFiles = useMemo(() => collectAllFiles(currentProject), [currentProject])
  const mediaFiles = useMemo(() => {
    const list = allFiles.filter((f) => f.kind === 'audio' || f.kind === 'video')
    // Prioritize Voiceover audio clips first for quick voice -> subtitle flow
    return list.sort((a, b) => {
      const aVo = a.path.toLowerCase().includes('voiceover') ? 0 : a.kind === 'audio' ? 1 : 2
      const bVo = b.path.toLowerCase().includes('voiceover') ? 0 : b.kind === 'audio' ? 1 : 2
      return aVo - bVo || a.name.localeCompare(b.name)
    })
  }, [allFiles])
  const draftFiles = useMemo(
    () => allFiles.filter((f) => f.name.toLowerCase().endsWith('.subdraft.json')),
    [allFiles]
  )
  const subtitleFolders = useMemo(() => collectSubtitleFolders(currentProject), [currentProject])

  useEffect(() => {
    if (subtitleFolders.length > 0 && !targetFolder) {
      setTargetFolder(subtitleFolders[0].path)
    }
  }, [subtitleFolders, targetFolder])

  useEffect(() => {
    if (droppedFile && (droppedFile.kind === 'audio' || droppedFile.kind === 'video')) {
      setSourceFile(droppedFile)
      setError('')
    }
  }, [droppedFile])

  const loadDraftByPath = useCallback(async (relPath) => {
    if (!relPath) return
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/subtitles/draft?path=${encodeURIComponent(relPath)}`)
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.detail || 'Could not load subtitle draft')
      setDraftPath(json.draft_path || relPath)
      setDraft(json.draft || null)
      setDraftDirty(false)
      setCurrentTime(0)
    } catch (err) {
      setError(err.message)
    }
  }, [])

  const loadInitial = useCallback(async () => {
    try {
      const [stRes, prRes, jbRes] = await Promise.all([
        fetch(`${API_URL}/api/subtitles/status`),
        fetch(`${API_URL}/api/subtitles/presets`),
        fetch(`${API_URL}/api/subtitles/jobs`),
      ])
      if (stRes.ok) setStatus(await stRes.json())
      if (prRes.ok) {
        const prData = await prRes.json()
        setPresets(prData.presets || [])
      }
      if (jbRes.ok) {
        const jbData = await jbRes.json()
        const list = jbData.jobs || []
        setJobs(list)

        if (!jobsInitRef.current) {
          jobsInitRef.current = true
          for (const j of list) {
            if (j.status === 'completed') seenCompletedRef.current.add(j.job_id)
          }
        } else {
          for (const j of list) {
            if (j.status === 'completed' && !seenCompletedRef.current.has(j.job_id)) {
              seenCompletedRef.current.add(j.job_id)
              if (onRefreshProjects) onRefreshProjects()
              const savedParts = [
                j.srt_file ? '.srt' : '',
                j.mov_file ? 'Alpha .mov' : '',
              ].filter(Boolean)
              if (onNotify) {
                onNotify(
                  `Subtitles ready (${savedParts.join(' + ') || 'draft'}): ${j.title}`,
                  'success'
                )
              }
              if (j.draft_path) {
                loadDraftByPath(j.draft_path)
              }
            }
          }
        }
      }
    } catch {
      // Ignore transient polling errors
    }
  }, [loadDraftByPath, onNotify, onRefreshProjects])

  useEffect(() => {
    loadInitial()
  }, [loadInitial])

  const activeJobs = useMemo(
    () =>
      jobs.filter((j) =>
        ['queued', 'extracting', 'transcribing', 'exporting', 'rendering'].includes(j.status)
      ),
    [jobs]
  )

  useEffect(() => {
    if (activeJobs.length === 0) return
    const timer = setInterval(loadInitial, 1100)
    return () => clearInterval(timer)
  }, [activeJobs.length, loadInitial])

  const activeStyle = draft?.style || DEFAULT_STYLE

  const handleDrop = (e) => {
    setDragActive(false)
    const raw = e.dataTransfer.getData('application/x-studioos-file')
    if (!raw) return
    e.preventDefault()
    try {
      const file = JSON.parse(raw)
      if (file.kind === 'audio' || file.kind === 'video') {
        setSourceFile(file)
        setError('')
      } else if (file.name?.toLowerCase().endsWith('.subdraft.json')) {
        loadDraftByPath(file.path)
      } else {
        setError('Drop an audio/voiceover (.wav, .mp3) or video (.mov, .mp4) clip.')
      }
    } catch {
      // Ignore
    }
  }

  const handleTranscribe = async (e) => {
    e.preventDefault()
    if (!sourceFile) {
      setError('Drop or select a voice/audio or video clip first.')
      return
    }
    const canvas = CANVAS_PRESETS.find((c) => c.value === canvasKey) || CANVAS_PRESETS[0]
    setSubmitting(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/subtitles/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_path: sourceFile.path,
          target_folder: targetFolder || `${currentProject.path}/05_Subtitles`,
          output_stem: outputStem.trim(),
          model,
          language,
          max_words_per_cue: Number(maxWords) || 5,
          export_mode: exportMode,
          canvas_width: canvas.w,
          canvas_height: canvas.h,
          fps: 30,
          style: activeStyle,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Could not start Whisper transcription')
      await loadInitial()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleUpdateStyle = (patch) => {
    setDraft((prev) => {
      if (!prev) return prev
      return { ...prev, style: { ...prev.style, ...patch } }
    })
    setDraftDirty(true)
  }

  const handleApplyPreset = (preset) => {
    const nextStyle = {
      preset_name: preset.name,
      font_family: preset.font_family,
      font_size: preset.font_size,
      primary_color: preset.primary_color,
      highlight_color: preset.highlight_color,
      outline_color: preset.outline_color,
      outline_width: preset.outline_width,
      alignment: preset.alignment,
      pos_x: preset.pos_x,
      pos_y: preset.pos_y,
      animation_type: preset.animation_type,
    }
    setDraft((prev) => (prev ? { ...prev, style: nextStyle } : prev))
    setDraftDirty(true)
  }

  const handleSavePreset = async (name) => {
    const res = await fetch(`${API_URL}/api/subtitles/presets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        font_family: activeStyle.font_family,
        font_size: activeStyle.font_size,
        primary_color: activeStyle.primary_color,
        highlight_color: activeStyle.highlight_color,
        outline_color: activeStyle.outline_color,
        outline_width: activeStyle.outline_width,
        alignment: activeStyle.alignment,
        pos_x: activeStyle.pos_x,
        pos_y: activeStyle.pos_y,
        animation_type: activeStyle.animation_type,
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(data.detail || 'Could not save preset')
      return
    }
    handleUpdateStyle({ preset_name: data.name })
    await loadInitial()
    if (onNotify) onNotify(`Saved preset "${data.name}"`, 'success')
  }

  const handleDeletePreset = async (presetId, presetName) => {
    if (!window.confirm(`Delete preset "${presetName}"?`)) return
    const res = await fetch(`${API_URL}/api/subtitles/presets/${presetId}`, { method: 'DELETE' })
    if (res.ok) {
      await loadInitial()
      if (onNotify) onNotify(`Deleted preset "${presetName}"`, 'info')
    }
  }

  const handleUpdateSegmentText = (segId, nextText) => {
    const cleaned = nextText.trim()
    setDraft((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        segments: prev.segments.map((seg) => {
          if (seg.id !== segId) return seg
          const tokens = cleaned ? cleaned.split(/\s+/) : []
          const dur = Math.max(0.1, Number(seg.end) - Number(seg.start))
          const step = dur / Math.max(1, tokens.length)
          const prevWords = seg.words || []
          const nextWords = tokens.map((tok, i) => ({
            text: tok,
            start: prevWords[i]?.start ?? Number((seg.start + i * step).toFixed(3)),
            end: prevWords[i]?.end ?? Number((seg.start + (i + 1) * step).toFixed(3)),
            highlight: Boolean(prevWords[i]?.highlight),
            marker: Boolean(prevWords[i]?.marker),
          }))
          return { ...seg, text: cleaned, words: nextWords }
        }),
      }
    })
    setDraftDirty(true)
  }

  const handleToggleWordStyle = (segId, wordIndex) => {
    setDraft((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        segments: prev.segments.map((seg) => {
          if (seg.id !== segId) return seg
          const words = (seg.words || []).map((w, idx) => {
            if (idx !== wordIndex) return w
            // Cycle: Normal -> Highlight -> Marker -> Normal
            if (!w.highlight && !w.marker) return { ...w, highlight: true, marker: false }
            if (w.highlight) return { ...w, highlight: false, marker: true }
            return { ...w, highlight: false, marker: false }
          })
          return { ...seg, words }
        }),
      }
    })
    setDraftDirty(true)
  }

  const handleDeleteSegment = (segId) => {
    setDraft((prev) =>
      prev ? { ...prev, segments: prev.segments.filter((s) => s.id !== segId) } : prev
    )
    setDraftDirty(true)
  }

  const handleSaveDraft = async () => {
    if (!draft || !draftPath) return
    setSavingDraft(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/subtitles/draft`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draft_path: draftPath, draft }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Could not save draft')
      setDraftDirty(false)
      if (onNotify) onNotify('Saved subtitle draft', 'success')
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingDraft(false)
    }
  }

  const handleReExport = async () => {
    if (!draft) return
    setReExporting(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/subtitles/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft_path: draftPath,
          draft,
          target_folder: targetFolder || `${currentProject.path}/05_Subtitles`,
          output_stem: outputStem.trim(),
          export_mode: reExportMode,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Export could not start')
      setDraftDirty(false)
      await loadInitial()
    } catch (err) {
      setError(err.message)
    } finally {
      setReExporting(false)
    }
  }

  const handleCancelJob = async (jobId) => {
    try {
      await fetch(`${API_URL}/api/subtitles/cancel/${encodeURIComponent(jobId)}`, { method: 'POST' })
      await loadInitial()
    } catch {
      // Ignore
    }
  }

  const handleClearJobs = async () => {
    try {
      await fetch(`${API_URL}/api/subtitles/jobs/clear`, { method: 'DELETE' })
      await loadInitial()
    } catch {
      // Ignore
    }
  }

  const matchedDraftSource = useMemo(() => {
    if (!draft?.source_path) return sourceFile
    return allFiles.find((f) => f.path === draft.source_path) || sourceFile
  }, [allFiles, draft?.source_path, sourceFile])

  const cachedSet = useMemo(() => new Set(status?.cached_models || []), [status])

  return (
    <ToolDeckShell
      title="Subtitle Studio"
      subtitle="· Whisper AI → .srt & Transparent Alpha .mov"
      icon={Subtitles}
      iconClassName="text-accent"
      dropActive={dragActive}
      onClose={onClose}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-studioos-file')) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setDragActive(true)
        }
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
      headerExtra={
        <>
          {status && (
            <Badge
              tone={status.compute_device === 'cuda' ? 'accent' : 'neutral'}
              mono
              size="xs"
              className="hidden sm:inline-flex"
              title={`faster-whisper ${status.faster_whisper_version} · ${status.compute_device.toUpperCase()} (${status.compute_type})`}
            >
              <Cpu className="w-3 h-3" />
              <span>
                {status.compute_device.toUpperCase()} · {status.compute_type}
              </span>
            </Badge>
          )}
          {draftFiles.length > 0 && (
            <Select
              size="xs"
              value={draftPath}
              onChange={(e) => loadDraftByPath(e.target.value)}
              className="max-w-[160px]"
              title="Open saved subtitle draft"
            >
              <option value="">Open draft...</option>
              {draftFiles.map((d) => (
                <option key={d.path} value={d.path}>
                  {d.name.replace(/\.subdraft\.json$/i, '')}
                </option>
              ))}
            </Select>
          )}
        </>
      }
    >
      {/* Top Transcribe Bar: Drop Voice/Video -> Select SRT / Alpha .mov -> Generate */}
      <form onSubmit={handleTranscribe} className="shrink-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <DropZone
            active={dragActive}
            className="flex-1 min-w-[210px] px-2.5 py-1.5 flex items-center justify-between gap-2"
          >
            {sourceFile ? (
              <div className="flex items-center gap-1.5 min-w-0">
                {sourceFile.kind === 'video' ? (
                  <Film className="w-3.5 h-3.5 text-info shrink-0" />
                ) : (
                  <Music className="w-3.5 h-3.5 text-warning shrink-0" />
                )}
                <span className="text-xs text-ink truncate" title={sourceFile.path}>
                  {sourceFile.name}
                </span>
                <IconButton
                  variant="ghost"
                  size="xs"
                  onClick={() => setSourceFile(null)}
                  title="Clear clip"
                >
                  <X className="w-3 h-3" />
                </IconButton>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-xs text-ink-muted min-w-0">
                <UploadCloud className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Drop voice/audio or video clip here</span>
              </div>
            )}

            {mediaFiles.length > 0 && (
              <Select
                size="xs"
                value={sourceFile?.path || ''}
                onChange={(e) => {
                  const found = mediaFiles.find((f) => f.path === e.target.value)
                  setSourceFile(found || null)
                  setError('')
                }}
                className="max-w-[175px]"
              >
                <option value="">Pick voice / video...</option>
                {mediaFiles.map((f) => (
                  <option key={f.path} value={f.path}>
                    {f.name}
                  </option>
                ))}
              </Select>
            )}
          </DropZone>

          {/* Output Format Dropdown: SRT / SRT + Alpha .mov / Alpha .mov */}
          <Select
            size="sm"
            value={exportMode}
            onChange={(e) => setExportMode(e.target.value)}
            title="Choose output format: .srt, transparent DaVinci .mov, or both"
          >
            {EXPORT_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>

          <Button
            type="submit"
            variant="primary"
            size="md"
            icon={Sparkles}
            loading={submitting}
            disabled={submitting || !sourceFile}
            className="shrink-0"
          >
            Generate
          </Button>
        </div>

        {/* Secondary Compact Settings Row: Model, Language, Canvas Ratio, Words/Cue, Destination */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <Select
            size="xs"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            title="Whisper model size (downloaded once into cache/hf/whisper/)"
          >
            {(status?.models || [
              { id: 'tiny', label: 'Tiny (Fastest)' },
              { id: 'base', label: 'Base (Very Fast)' },
              { id: 'small', label: 'Small (Balanced)' },
              { id: 'medium', label: 'Medium (Accurate)' },
              { id: 'large-v3-turbo', label: 'Large-v3 Turbo (Best)' },
            ]).map((m) => (
              <option key={m.id} value={m.id}>
                {cachedSet.has(m.id) ? '✓ ' : ''}
                {m.label}
              </option>
            ))}
          </Select>

          <Select
            size="xs"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            title="Spoken language (Auto Detect supports English, Bangla, Hindi, etc.)"
          >
            {(status?.languages || [
              { id: 'auto', label: 'Auto Detect' },
              { id: 'en', label: 'English' },
              { id: 'bn', label: 'Bengali (বাংলা)' },
            ]).map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </Select>

          <Select
            size="xs"
            value={canvasKey}
            onChange={(e) => setCanvasKey(e.target.value)}
            title="Canvas aspect ratio for transparent .mov export"
          >
            {CANVAS_PRESETS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>

          <Select
            size="xs"
            value={String(maxWords)}
            onChange={(e) => setMaxWords(parseInt(e.target.value, 10))}
            title="Maximum words per subtitle line"
          >
            <option value="3">3 words / line (Shorts)</option>
            <option value="5">5 words / line</option>
            <option value="7">7 words / line (YouTube)</option>
            <option value="10">10 words / line</option>
          </Select>

          <Select
            size="xs"
            value={targetFolder}
            onChange={(e) => setTargetFolder(e.target.value)}
            title="Target project folder"
          >
            {subtitleFolders.map((f) => (
              <option key={f.path} value={f.path}>
                {f.label}
              </option>
            ))}
          </Select>

          <Input
            size="xs"
            value={outputStem}
            onChange={(e) => setOutputStem(e.target.value)}
            placeholder="filename (optional)"
            className="w-32"
          />
        </div>
      </form>

      {/* Live Background Whisper & Alpha .mov Render Queue */}
      {jobs.length > 0 && (
        <div className="shrink-0 space-y-1">
          <div className="flex items-center justify-between text-[10px] text-ink-muted">
            <span>Subtitle Queue ({jobs.length})</span>
            {jobs.some((j) => ['completed', 'error', 'cancelled'].includes(j.status)) && (
              <button
                type="button"
                onClick={handleClearJobs}
                className="hover:text-ink cursor-pointer transition-colors"
              >
                Clear
              </button>
            )}
          </div>

          <div className="space-y-1 max-h-[100px] studio-scroll pr-0.5">
            {jobs.slice(0, 5).map((job) => {
              const running = [
                'queued',
                'extracting',
                'transcribing',
                'exporting',
                'rendering',
              ].includes(job.status)
              return (
                <div
                  key={job.job_id}
                  className="rounded-[var(--radius-xs)] border border-line-subtle bg-input px-2.5 py-1.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {job.status === 'completed' ? (
                        <CheckCircle2 className="w-3 h-3 text-accent shrink-0" />
                      ) : job.status === 'error' ? (
                        <AlertCircle className="w-3 h-3 text-danger shrink-0" />
                      ) : running ? (
                        <Loader2 className="w-3 h-3 text-info animate-spin shrink-0" />
                      ) : (
                        <XCircle className="w-3 h-3 text-ink-muted shrink-0" />
                      )}
                      <span className="font-medium text-ink truncate">{job.title}</span>
                      {job.detail && (
                        <span className="text-[10px] text-ink-muted truncate hidden sm:inline">
                          · {job.detail}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {job.srt_file && (
                        <Badge tone="accent" mono size="xxs">
                          SRT
                        </Badge>
                      )}
                      {job.mov_file && (
                        <Badge tone="purple" mono size="xxs">
                          ALPHA .MOV
                        </Badge>
                      )}
                      {job.draft_path && job.status === 'completed' && (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => loadDraftByPath(job.draft_path)}
                          className="text-[10px]"
                        >
                          Edit
                        </Button>
                      )}
                      {running && (
                        <>
                          <span className="text-[10px] font-mono text-info">
                            {Math.round(Number(job.percent || 0))}%
                          </span>
                          <IconButton
                            variant="ghost"
                            size="xs"
                            onClick={() => handleCancelJob(job.job_id)}
                            title="Cancel job"
                            className="hover:text-danger"
                          >
                            <XCircle className="w-3 h-3" />
                          </IconButton>
                        </>
                      )}
                    </div>
                  </div>
                  {running && <ProgressBar value={job.percent} tone="info" height="h-1" />}
                  {job.error && (
                    <p className="text-[10px] text-danger break-words">{job.error}</p>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Interactive WYSIWYG Subtitle Studio (Split Canvas + Style Presets + Word Editor) */}
      {draft && (
        <div className="flex-1 min-h-0 pt-2 border-t border-line-subtle grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Left 6 cols: Live Synced Preview Canvas + SQLite Presets & 9-Point Alignment */}
          <div className="lg:col-span-6 flex flex-col gap-2 min-h-0">
            <PreviewCanvas
              draft={draft}
              sourceItem={matchedDraftSource}
              currentTime={currentTime}
              onTimeChange={setCurrentTime}
              seekTarget={seekTarget}
            />
            <PresetPanel
              style={activeStyle}
              presets={presets}
              onChangeStyle={handleUpdateStyle}
              onApplyPreset={handleApplyPreset}
              onSavePreset={handleSavePreset}
              onDeletePreset={handleDeletePreset}
            />
          </div>

          {/* Right 6 cols: Word & Cue Editor + Save Draft & Re-Export (.srt / Alpha .mov) */}
          <div className="lg:col-span-6 flex flex-col gap-2 min-h-0 lg:border-l lg:border-line-subtle lg:pl-3">
            <SegmentEditor
              segments={draft.segments}
              currentTime={currentTime}
              onSeek={(t) => setSeekTarget({ time: t, seq: Date.now() })}
              onUpdateSegmentText={handleUpdateSegmentText}
              onToggleWordStyle={handleToggleWordStyle}
              onDeleteSegment={handleDeleteSegment}
            />

            <div className="shrink-0 pt-1.5 border-t border-line-subtle flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="secondary"
                size="xs"
                icon={Save}
                loading={savingDraft}
                disabled={!draftDirty || savingDraft || !draftPath}
                onClick={handleSaveDraft}
              >
                {draftDirty ? 'Save Draft*' : 'Draft Saved'}
              </Button>

              <div className="flex items-center gap-1.5">
                <Select
                  size="xs"
                  value={reExportMode}
                  onChange={(e) => setReExportMode(e.target.value)}
                  title="Choose re-export format"
                >
                  {EXPORT_MODES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>

                <Button
                  variant="primary"
                  size="xs"
                  icon={Download}
                  loading={reExporting}
                  disabled={reExporting || !draft.segments?.length}
                  onClick={handleReExport}
                >
                  Export
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <Alert tone="error" compact className="shrink-0">
          {error}
        </Alert>
      )}
    </ToolDeckShell>
  )
}
