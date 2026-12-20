import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Clock,
  Film,
  Folder,
  FolderPlus,
  HardDrive,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
} from 'lucide-react'
import { API_URL, formatBytes } from '../../api/client.js'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  Input,
  Modal,
  SearchInput,
} from '../../components/ui'

function countStats(children = []) {
  let folders = 0
  let files = 0
  let videos = 0
  for (const child of children) {
    if (child.type === 'folder') {
      folders += 1
      const sub = countStats(child.children)
      folders += sub.folders
      files += sub.files
      videos += sub.videos
    } else {
      files += 1
      if (child.kind === 'video') videos += 1
    }
  }
  return { folders, files, videos }
}

function formatDate(unixSeconds) {
  if (!unixSeconds) return ''
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(unixSeconds * 1000))
  } catch {
    return ''
  }
}

export default function ProjectHub({
  projects,
  projectsRoot,
  onOpenProject,
  onRefresh,
  onOpenSettings,
}) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [selectedTemplate, setSelectedTemplate] = useState('youtube')
  const [templates, setTemplates] = useState([])
  const [createError, setCreateError] = useState('')
  const inputRef = useRef(null)

  useEffect(() => {
    fetch(`${API_URL}/api/projects/templates`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.templates?.length) setTemplates(data.templates)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (createOpen) setTimeout(() => inputRef.current?.focus(), 0)
  }, [createOpen])

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = q
      ? projects.filter((p) => p.name.toLowerCase().includes(q))
      : projects
    return [...list].sort((a, b) => (b.modified || 0) - (a.modified || 0))
  }, [projects, query])

  const openCreateDialog = () => {
    setNewName('')
    setSelectedTemplate('youtube')
    setCreateError('')
    setCreateOpen(true)
  }

  const handleCreateSubmit = async (e) => {
    e.preventDefault()
    const trimmed = newName.trim()
    if (!trimmed) {
      setCreateError('Please enter a project name.')
      return
    }
    if (trimmed.includes('/') || trimmed.includes('\\') || trimmed === '.' || trimmed === '..') {
      setCreateError('Project name cannot contain slashes or dots only.')
      return
    }

    setBusy(true)
    setCreateError('')
    try {
      const res = await fetch(`${API_URL}/api/projects/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, template: selectedTemplate }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to create project')

      setCreateOpen(false)
      await onRefresh()
      onOpenProject(data.path)
    } catch (err) {
      setCreateError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const handleRename = async (e, project) => {
    e.stopPropagation()
    const renamed = window.prompt(`Rename project "${project.name}" to:`, project.name)
    if (!renamed || !renamed.trim() || renamed.trim() === project.name) return

    setBusy(true)
    try {
      const res = await fetch(`${API_URL}/api/projects/rename`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ old_path: project.path, new_name: renamed.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Rename failed')
      await onRefresh()
    } catch (err) {
      window.alert(err.message)
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (e, project) => {
    e.stopPropagation()
    if (!window.confirm(`Delete project "${project.name}" and everything inside it?`)) return

    setBusy(true)
    try {
      const res = await fetch(
        `${API_URL}/api/projects/item?path=${encodeURIComponent(project.path)}`,
        { method: 'DELETE' }
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Delete failed')
      await onRefresh()
    } catch (err) {
      window.alert(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex-1 overflow-y-auto p-6 lg:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-line-subtle">
          <div className="space-y-1 min-w-0">
            <h1 className="text-lg font-semibold text-ink tracking-tight">Projects</h1>
            <div className="flex items-center gap-2 text-xs text-ink-muted min-w-0">
              <span className="truncate font-mono" title={projectsRoot?.path || ''}>
                {projectsRoot?.path || projectsRoot?.name || 'Fstudio_Projects'}
              </span>
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 text-ink-2 hover:text-accent shrink-0 cursor-pointer transition-colors"
                title="Change projects storage folder"
              >
                <Settings className="w-3 h-3" />
                <span>Change</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {projects.length > 0 && (
              <SearchInput
                size="sm"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search projects..."
                className="w-44 sm:w-52"
              />
            )}

            <IconButton
              variant="ghost"
              size="md"
              onClick={onRefresh}
              disabled={busy}
              title="Refresh projects"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            </IconButton>

            <Button variant="primary" size="md" icon={Plus} onClick={openCreateDialog} disabled={busy}>
              <span>New Project</span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={openCreateDialog}
            disabled={busy}
            className="group min-h-[138px] rounded-[var(--radius-md)] border border-dashed border-line hover:border-accent bg-panel hover:bg-elevated p-5 flex flex-col items-center justify-center gap-2.5 text-center transition-all cursor-pointer"
          >
            <div
              className="w-10 h-10 rounded-[var(--radius-sm)] flex items-center justify-center transition-transform group-hover:scale-105"
              style={{ backgroundColor: 'var(--accent-soft)' }}
            >
              <FolderPlus className="w-4 h-4 text-accent" />
            </div>
            <div>
              <p className="text-xs font-semibold text-ink group-hover:text-accent transition-colors">
                Create a New Project
              </p>
              <p className="text-[11px] text-ink-muted mt-0.5">
                Auto-scaffolds studio folders
              </p>
            </div>
          </button>

          {filteredProjects.map((project) => {
            const stats = countStats(project.children)
            const dateLabel = formatDate(project.modified)

            return (
              <Card
                key={project.path}
                onClick={() => onOpenProject(project.path)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onOpenProject(project.path)
                  }
                }}
                className="group min-h-[138px] rounded-[var(--radius-md)] p-4 flex flex-col justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-[var(--radius-sm)] flex items-center justify-center shrink-0"
                      style={{ backgroundColor: 'var(--accent-soft)' }}
                    >
                      <Folder className="w-4 h-4 text-accent" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-medium text-ink truncate">{project.name}</h2>
                      <p className="text-[11px] text-ink-muted mt-0.5">
                        {stats.folders} {stats.folders === 1 ? 'folder' : 'folders'} · {stats.files}{' '}
                        {stats.files === 1 ? 'file' : 'files'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity shrink-0">
                    <IconButton
                      variant="ghost"
                      size="xs"
                      onClick={(e) => handleRename(e, project)}
                      title="Rename project"
                      className="hover:text-info"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </IconButton>
                    <IconButton
                      variant="ghost"
                      size="xs"
                      onClick={(e) => handleDelete(e, project)}
                      title="Delete project"
                      className="hover:text-danger"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconButton>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-line-subtle text-[11px] text-ink-muted">
                  <div className="flex items-center gap-2 min-w-0">
                    {typeof project.size_bytes === 'number' && (
                      <Badge
                        tone="neutral"
                        mono
                        size="xxs"
                        className="shrink-0"
                        title={`Total project size: ${formatBytes(project.size_bytes)}`}
                      >
                        <HardDrive className="w-2.5 h-2.5 text-accent" />
                        {formatBytes(project.size_bytes)}
                      </Badge>
                    )}
                    {stats.videos > 0 && (
                      <span className="inline-flex items-center gap-1 text-info shrink-0">
                        <Film className="w-3 h-3" />
                        {stats.videos}
                      </span>
                    )}
                    {dateLabel && (
                      <span className="inline-flex items-center gap-1 truncate">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span className="truncate">{dateLabel}</span>
                      </span>
                    )}
                  </div>

                  <span className="inline-flex items-center gap-1 text-ink-2 group-hover:text-accent shrink-0 transition-colors">
                    <span>Open</span>
                    <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </div>
              </Card>
            )
          })}
        </div>

        {projects.length > 0 && filteredProjects.length === 0 && (
          <EmptyState compact dashed={false} title={`No projects match "${query}".`} />
        )}
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create New Project"
        icon={FolderPlus}
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleCreateSubmit} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-ink-2">Project Name</label>
            <Input
              ref={inputRef}
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. YouTube_Episode_01"
              className="w-full"
            />
            <p className="text-[11px] text-ink-muted truncate">
              Will be created inside {projectsRoot?.name || 'Fstudio_Projects'}/
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-ink-2">Folder Structure</label>
            <div className="grid grid-cols-2 gap-2">
              {(templates.length > 0
                ? templates
                : [
                    {
                      id: 'youtube',
                      label: 'YouTube Studio',
                      folders: [
                        '01_Scripts_and_Prompts',
                        '02_Videos',
                        '03_Audio',
                        '04_Images_and_Thumbnails',
                        '05_Subtitles',
                        '06_Exports',
                      ],
                    },
                    { id: 'empty', label: 'Empty Project', folders: [] },
                  ]
              ).map((tpl) => {
                const active = selectedTemplate === tpl.id
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setSelectedTemplate(tpl.id)}
                    className={`p-3 rounded-[var(--radius-sm)] border text-left cursor-pointer transition-all ${
                      active
                        ? 'studio-badge-accent'
                        : 'border-line-subtle bg-input text-ink-2 hover:border-line hover:text-ink'
                    }`}
                  >
                    <p className="text-xs font-medium">{tpl.label}</p>
                    <p className="text-[10px] text-ink-muted mt-0.5">
                      {tpl.folders.length > 0 ? `${tpl.folders.length} starter folders` : 'Blank folder'}
                    </p>
                  </button>
                )
              })}
            </div>

            {selectedTemplate === 'youtube' && (
              <div className="rounded-[var(--radius-sm)] border border-line-subtle bg-input p-3 text-[11px] text-ink-2 space-y-1">
                <p className="text-ink-muted uppercase tracking-wide text-[10px]">
                  Auto-created folders
                </p>
                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono text-[10px] text-ink-2">
                  <span>01_Scripts_and_Prompts</span>
                  <span>02_Videos (Raw/B-Roll/DL)</span>
                  <span>03_Audio (VO/Music/SFX)</span>
                  <span>04_Images_and_Thumbnails</span>
                  <span>05_Subtitles</span>
                  <span>06_Exports</span>
                </div>
              </div>
            )}
          </div>

          {createError && (
            <Alert tone="error" compact>
              {createError}
            </Alert>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" size="md" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="md" loading={busy} disabled={busy}>
              {busy ? 'Creating...' : 'Create & Open'}
            </Button>
          </div>
        </form>
      </Modal>
    </main>
  )
}
