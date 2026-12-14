import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Clock,
  Film,
  Folder,
  FolderPlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
} from 'lucide-react'
import { API_URL } from '../../api/client.js'
import Modal from '../../components/ui/Modal.jsx'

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
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-zinc-800/80">
          <div className="space-y-1 min-w-0">
            <h1 className="text-lg font-semibold text-zinc-100 tracking-tight">Projects</h1>
            <div className="flex items-center gap-2 text-xs text-zinc-500 min-w-0">
              <span className="truncate font-mono" title={projectsRoot?.path || ''}>
                {projectsRoot?.path || projectsRoot?.name || 'StudioOS_Projects'}
              </span>
              <button
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 text-zinc-400 hover:text-emerald-400 shrink-0 cursor-pointer"
                title="Change projects storage folder"
              >
                <Settings className="w-3 h-3" />
                <span>Change</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {projects.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search projects..."
                  className="w-44 sm:w-52 pl-8 pr-2.5 py-1.5 rounded-[2px] border border-zinc-800 bg-zinc-900 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
                />
              </div>
            )}

            <button
              onClick={onRefresh}
              disabled={busy}
              title="Refresh projects"
              className="p-2 rounded-[2px] border border-zinc-800 bg-zinc-900 hover:border-zinc-700 text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            </button>

            <button
              onClick={openCreateDialog}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] border border-emerald-600/70 bg-emerald-600/20 hover:bg-emerald-600/30 text-xs font-medium text-emerald-300 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create New Project</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <button
            onClick={openCreateDialog}
            disabled={busy}
            className="group min-h-[132px] rounded-[3px] border border-dashed border-zinc-700/90 hover:border-emerald-500/70 bg-zinc-900/30 hover:bg-zinc-900/70 p-4 flex flex-col items-center justify-center gap-2 text-center transition-colors cursor-pointer"
          >
            <div className="w-9 h-9 rounded-[2px] border border-zinc-800 group-hover:border-emerald-600/60 bg-zinc-950 flex items-center justify-center">
              <FolderPlus className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <p className="text-xs font-medium text-zinc-200 group-hover:text-emerald-300">
                Create a New Project
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Auto-scaffolds YouTube studio folders
              </p>
            </div>
          </button>

          {filteredProjects.map((project) => {
            const stats = countStats(project.children)
            const dateLabel = formatDate(project.modified)

            return (
              <div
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
                className="group min-h-[132px] rounded-[3px] border border-zinc-800 hover:border-zinc-600 bg-zinc-900/50 hover:bg-zinc-900 p-4 flex flex-col justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-[2px] border border-zinc-800 bg-zinc-950 flex items-center justify-center shrink-0">
                      <Folder className="w-4 h-4 text-emerald-400" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-medium text-zinc-100 truncate group-hover:text-white">
                        {project.name}
                      </h2>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        {stats.folders} {stats.folders === 1 ? 'folder' : 'folders'} · {stats.files}{' '}
                        {stats.files === 1 ? 'file' : 'files'}
                      </p>
                    </div>
                  </div>

                  <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                    <button
                      onClick={(e) => handleRename(e, project)}
                      title="Rename project"
                      className="p-1 rounded-[2px] hover:bg-zinc-800 text-zinc-400 hover:text-sky-400 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={(e) => handleDelete(e, project)}
                      title="Delete project"
                      className="p-1 rounded-[2px] hover:bg-zinc-800 text-zinc-400 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/70 text-[11px] text-zinc-500">
                  <div className="flex items-center gap-2 min-w-0">
                    {stats.videos > 0 && (
                      <span className="inline-flex items-center gap-1 text-sky-400">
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

                  <span className="inline-flex items-center gap-1 text-zinc-400 group-hover:text-emerald-400 shrink-0">
                    <span>Open</span>
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </div>
            )
          })}
        </div>

        {projects.length > 0 && filteredProjects.length === 0 && (
          <div className="text-center py-8 text-xs text-zinc-500">
            No projects match &ldquo;{query}&rdquo;.
          </div>
        )}
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create New Project"
        icon={FolderPlus}
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleCreateSubmit} className="p-4 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs text-zinc-300">Project Name</label>
            <input
              ref={inputRef}
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. YouTube_Episode_01"
              className="w-full px-2.5 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
            <p className="text-[11px] text-zinc-500 truncate">
              Will be created inside {projectsRoot?.name || 'StudioOS_Projects'}/
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-xs text-zinc-300">Folder Structure</label>
            <div className="grid grid-cols-2 gap-2">
              {(templates.length > 0
                ? templates
                : [
                    {
                      id: 'youtube',
                      label: 'YouTube Video Studio',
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
                    className={`p-2.5 rounded-[2px] border text-left cursor-pointer transition-colors ${
                      active
                        ? 'border-emerald-600/70 bg-emerald-600/15 text-emerald-200'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    <p className="text-xs font-medium">{tpl.label}</p>
                    <p className="text-[10px] text-zinc-500 mt-0.5">
                      {tpl.folders.length > 0 ? `${tpl.folders.length} starter folders` : 'Blank folder'}
                    </p>
                  </button>
                )
              })}
            </div>

            {selectedTemplate === 'youtube' && (
              <div className="rounded-[2px] border border-zinc-800 bg-zinc-950 p-2.5 text-[11px] text-zinc-400 space-y-1">
                <p className="text-zinc-500 uppercase tracking-wide text-[10px]">
                  Auto-created folders
                </p>
                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono text-[10px] text-zinc-300">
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
            <div className="rounded-[2px] border border-red-900/70 bg-red-950/40 px-2.5 py-1.5 text-xs text-red-300">
              {createError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-3 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-1.5 rounded-[2px] border border-emerald-600/70 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-50 text-xs font-medium text-emerald-300 cursor-pointer"
            >
              {busy ? 'Creating...' : 'Create & Open'}
            </button>
          </div>
        </form>
      </Modal>
    </main>
  )
}
