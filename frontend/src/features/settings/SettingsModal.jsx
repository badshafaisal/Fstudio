import { useCallback, useEffect, useState } from 'react'
import {
  ArrowUp,
  Check,
  Folder,
  FolderDown,
  FolderOpen,
  FolderPlus,
  HardDrive,
  KeyRound,
  Palette,
  RefreshCw,
  Settings,
  Sparkles,
} from 'lucide-react'
import { API_URL } from '../../api/client.js'
import {
  Alert,
  Button,
  Checkbox,
  IconButton,
  Input,
  Modal,
  Select,
  ThemeSwitcher,
} from '../../components/ui'

export default function SettingsModal({ open, onClose, onSaved, theme, onChangeTheme }) {
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [prefs, setPrefs] = useState(null)
  const [projectsInput, setProjectsInput] = useState('')
  const [inboxInput, setInboxInput] = useState('')
  const [createIfMissing, setCreateIfMissing] = useState(true)
  const [aiPrefs, setAiPrefs] = useState(null)
  const [geminiKeyInput, setGeminiKeyInput] = useState('')
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash')
  const [geminiImageModel, setGeminiImageModel] = useState('gemini-2.5-flash-image')
  const [error, setError] = useState('')

  // browserTarget: null | 'projects' | 'inbox'
  const [browserTarget, setBrowserTarget] = useState(null)
  const [browsing, setBrowsing] = useState(false)
  const [browseData, setBrowseData] = useState(null)
  const [browseError, setBrowseError] = useState('')

  const loadPreferences = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [res, aiRes] = await Promise.all([
        fetch(`${API_URL}/api/settings/preferences`),
        fetch(`${API_URL}/api/ai/settings`).catch(() => null),
      ])
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to load preferences')
      setPrefs(data)
      setProjectsInput(data.configured_projects_dir || data.projects_dir || '')
      setInboxInput(data.configured_global_inbox_dir || data.global_inbox_dir || '')

      if (aiRes && aiRes.ok) {
        const aiData = await aiRes.json().catch(() => null)
        if (aiData) {
          setAiPrefs(aiData)
          setGeminiKeyInput('')
          setGeminiModel(aiData.default_model || 'gemini-2.5-flash')
          setGeminiImageModel(aiData.image_model || 'gemini-2.5-flash-image')
        }
      }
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
      setBrowserTarget(null)
      setBrowseError('')
      loadPreferences()
    }
  }, [open, loadPreferences])

  const handleToggleBrowser = (target) => {
    if (browserTarget === target) {
      setBrowserTarget(null)
      return
    }
    setBrowserTarget(target)
    const startPath =
      target === 'projects'
        ? projectsInput || prefs?.projects_dir || ''
        : inboxInput || prefs?.global_inbox_dir || ''
    loadDirectory(startPath)
  }

  const handleSelectBrowsedFolder = (folderPath) => {
    if (!folderPath) return
    if (browserTarget === 'inbox') {
      setInboxInput(folderPath)
    } else {
      setProjectsInput(folderPath)
    }
    setBrowserTarget(null)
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
      if (browserTarget === 'inbox') setInboxInput(data.path)
      else setProjectsInput(data.path)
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
          global_inbox_dir: inboxInput.trim(),
          create_if_missing: createIfMissing,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to save preferences')

      // Save Gemini AI settings alongside storage preferences
      const aiPayload = {
        default_model: geminiModel,
        image_model: geminiImageModel,
      }
      if (geminiKeyInput.trim()) {
        aiPayload.gemini_api_key = geminiKeyInput.trim()
      }
      const aiSaveRes = await fetch(`${API_URL}/api/ai/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(aiPayload),
      })
      if (!aiSaveRes.ok) {
        const aiErr = await aiSaveRes.json().catch(() => ({}))
        throw new Error(aiErr.detail || 'Failed to save Gemini AI settings')
      }

      setPrefs(data)
      if (onSaved) onSaved(data)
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
              {/* 0. Appearance / Theme */}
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

              {/* 1. Projects Storage Folder */}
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
                    placeholder="../StudioOS_Projects or any folder path"
                    className="flex-1 min-w-0"
                  />
                  <Button
                    variant={browserTarget === 'projects' ? 'primary' : 'secondary'}
                    size="md"
                    icon={FolderOpen}
                    iconClassName="text-warning"
                    onClick={() => handleToggleBrowser('projects')}
                    className="shrink-0"
                  >
                    {browserTarget === 'projects' ? 'Hide' : 'Browse'}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-ink-muted">Presets:</span>
                  <Button
                    variant="subtle"
                    size="xs"
                    onClick={() => setProjectsInput('../StudioOS_Projects')}
                  >
                    Beside StudioOS (Default)
                  </Button>
                  <Button variant="subtle" size="xs" onClick={() => setProjectsInput('./projects')}>
                    Inside StudioOS
                  </Button>
                </div>
              </div>

              {/* 2. Global Downloads / Watch Folder */}
              <div className="pt-3.5 border-t border-line-subtle space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-ink inline-flex items-center gap-1.5">
                    <FolderDown className="w-3.5 h-3.5 text-info" />
                    <span>Global Downloads / Watch Folder</span>
                  </label>
                  <span className="text-[11px] text-ink-muted">Shared across every project</span>
                </div>

                {prefs && (
                  <div className="rounded-[var(--radius-xs)] border border-line-subtle bg-input px-2.5 py-1.5 text-[11px] text-ink-2 flex items-center gap-2">
                    <span className="text-ink-muted shrink-0">Watching:</span>
                    <span className="font-mono text-info truncate" title={prefs.global_inbox_dir}>
                      {prefs.global_inbox_dir}
                    </span>
                  </div>
                )}

                <div className="flex gap-2">
                  <Input
                    mono
                    type="text"
                    value={inboxInput}
                    onChange={(e) => setInboxInput(e.target.value)}
                    placeholder="e.g. ~/Downloads or D:\Downloads"
                    className="flex-1 min-w-0"
                  />
                  <Button
                    variant={browserTarget === 'inbox' ? 'info' : 'secondary'}
                    size="md"
                    icon={FolderOpen}
                    iconClassName="text-info"
                    onClick={() => handleToggleBrowser('inbox')}
                    className="shrink-0"
                  >
                    {browserTarget === 'inbox' ? 'Hide' : 'Browse'}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-ink-muted">Preset:</span>
                  <Button
                    variant="subtle"
                    size="xs"
                    onClick={() => setInboxInput(prefs?.default_downloads_dir || '')}
                  >
                    PC Downloads Folder (Auto)
                  </Button>
                </div>
              </div>

              <Checkbox
                label="Create folder automatically if it does not exist"
                checked={createIfMissing}
                onChange={(e) => setCreateIfMissing(e.target.checked)}
              />

              {/* 3. Gemini AI Agent Settings */}
              <div className="pt-3.5 border-t border-line-subtle space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-ink inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-pink" />
                    <span>Gemini AI Assistant</span>
                  </label>
                  <span className="text-[11px] text-ink-muted">
                    {aiPrefs?.has_gemini_key
                      ? `Active (${aiPrefs.gemini_key_masked})`
                      : 'Not configured'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <KeyRound className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                  <Input
                    mono
                    type="password"
                    value={geminiKeyInput}
                    onChange={(e) => setGeminiKeyInput(e.target.value)}
                    placeholder={
                      aiPrefs?.has_gemini_key
                        ? 'Enter new AIza... key to replace existing'
                        : 'Paste Gemini API key (AIza...)'
                    }
                    className="flex-1 min-w-0"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Select
                    size="xs"
                    value={geminiModel}
                    onChange={(e) => setGeminiModel(e.target.value)}
                    title="Default Gemini chat model"
                  >
                    {(aiPrefs?.models || [
                      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Latest & Fast)' },
                      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Fast & Multimodal)' },
                      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (Deep Reasoning)' },
                    ]).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </Select>

                  <Select
                    size="xs"
                    value={geminiImageModel}
                    onChange={(e) => setGeminiImageModel(e.target.value)}
                    title="Default Gemini image generation model"
                  >
                    {(aiPrefs?.image_models || [
                      { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image (Nano Banana)' },
                      { id: 'imagen-3.0-generate-002', label: 'Imagen 3.0' },
                    ]).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {/* Cross-Platform OS Folder Browser */}
              {browserTarget && (
                <div className="rounded-[var(--radius-sm)] border border-line-subtle bg-input overflow-hidden studio-animate-deck">
                  <div className="px-3 py-2 border-b border-line-subtle bg-panel text-[11px] text-ink-2 flex items-center justify-between">
                    <span>
                      Selecting:{' '}
                      <strong className={browserTarget === 'inbox' ? 'text-info' : 'text-accent'}>
                        {browserTarget === 'inbox'
                          ? 'Global Downloads Folder'
                          : 'Projects Storage Folder'}
                      </strong>
                    </span>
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
                        onClick={() =>
                          browseData?.parent_path && loadDirectory(browseData.parent_path)
                        }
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
