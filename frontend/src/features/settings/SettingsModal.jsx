import { useCallback, useEffect, useState } from 'react'
import {
  ArrowUp,
  Check,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  RefreshCw,
  Settings,
} from 'lucide-react'
import { API_URL } from '../../api/client.js'
import Modal from '../../components/ui/Modal.jsx'

export default function SettingsModal({ open, onClose, onSaved }) {
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [prefs, setPrefs] = useState(null)
  const [projectsInput, setProjectsInput] = useState('')
  const [createIfMissing, setCreateIfMissing] = useState(true)
  const [error, setError] = useState('')

  const [browserOpen, setBrowserOpen] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const [browseData, setBrowseData] = useState(null)
  const [browseError, setBrowseError] = useState('')

  const loadPreferences = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`${API_URL}/api/settings/preferences`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to load preferences')
      setPrefs(data)
      setProjectsInput(data.configured_projects_dir || data.projects_dir || '')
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
      setBrowserOpen(false)
      setBrowseError('')
      loadPreferences()
    }
  }, [open, loadPreferences])

  const handleOpenBrowser = () => {
    const next = !browserOpen
    setBrowserOpen(next)
    if (next) {
      loadDirectory(projectsInput || prefs?.projects_dir || '')
    }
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
      setProjectsInput(data.path)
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
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || 'Failed to save preferences')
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
            <div className="py-8 text-center text-xs text-zinc-400">Loading preferences...</div>
          ) : (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-zinc-200">
                    Projects Storage Folder
                  </label>
                  <span className="text-[11px] text-zinc-500">
                    All created folders &amp; files save here
                  </span>
                </div>

                {prefs && (
                  <div className="rounded-[2px] border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-400 flex items-center gap-2">
                    <span className="text-zinc-500 shrink-0">Active:</span>
                    <span className="font-mono text-emerald-400 truncate" title={prefs.projects_dir}>
                      {prefs.projects_dir}
                    </span>
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={projectsInput}
                    onChange={(e) => setProjectsInput(e.target.value)}
                    placeholder="../StudioOS_Projects or any folder path"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-950 text-xs font-mono text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={handleOpenBrowser}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 shrink-0 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                    {browserOpen ? 'Hide Browser' : 'Browse'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[11px] text-zinc-500">Quick presets:</span>
                  <button
                    type="button"
                    onClick={() => setProjectsInput('../StudioOS_Projects')}
                    className="px-2 py-0.5 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
                  >
                    Beside StudioOS (Default)
                  </button>
                  <button
                    type="button"
                    onClick={() => setProjectsInput('./projects')}
                    className="px-2 py-0.5 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
                  >
                    Inside StudioOS
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-zinc-400 pt-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={createIfMissing}
                    onChange={(e) => setCreateIfMissing(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Create folder automatically if it does not exist</span>
                </label>
              </div>

              {browserOpen && (
                <div className="rounded-[3px] border border-zinc-800 bg-zinc-950 overflow-hidden">
                  {browseData?.quick_roots?.length > 0 && (
                    <div className="px-2.5 py-2 border-b border-zinc-800/80 flex flex-wrap items-center gap-1.5 bg-zinc-900/50">
                      <HardDrive className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      {browseData.quick_roots.map((root) => (
                        <button
                          key={root.path}
                          type="button"
                          onClick={() => loadDirectory(root.path)}
                          className="px-2 py-0.5 rounded-[2px] border border-zinc-800 bg-zinc-950 hover:border-zinc-600 text-[11px] text-zinc-300 cursor-pointer"
                        >
                          {root.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="px-2.5 py-2 border-b border-zinc-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => browseData?.parent_path && loadDirectory(browseData.parent_path)}
                        disabled={!browseData?.parent_path || browsing}
                        title="Parent folder"
                        className="p-1 rounded-[2px] border border-zinc-800 bg-zinc-900 hover:border-zinc-700 disabled:opacity-40 text-zinc-300 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <span
                        className="text-[11px] font-mono text-zinc-300 truncate"
                        title={browseData?.current_path || ''}
                      >
                        {browseData?.current_path || '...'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleCreateSubfolder}
                        disabled={!browseData?.current_path || browsing}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border border-zinc-800 bg-zinc-900 hover:border-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
                      >
                        <FolderPlus className="w-3 h-3 text-emerald-400" />
                        New
                      </button>
                      <button
                        type="button"
                        onClick={() => browseData?.current_path && setProjectsInput(browseData.current_path)}
                        disabled={!browseData?.current_path}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border border-emerald-600/60 bg-emerald-600/20 hover:bg-emerald-600/30 text-[11px] text-emerald-300 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        Use This Folder
                      </button>
                    </div>
                  </div>

                  {browseError && (
                    <div className="px-3 py-2 text-xs text-red-400 bg-red-950/30 border-b border-zinc-800">
                      {browseError}
                    </div>
                  )}

                  <div className="max-h-52 overflow-y-auto p-1.5 space-y-0.5">
                    {browsing ? (
                      <div className="py-6 flex items-center justify-center gap-2 text-xs text-zinc-500">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Loading folders...</span>
                      </div>
                    ) : browseData?.folders?.length === 0 ? (
                      <div className="py-6 text-center text-xs text-zinc-500">
                        No subfolders here. Click &ldquo;Use This Folder&rdquo; to select it.
                      </div>
                    ) : (
                      browseData?.folders?.map((folder) => (
                        <button
                          key={folder.path}
                          type="button"
                          onClick={() => loadDirectory(folder.path)}
                          className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[2px] text-left text-xs text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100 cursor-pointer"
                        >
                          <Folder className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="truncate">{folder.name}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-[2px] border border-red-900/70 bg-red-950/40 px-3 py-2 text-xs text-red-300">
                  {error}
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-4 py-3 border-t border-zinc-800 flex items-center justify-end gap-2 shrink-0 bg-zinc-950/40">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-[2px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || loading}
            className="px-3 py-1.5 rounded-[2px] border border-emerald-600/70 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-50 text-xs font-medium text-emerald-300 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
