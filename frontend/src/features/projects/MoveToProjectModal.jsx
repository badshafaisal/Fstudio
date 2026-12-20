import { useEffect, useMemo, useState } from 'react'
import { FolderInput } from 'lucide-react'
import { API_URL } from '../../api/client.js'
import { Alert, Button, FormField, MediaKindIcon, Modal, Select } from '../../components/ui'

function collectProjectFolders(projectNode) {
  if (!projectNode) return []
  const list = [{ label: `${projectNode.name} (Root)`, path: projectNode.path }]
  const walk = (node, prefix = '') => {
    for (const child of node.children || []) {
      if (child.type !== 'folder' || child.name.startsWith('.')) continue
      const label = prefix ? `${prefix}/${child.name}` : child.name
      list.push({ label, path: child.path })
      walk(child, label)
    }
  }
  walk(projectNode)
  return list
}

const DEFAULT_SUB_BY_KIND = {
  video: ['02_Videos/Downloads', '02_Videos'],
  audio: ['03_Audio/Music', '03_Audio'],
  image: ['04_Images_and_Thumbnails/Assets', '04_Images_and_Thumbnails'],
  subtitle: ['05_Subtitles'],
  text: ['01_Scripts_and_Prompts'],
}

function pickSmartFolder(targetProject, item, currentProjectPath) {
  if (!targetProject) return ''
  const folders = collectProjectFolders(targetProject)
  const pathSet = new Set(folders.map((f) => f.path))

  // 1. Try preserving the exact relative subfolder path (e.g. 02_Videos/Downloads -> 02_Videos/Downloads)
  if (item?.path && currentProjectPath && item.path.startsWith(`${currentProjectPath}/`)) {
    const relInside = item.path.slice(currentProjectPath.length + 1)
    const parts = relInside.split('/')
    if (parts.length > 1) {
      const relParent = parts.slice(0, -1).join('/')
      const exactCandidate = `${targetProject.path}/${relParent}`
      if (pathSet.has(exactCandidate)) return exactCandidate
    }
  }

  // 2. Fallback to standard folder matching media kind
  for (const rel of DEFAULT_SUB_BY_KIND[item?.kind] || []) {
    const candidate = `${targetProject.path}/${rel}`
    if (pathSet.has(candidate)) return candidate
  }
  return targetProject.path
}

export default function MoveToProjectModal({
  item,
  projects = [],
  currentProjectPath = '',
  onClose,
  onMoved,
}) {
  const [targetProjectPath, setTargetProjectPath] = useState('')
  const [targetFolder, setTargetFolder] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!item || projects.length === 0) return
    const other = projects.find((p) => p.path !== currentProjectPath)
    const initialProj = other || projects[0]
    setTargetProjectPath(initialProj.path)
    setTargetFolder(pickSmartFolder(initialProj, item, currentProjectPath))
    setError('')
  }, [item, projects, currentProjectPath])

  const selectedProject = useMemo(
    () => projects.find((p) => p.path === targetProjectPath) || null,
    [projects, targetProjectPath]
  )

  const folderOptions = useMemo(() => {
    const all = collectProjectFolders(selectedProject)
    if (!item || item.type !== 'folder') return all
    return all.filter((f) => f.path !== item.path && !f.path.startsWith(`${item.path}/`))
  }, [selectedProject, item])

  const handleProjectChange = (nextProjPath) => {
    setTargetProjectPath(nextProjPath)
    const nextProj = projects.find((p) => p.path === nextProjPath)
    setTargetFolder(pickSmartFolder(nextProj, item, currentProjectPath))
    setError('')
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!item?.path || !targetFolder) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/projects/move`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_path: item.path,
          target_folder: targetFolder,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Could not move item')
      await onMoved?.({
        item,
        oldPath: item.path,
        newPath: data.path,
        targetProjectName: selectedProject?.name || targetProjectPath,
        targetFolder,
      })
      onClose?.()
    } catch (err) {
      setError(err.message || 'Move failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={Boolean(item)}
      onClose={busy ? () => {} : onClose}
      title="Move to Another Project / Folder"
      icon={FolderInput}
      maxWidth="max-w-sm"
    >
      {item && (
        <form onSubmit={handleSubmit} className="p-4 space-y-3.5">
          <div className="px-3 py-2 rounded-[var(--radius-xs)] border border-line-subtle bg-input flex items-center gap-2 min-w-0">
            <MediaKindIcon kind={item.type === 'folder' ? 'folder' : item.kind} className="w-4 h-4 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink truncate" title={item.name}>
                {item.name}
              </p>
              <p className="text-[10px] font-mono text-ink-muted truncate" title={item.path}>
                {item.path}
              </p>
            </div>
          </div>

          <FormField label="Destination Project" htmlFor="move-target-project">
            <Select
              id="move-target-project"
              size="sm"
              fullWidth
              value={targetProjectPath}
              onChange={(e) => handleProjectChange(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.path} value={p.path}>
                  {p.name}
                  {p.path === currentProjectPath ? ' (Current)' : ''}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label="Destination Folder" htmlFor="move-target-folder">
            <Select
              id="move-target-folder"
              size="sm"
              fullWidth
              value={targetFolder}
              onChange={(e) => setTargetFolder(e.target.value)}
            >
              {folderOptions.map((f) => (
                <option key={f.path} value={f.path}>
                  {f.label}
                </option>
              ))}
            </Select>
          </FormField>

          {error && (
            <Alert tone="error" compact>
              {error}
            </Alert>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              icon={FolderInput}
              loading={busy}
              disabled={busy || !targetFolder}
            >
              Move Here
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
