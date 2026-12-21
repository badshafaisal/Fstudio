import { useEffect, useRef, useState } from 'react'
import { Cloud, FolderOpen, FolderPlus, HardDrive, Link2 } from 'lucide-react'
import { API_URL } from '../../api/client.js'
import { Alert, Button, Input, Modal, PillTabs } from '../../components/ui'
import DirectoryPickerPanel from './DirectoryPickerPanel.jsx'

const MODAL_TABS = [
  { id: 'create', label: 'New Project' },
  { id: 'link', label: 'Link Existing Folder' },
]

const LOCATION_MODES = [
  { id: 'default', label: 'Default Folder' },
  { id: 'custom', label: 'Custom / Google Drive (rclone)' },
]

export default function CreateProjectModal({
  open,
  onClose,
  projectsRoot,
  cloudMounts = [],
  templates = [],
  onCreated,
}) {
  const [mode, setMode] = useState('create')
  const [newName, setNewName] = useState('')
  const [selectedTemplate, setSelectedTemplate] = useState('youtube')
  const [locationMode, setLocationMode] = useState('default')
  const [customParentDir, setCustomParentDir] = useState('')
  const [linkFolderPath, setLinkFolderPath] = useState('')
  const [browserOpen, setBrowserOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef(null)

  useEffect(() => {
    if (!open) return
    setMode('create')
    setNewName('')
    setSelectedTemplate('youtube')
    setLocationMode('default')
    setCustomParentDir(cloudMounts[0]?.path || '')
    setLinkFolderPath(cloudMounts[0]?.path || '')
    setBrowserOpen(false)
    setError('')
    setTimeout(() => inputRef.current?.focus(), 0)
  }, [open, cloudMounts])

  const templateList =
    templates.length > 0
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

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')

    if (mode === 'link') {
      const target = linkFolderPath.trim()
      if (!target) {
        setError('Choose or enter an existing folder path to link.')
        return
      }
      setBusy(true)
      try {
        const res = await fetch(`${API_URL}/api/projects/link`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ folder_path: target }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.detail || 'Could not link folder')
        onClose?.()
        await onCreated?.(data.path)
      } catch (err) {
        setError(err.message)
      } finally {
        setBusy(false)
      }
      return
    }

    const trimmed = newName.trim()
    if (!trimmed) {
      setError('Please enter a project name.')
      return
    }
    if (trimmed.includes('/') || trimmed.includes('\\') || trimmed === '.' || trimmed === '..') {
      setError('Project name cannot contain slashes or dots only.')
      return
    }
    const parentDir = locationMode === 'custom' ? customParentDir.trim() : ''
    if (locationMode === 'custom' && !parentDir) {
      setError('Pick a custom folder or rclone Google Drive path (or switch back to Default Folder).')
      return
    }

    setBusy(true)
    try {
      const res = await fetch(`${API_URL}/api/projects/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          template: selectedTemplate,
          parent_dir: parentDir,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to create project')
      onClose?.()
      await onCreated?.(data.path)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={mode === 'link' ? 'Link Existing Project Folder' : 'Create New Project'}
      icon={mode === 'link' ? Link2 : FolderPlus}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <PillTabs
          segmented
          fullWidth
          options={MODAL_TABS}
          value={mode}
          onChange={(next) => {
            setMode(next)
            setBrowserOpen(false)
            setError('')
          }}
        />

        {mode === 'create' ? (
          <>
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
            </div>

            {/* Storage Location Selector (Default Preferences vs Custom / Google Drive rclone) */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-ink-2">Save Location</label>
              <PillTabs
                segmented
                fullWidth
                options={LOCATION_MODES}
                value={locationMode}
                onChange={(next) => {
                  setLocationMode(next)
                  setBrowserOpen(false)
                  setError('')
                }}
              />

              {locationMode === 'default' ? (
                <div className="px-2.5 py-2 rounded-[var(--radius-xs)] border border-line-subtle bg-input flex items-center gap-2 text-[11px] text-ink-2">
                  <HardDrive className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="font-mono truncate" title={projectsRoot?.path || ''}>
                    {projectsRoot?.path || projectsRoot?.name || 'Fstudio_Projects'}/
                    {newName.trim() || '<project>'}
                  </span>
                </div>
              ) : (
                <div className="space-y-2">
                  {cloudMounts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {cloudMounts.map((m) => (
                        <Button
                          key={m.path}
                          size="xs"
                          variant={customParentDir === m.path ? 'primary' : 'info'}
                          icon={Cloud}
                          onClick={() => {
                            setCustomParentDir(m.path)
                            setBrowserOpen(false)
                          }}
                          title={m.path}
                        >
                          {m.label}
                        </Button>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <Input
                      size="sm"
                      type="text"
                      value={customParentDir}
                      onChange={(e) => setCustomParentDir(e.target.value)}
                      placeholder="/mnt/gdrive/Fstudio_Projects or /path/to/folder"
                      className="flex-1 font-mono"
                    />
                    <Button
                      size="sm"
                      variant={browserOpen ? 'primary' : 'secondary'}
                      icon={FolderOpen}
                      onClick={() => setBrowserOpen((o) => !o)}
                    >
                      Browse
                    </Button>
                  </div>

                  {browserOpen && (
                    <DirectoryPickerPanel
                      initialPath={customParentDir}
                      selectLabel="Save Inside Here"
                      onSelect={(picked) => {
                        setCustomParentDir(picked)
                        setBrowserOpen(false)
                      }}
                      onClose={() => setBrowserOpen(false)}
                    />
                  )}

                  <p className="text-[10px] text-ink-muted leading-relaxed">
                    Previews &amp; thumbnails still cache locally on SSD for instant speed, while project files save directly to your chosen folder or rclone Google Drive mount.
                  </p>
                </div>
              )}
            </div>

            {/* Folder Structure Template */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-ink-2">Folder Structure</label>
              <div className="grid grid-cols-2 gap-2">
                {templateList.map((tpl) => {
                  const active = selectedTemplate === tpl.id
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setSelectedTemplate(tpl.id)}
                      className={`p-2.5 rounded-[var(--radius-sm)] border text-left cursor-pointer transition-all ${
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
            </div>
          </>
        ) : (
          <div className="space-y-2.5">
            <p className="text-[11px] text-ink-2 leading-relaxed">
              Connect an existing folder (e.g. on an <span className="font-mono">rclone</span> Google Drive mount or external SSD) directly into Fstudio without copying any files.
            </p>

            {cloudMounts.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {cloudMounts.map((m) => (
                  <Button
                    key={m.path}
                    size="xs"
                    variant="info"
                    icon={Cloud}
                    onClick={() => {
                      setLinkFolderPath(m.path)
                      setBrowserOpen(true)
                    }}
                    title={`Browse inside ${m.path}`}
                  >
                    Browse {m.label}
                  </Button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <Input
                size="sm"
                type="text"
                value={linkFolderPath}
                onChange={(e) => setLinkFolderPath(e.target.value)}
                placeholder="/mnt/gdrive/My_Existing_Project"
                className="flex-1 font-mono"
              />
              <Button
                size="sm"
                variant={browserOpen ? 'primary' : 'secondary'}
                icon={FolderOpen}
                onClick={() => setBrowserOpen((o) => !o)}
              >
                Browse
              </Button>
            </div>

            {browserOpen && (
              <DirectoryPickerPanel
                initialPath={linkFolderPath}
                selectLabel="Link This Folder"
                onSelect={(picked) => {
                  setLinkFolderPath(picked)
                  setBrowserOpen(false)
                }}
                onClose={() => setBrowserOpen(false)}
              />
            )}
          </div>
        )}

        {error && (
          <Alert tone="error" compact>
            {error}
          </Alert>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" size="md" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="md" loading={busy} disabled={busy}>
            {busy
              ? mode === 'link'
                ? 'Linking...'
                : 'Creating...'
              : mode === 'link'
              ? 'Link & Open'
              : 'Create & Open'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
