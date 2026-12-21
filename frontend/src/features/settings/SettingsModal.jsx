import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  Cloud,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Palette,
  RefreshCw,
  Settings,
} from 'lucide-react'
import { API_URL } from '../../api/client.js'
import { useModuleRegistry } from '../../core/moduleRuntime.jsx'
import ModuleSlot from '../../core/ModuleSlot.jsx'
import { Alert, Button, Checkbox, IconButton, Input, Modal, ThemeSwitcher } from '../../components/ui'
import ComputeSettingsCard from './ComputeSettingsCard.jsx'

export default function SettingsModal({ open, onClose, onSaved, theme, onChangeTheme }) {
  const { settingsModules } = useModuleRegistry()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [prefs, setPrefs] = useState(null)
  const [projectsInput, setProjectsInput] = useState('')
  const [createIfMissing, setCreateIfMissing] = useState(true)
  const [computeDevice, setComputeDevice] = useState('auto')
  const [cpuThreads, setCpuThreads] = useState(0)
  const [lowPriorityCpu, setLowPriorityCpu] = useState(true)
  const [error, setError] = useState('')

  // Reusable OS folder browser shared with dynamic module settings sections
  const [browserState, setBrowserState] = useState(null) // { label, accent, onPick }
  const [browsing, setBrowsing] = useState(false)
  const [browseData, setBrowseData] = useState(null)
  const [browseError, setBrowseError] = useState('')

  const saveHandlersRef = useRef(new Map())
  const registerSaveHandler = useCallback((id, fn) => {
    if (fn) saveHandlersRef.current.set(id, fn)
    else saveHandlersRef.current.delete(id)
  }, [])

  const loadPreferences = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/settings/preferences`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to load preferences')
      setPrefs(data)
      setProjectsInput(data.configured_projects_dir || data.projects_dir || '')
      setComputeDevice(data.preferred_compute_device || 'auto')
      setCpuThreads(Number(data.cpu_threads || 0))
      setLowPriorityCpu(data.low_priority_cpu !== false)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadDirectory = useCallback(async (targetPath = '') => {
    setBrowsing(true)
    setBrowseError('')
    try {
      const qs = targetPath ? `?path=${encodeURIComponent(targetPath)}` : ''
      const res = await fetch(`${API_URL}/api/settings/browse-dirs${qs}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to browse directory')
      setBrowseData(data)
    } catch (err) {
      setBrowseError(err.message)
    } finally {
      setBrowsing(false)
    }
  }, [])

  useEffect(() => {
    if (open) {
      setBrowserState(null)
      setBrowseError('')
      loadPreferences()
    }
  }, [open, loadPreferences])

  const openFolderBrowser = useCallback(
    ({ key, label, accent = 'text-accent', startPath = '', onPick }) => {
      setBrowserState((prev) => {
        if (prev?.key === key) return null
        loadDirectory(startPath)
        return { key, label, accent, onPick }
      })
    },
    [loadDirectory]
  )

  const handleSelectBrowsedFolder = (folderPath) => {
    if (!folderPath) return
    browserState?.onPick?.(folderPath)
    setBrowserState(null)
  }

  const handleCreateSubfolder = async () => {
    if (!browseData?.current_path) return
    const name = window.prompt(`Create new folder inside "${browseData.current_path}":`)
    if (!name || !name.trim()) return

    setBrowsing(true)
    setBrowseError('')
    try {
      const res = await fetch(`${API_URL}/api/settings/create-dir`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parent_path: browseData.current_path,
          name: name.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to create folder')
      browserState?.onPick?.(data.path)
      await loadDirectory(data.path)
    } catch (err) {
      setBrowseError(err.message)
      setBrowsing(false)
    }
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/settings/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projects_dir: projectsInput.trim(),
          create_if_missing: createIfMissing,
          preferred_compute_device: computeDevice,
          cpu_threads: Number(cpuThreads) || 0,
          low_priority_cpu: Boolean(lowPriorityCpu),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to save preferences')

      for (const fn of saveHandlersRef.current.values()) {
        await fn({ createIfMissing })
      }

      setPrefs(data)
      onSaved?.(data)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Preferences" icon={Settings} maxWidth="max-w-xl">
      <form onSubmit={handleSave} className="flex flex-col overflow-hidden">
        <div className="p-4 space-y-4 overflow-y-auto">
          {loading ? (
            <div className="py-8 text-center text-xs text-ink-muted">Loading preferences...</div>
          ) : (
            <>
              {/* Appearance / Theme */}
              {onChangeTheme && (
                <div className="pb-3.5 border-b border-line-subtle flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <label className="text-xs font-medium text-ink inline-flex items-center gap-1.5">
                      <Palette className="w-3.5 h-3.5 text-accent" />
                      <span>Appearance &amp; Theme</span>
                    </label>
                    <p className="text-[11px] text-ink-muted">
                      Instant Dark, Light, or warm Eye Care mode across the entire studio
                    </p>
                  </div>
                  <ThemeSwitcher theme={theme} onChange={onChangeTheme} showLabels />
                </div>
              )}

              {/* Projects Storage Folder */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-ink">Projects Storage Folder</label>
                  <span className="text-[11px] text-ink-muted">Where all projects are saved</span>
                </div>

                {prefs && (
                  <div className="rounded-[var(--radius-xs)] border border-line-subtle bg-input px-2.5 py-1.5 text-[11px] text-ink-2 flex items-center gap-2">
                    <span className="text-ink-muted shrink-0">Active:</span>
                    <span className="font-mono text-accent truncate" title={prefs.projects_dir}>
                      {prefs.projects_dir}
                    </span>
                  </div>
                )}

                <div className="flex gap-2">
                  <Input
                    mono
                    type="text"
                    value={projectsInput}
                    onChange={(e) => setProjectsInput(e.target.value)}
                    placeholder="../Fstudio_Projects or any folder path"
                    className="flex-1 min-w-0"
                  />
                  <Button
                    variant={browserState?.key === 'projects' ? 'primary' : 'secondary'}
                    size="md"
                    icon={FolderOpen}
                    iconClassName="text-warning"
                    onClick={() =>
                      openFolderBrowser({
                        key: 'projects',
                        label: 'Projects Storage Folder',
                        accent: 'text-accent',
                        startPath: projectsInput || prefs?.projects_dir || '',
                        onPick: setProjectsInput,
                      })
                    }
                    className="shrink-0"
                  >
                    {browserState?.key === 'projects' ? 'Hide' : 'Browse'}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-ink-muted">Presets:</span>
                  <Button variant="subtle" size="xs" onClick={() => setProjectsInput('../Fstudio_Projects')}>
                    Beside Fstudio (Default)
                  </Button>
                  <Button variant="subtle" size="xs" onClick={() => setProjectsInput('./projects')}>
                    Inside Fstudio
                  </Button>
                  {(prefs?.cloud_mounts || []).map((m) => (
                    <Button
                      key={m.path}
                      variant="info"
                      size="xs"
                      icon={Cloud}
                      onClick={() => setProjectsInput(m.path)}
                      title={`Use mounted drive: ${m.path}`}
                    >
                      {m.label}
                    </Button>
                  ))}
                </div>
              </div>

              <Checkbox
                label="Create folder automatically if it does not exist"
                checked={createIfMissing}
                onChange={(e) => setCreateIfMissing(e.target.checked)}
              />

              {/* Global Compute & CPU Performance */}
              <ComputeSettingsCard
                hardware={prefs?.hardware}
                computeDevice={computeDevice}
                onChangeComputeDevice={setComputeDevice}
                cpuThreads={cpuThreads}
                onChangeCpuThreads={setCpuThreads}
                lowPriorityCpu={lowPriorityCpu}
                onChangeLowPriorityCpu={setLowPriorityCpu}
              />

              {/* Dynamic Module Settings Sections (only rendered when that module is installed) */}
              {settingsModules.map((mod) => (
                <ModuleSlot
                  key={mod.id}
                  module={mod}
                  exportName={mod.ui_slots.settings_section}
                  props={{
                    open,
                    prefs,
                    activeBrowserKey: browserState?.key || '',
                    openFolderBrowser,
                    registerSaveHandler: (fn) => registerSaveHandler(mod.id, fn),
                  }}
                />
              ))}

              {/* Cross-Platform OS Folder Browser */}
              {browserState && (
                <div className="rounded-[var(--radius-sm)] border border-line-subtle bg-input overflow-hidden studio-animate-deck">
                  <div className="px-3 py-2 border-b border-line-subtle bg-panel text-[11px] text-ink-2">
                    Selecting:{' '}
                    <strong className={browserState.accent}>{browserState.label}</strong>
                  </div>

                  {browseData?.quick_roots?.length > 0 && (
                    <div className="px-2.5 py-2 border-b border-line-subtle flex flex-wrap items-center gap-1.5 bg-surface">
                      <HardDrive className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                      {browseData.quick_roots.map((root) => (
                        <Button
                          key={root.path}
                          variant="subtle"
                          size="xs"
                          onClick={() => loadDirectory(root.path)}
                        >
                          {root.label}
                        </Button>
                      ))}
                    </div>
                  )}

                  <div className="px-2.5 py-2 border-b border-line-subtle flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <IconButton
                        variant="secondary"
                        size="xs"
                        onClick={() => browseData?.parent_path && loadDirectory(browseData.parent_path)}
                        disabled={!browseData?.parent_path || browsing}
                        title="Parent folder"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </IconButton>
                      <span
                        className="text-[11px] font-mono text-ink-2 truncate"
                        title={browseData?.current_path || ''}
                      >
                        {browseData?.current_path || '...'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="secondary"
                        size="xs"
                        icon={FolderPlus}
                        iconClassName="w-3 h-3 text-accent"
                        onClick={handleCreateSubfolder}
                        disabled={!browseData?.current_path || browsing}
                      >
                        New
                      </Button>
                      <Button
                        variant="primary"
                        size="xs"
                        icon={Check}
                        iconClassName="w-3 h-3"
                        onClick={() => handleSelectBrowsedFolder(browseData?.current_path)}
                        disabled={!browseData?.current_path}
                      >
                        Use This Folder
                      </Button>
                    </div>
                  </div>

                  {browseError && (
                    <div className="p-2 border-b border-line">
                      <Alert tone="error" compact>
                        {browseError}
                      </Alert>
                    </div>
                  )}

                  <div className="max-h-48 overflow-y-auto p-1.5 space-y-0.5">
                    {browsing ? (
                      <div className="py-6 flex items-center justify-center gap-2 text-xs text-ink-muted">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Loading folders...</span>
                      </div>
                    ) : browseData?.folders?.length === 0 ? (
                      <div className="py-6 text-center text-xs text-ink-muted">
                        No subfolders here. Click &ldquo;Use This Folder&rdquo; to select it.
                      </div>
                    ) : (
                      browseData?.folders?.map((folder) => (
                        <button
                          key={folder.path}
                          type="button"
                          onClick={() => loadDirectory(folder.path)}
                          className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[var(--radius-xs)] text-left text-xs text-ink-2 hover:bg-hover hover:text-ink cursor-pointer transition-colors"
                        >
                          <Folder className="w-3.5 h-3.5 text-accent shrink-0" />
                          <span className="truncate">{folder.name}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}

              {error && <Alert tone="error">{error}</Alert>}
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-line-subtle flex items-center justify-end gap-2 shrink-0 bg-panel">
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={saving}
            disabled={saving || loading}
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
