import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Clock,
  Cloud,
  CloudOff,
  Film,
  Folder,
  FolderPlus,
  HardDrive,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  Unlink2,
} from 'lucide-react'
import { API_URL, formatBytes } from '../../api/client.js'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  SearchInput,
} from '../../components/ui'
import CreateProjectModal from './CreateProjectModal.jsx'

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
  cloudMounts = [],
  onOpenProject,
  onRefresh,
  onOpenSettings,
}) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [templates, setTemplates] = useState([])

  useEffect(() => {
    fetch(`${API_URL}/api/projects/templates`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.templates?.length) setTemplates(data.templates)
      })
      .catch(() => {})
  }, [])

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = q
      ? projects.filter((p) => p.name.toLowerCase().includes(q))
      : projects
    return [...list].sort((a, b) => (b.modified || 0) - (a.modified || 0))
  }, [projects, query])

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

  const handleUnlink = async (e, project) => {
    e.stopPropagation()
    if (
      !window.confirm(
        `Unlink "${project.name}" from Fstudio? Your files at "${project.abs_path}" will NOT be deleted.`
      )
    ) {
      return
    }
    setBusy(true)
    try {
      const res = await fetch(
        `${API_URL}/api/projects/unlink?path=${encodeURIComponent(project.path)}`,
        { method: 'DELETE' }
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Unlink failed')
      await onRefresh()
    } catch (err) {
      window.alert(err.message)
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (e, project) => {
    e.stopPropagation()
    const extra = project.is_external
      ? `\n\nLocation: ${project.abs_path}\n(Tip: Use Unlink instead if you only want to remove it from Fstudio without deleting files.)`
      : ''
    if (!window.confirm(`Permanently delete project "${project.name}" and everything inside it?${extra}`)) return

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
            <div className="flex items-center gap-2 text-xs text-ink-muted min-w-0 flex-wrap">
              <span className="truncate font-mono" title={projectsRoot?.path || ''}>
                {projectsRoot?.path || projectsRoot?.name || 'Fstudio_Projects'}
              </span>
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 text-ink-2 hover:text-accent shrink-0 cursor-pointer transition-colors"
                title="Change default projects storage folder"
              >
                <Settings className="w-3 h-3" />
                <span>Change</span>
              </button>
              {cloudMounts.length > 0 && (
                <Badge tone="info" size="xxs" title={cloudMounts.map((m) => m.path).join(', ')}>
                  <Cloud className="w-2.5 h-2.5" />
                  {cloudMounts.length} Cloud/rclone mount{cloudMounts.length === 1 ? '' : 's'} detected
                </Badge>
              )}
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

            <Button variant="primary" size="md" icon={Plus} onClick={() => setCreateOpen(true)} disabled={busy}>
              <span>New Project</span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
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
                Create or Link Project
              </p>
              <p className="text-[11px] text-ink-muted mt-0.5">
                Local SSD or Google Drive (rclone)
              </p>
            </div>
          </button>

          {filteredProjects.map((project) => {
            const stats = countStats(project.children)
            const dateLabel = formatDate(project.modified)
            const isMounted = project.mounted !== false
            const isCloud = project.storage_type === 'rclone' || project.storage_type === 'cloud'

            return (
              <Card
                key={project.path}
                onClick={() => {
                  if (!isMounted) {
                    window.alert(
                      `Project "${project.name}" is currently unmounted/offline.\n\nExpected path: ${project.abs_path}\n\nMount your rclone/Google Drive folder and click Refresh.`
                    )
                    return
                  }
                  onOpenProject(project.path)
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    if (isMounted) onOpenProject(project.path)
                  }
                }}
                className={`group min-h-[138px] rounded-[var(--radius-md)] p-4 flex flex-col justify-between gap-3 cursor-pointer ${
                  !isMounted ? 'opacity-70' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-[var(--radius-sm)] flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: !isMounted
                          ? 'var(--warning-soft)'
                          : isCloud
                          ? 'var(--info-soft)'
                          : 'var(--accent-soft)',
                      }}
                    >
                      {!isMounted ? (
                        <CloudOff className="w-4 h-4 text-warning" />
                      ) : isCloud ? (
                        <Cloud className="w-4 h-4 text-info" />
                      ) : (
                        <Folder className="w-4 h-4 text-accent" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h2 className="text-sm font-medium text-ink truncate">{project.name}</h2>
                        {!isMounted ? (
                          <Badge tone="warning" size="xxs" className="shrink-0">
                            Offline
                          </Badge>
                        ) : isCloud ? (
                          <Badge tone="info" size="xxs" className="shrink-0" title={project.abs_path}>
                            {project.storage_type === 'rclone' ? 'rclone' : 'Cloud'}
                          </Badge>
                        ) : project.is_external ? (
                          <Badge tone="neutral" size="xxs" className="shrink-0" title={project.abs_path}>
                            Custom
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-[11px] text-ink-muted mt-0.5 truncate" title={project.abs_path || ''}>
                        {!isMounted
                          ? project.abs_path
                          : `${stats.folders} ${stats.folders === 1 ? 'folder' : 'folders'} · ${stats.files} ${
                              stats.files === 1 ? 'file' : 'files'
                            }`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity shrink-0">
                    {project.is_external && (
                      <IconButton
                        variant="ghost"
                        size="xs"
                        onClick={(e) => handleUnlink(e, project)}
                        title="Unlink from Fstudio (keeps files on Drive/disk)"
                        className="hover:text-warning"
                      >
                        <Unlink2 className="w-3.5 h-3.5" />
                      </IconButton>
                    )}
                    {isMounted && (
                      <IconButton
                        variant="ghost"
                        size="xs"
                        onClick={(e) => handleRename(e, project)}
                        title="Rename project"
                        className="hover:text-info"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </IconButton>
                    )}
                    <IconButton
                      variant="ghost"
                      size="xs"
                      onClick={(e) => handleDelete(e, project)}
                      title="Delete project permanently"
                      className="hover:text-danger"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconButton>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-line-subtle text-[11px] text-ink-muted">
                  <div className="flex items-center gap-2 min-w-0">
                    {isMounted && typeof project.size_bytes === 'number' && (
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
                    {isMounted && stats.videos > 0 && (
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
                    <span>{isMounted ? 'Open' : 'Unmounted'}</span>
                    {isMounted && (
                      <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                    )}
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

      <CreateProjectModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        projectsRoot={projectsRoot}
        cloudMounts={cloudMounts}
        templates={templates}
        onCreated={async (projectPath) => {
          await onRefresh()
          if (projectPath) onOpenProject(projectPath)
        }}
      />
    </main>
  )
}
