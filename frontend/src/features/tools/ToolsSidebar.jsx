import {
  ArrowLeft,
  BarChart3,
  Blocks,
  FolderKanban,
  FolderOpen,
  LayoutGrid,
  Plus,
  RefreshCw,
  RotateCw,
  Settings,
} from 'lucide-react'
import { getModuleIcon } from '../../core/iconMap.js'
import { useModuleRegistry } from '../../core/moduleRuntime.jsx'
import { Button, IconButton } from '../../components/ui'

export default function ToolsSidebar({
  currentProject,
  projectsCount,
  projectsRoot,
  hubView = 'projects',
  onSelectHubView,
  activeTool,
  rightDrawerOpen = false,
  rightDrawerModuleId = '',
  onSelectTool,
  onBackToHub,
  updateInfo,
  updating,
  onUpdate,
  onOpenSettings,
  onOpenManager,
  onRestartApp,
  restartRequired = false,
}) {
  const { sidebarModules, moduleUpdateCount, loading: modulesLoading } = useModuleRegistry()

  const hasUpdate = Boolean(updateInfo?.remote_configured && updateInfo?.behind_count > 0)
  const updateStatusLabel = !updateInfo
    ? 'Checking...'
    : !updateInfo.remote_configured
    ? 'Local mode'
    : hasUpdate
    ? 'Update available'
    : 'Up to date'
  const updateDotClass = !updateInfo
    ? 'bg-line-strong'
    : hasUpdate
    ? 'bg-accent-solid'
    : updateInfo.remote_configured
    ? 'bg-ink-muted'
    : 'bg-line-strong'

  return (
    <aside
      style={{ width: 'var(--sidebar-w)' }}
      className="shrink-0 border-r border-line-subtle bg-surface flex flex-col h-full"
    >
      {currentProject ? (
        <>
          <div className="px-3 pt-3 pb-2.5 border-b border-line-subtle space-y-2.5">
            <button
              type="button"
              onClick={onBackToHub}
              className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted hover:text-ink cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>All Projects</span>
            </button>

            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-7 h-7 rounded-[var(--radius-xs)] flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)' }}
              >
                <FolderOpen className="w-3.5 h-3.5 text-accent" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink truncate" title={currentProject.name}>
                  {currentProject.name}
                </p>
                <p className="text-[10px] text-ink-muted">Active Project</p>
              </div>
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
            <p className="px-2.5 pt-1 pb-1.5 text-[10px] font-medium uppercase tracking-wider text-ink-muted">
              Tools
            </p>

            {/* Always-present Core Tool: Media Bin */}
            <button
              type="button"
              title="Preview & organize project media"
              onClick={() => onSelectTool('media_bin')}
              className={`w-full px-2.5 py-2 text-left cursor-pointer flex items-center justify-between gap-2 studio-nav-item ${
                activeTool === 'media_bin' ? 'studio-nav-item-active' : ''
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <LayoutGrid className="w-4 h-4 shrink-0 text-accent" />
                <span className="text-xs font-medium truncate">Media Bin</span>
              </span>
            </button>

            {/* Always-present Core Tool: Project Storage & Analytics Dashboard */}
            <button
              type="button"
              title="Inspect folder sizes, largest files, proxy cache & project screen time"
              onClick={() => onSelectTool('project_dashboard')}
              className={`w-full px-2.5 py-2 text-left cursor-pointer flex items-center justify-between gap-2 studio-nav-item ${
                activeTool === 'project_dashboard' ? 'studio-nav-item-active' : ''
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <BarChart3
                  className={`w-4 h-4 shrink-0 transition-colors ${
                    activeTool === 'project_dashboard' ? 'text-accent' : 'text-info'
                  }`}
                />
                <span className="text-xs font-medium truncate">Project Dashboard</span>
              </span>
            </button>

            {/* Dynamically Installed Modules */}
            {sidebarModules.map((mod) => {
              const Icon = getModuleIcon(mod.icon)
              const label = mod.ui_slots?.sidebar?.label || mod.name
              const isDrawer = mod.id === rightDrawerModuleId && mod.ui_slots?.sidebar?.mode === 'drawer'
              const active = isDrawer ? rightDrawerOpen : activeTool === mod.id
              return (
                <button
                  key={mod.id}
                  type="button"
                  title={mod.tagline || mod.description || label}
                  onClick={() => onSelectTool(mod.id)}
                  className={`w-full px-2.5 py-2 text-left cursor-pointer flex items-center justify-between gap-2 studio-nav-item ${
                    active ? 'studio-nav-item-active' : ''
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 transition-colors ${
                        active ? 'text-accent' : mod.accent || 'text-ink-2'
                      }`}
                    />
                    <span className="text-xs font-medium truncate">{label}</span>
                  </span>
                </button>
              )
            })}

            {!modulesLoading && sidebarModules.length === 0 && (
              <div className="mt-2 mx-1 p-2.5 rounded-[var(--radius-sm)] border border-dashed border-line text-center space-y-1.5">
                <p className="text-[11px] text-ink-muted leading-snug">
                  No extra tools installed yet.
                </p>
                <Button size="xs" variant="primary" icon={Plus} onClick={onOpenManager} className="w-full">
                  Install Tools
                </Button>
              </div>
            )}
          </nav>
        </>
      ) : (
        <>
          <div className="px-3.5 py-3 border-b border-line-subtle flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Workspace
            </span>
            <span className="text-[11px] font-mono text-ink-muted">{projectsCount}</span>
          </div>

          <div className="flex-1 p-2.5 space-y-3 overflow-y-auto">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => onSelectHubView?.('projects')}
                className={`w-full px-2.5 py-2 text-left cursor-pointer flex items-center justify-between gap-2 text-xs studio-nav-item ${
                  hubView === 'projects' ? 'studio-nav-item-active' : ''
                }`}
              >
                <span className="inline-flex items-center gap-2 font-medium min-w-0">
                  <FolderKanban className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="truncate">All Projects</span>
                </span>
                <span className="text-[11px] font-mono shrink-0">{projectsCount}</span>
              </button>

              <button
                type="button"
                title="Total storage, cache cleanup, live GPU/RAM/CPU load & screen time"
                onClick={() => onSelectHubView?.('dashboard')}
                className={`w-full px-2.5 py-2 text-left cursor-pointer flex items-center justify-between gap-2 text-xs studio-nav-item ${
                  hubView === 'dashboard' ? 'studio-nav-item-active' : ''
                }`}
              >
                <span className="inline-flex items-center gap-2 font-medium min-w-0">
                  <BarChart3
                    className={`w-3.5 h-3.5 shrink-0 ${
                      hubView === 'dashboard' ? 'text-accent' : 'text-info'
                    }`}
                  />
                  <span className="truncate">Dashboard</span>
                </span>
              </button>
            </div>

            <div className="space-y-0.5 pt-1">
              <div className="px-2 pb-1 flex items-center justify-between">
                <p className="text-[10px] font-medium uppercase tracking-wider text-ink-muted">
                  Installed Tools
                </p>
                <span className="text-[10px] font-mono text-ink-muted">{sidebarModules.length}</span>
              </div>
              {sidebarModules.length === 0 && !modulesLoading ? (
                <button
                  type="button"
                  onClick={onOpenManager}
                  className="w-full px-2.5 py-2 rounded-[var(--radius-xs)] border border-dashed border-line text-[11px] text-ink-muted hover:text-accent hover:border-accent-border cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  <span>Install Tools</span>
                </button>
              ) : (
                sidebarModules.map((mod) => {
                  const Icon = getModuleIcon(mod.icon)
                  const label = mod.ui_slots?.sidebar?.label || mod.name
                  return (
                    <div
                      key={mod.id}
                      title={mod.tagline || label}
                      className="px-2 py-1.5 rounded-[var(--radius-xs)] text-xs text-ink-muted flex items-center gap-2.5"
                    >
                      <Icon className="w-3.5 h-3.5 opacity-70 shrink-0" />
                      <span className="truncate">{label}</span>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </>
      )}

      {/* Bottom Footer: Studio Manager + Preferences + Update */}
      <div className="shrink-0 border-t border-line-subtle p-2 space-y-0.5">
        <button
          type="button"
          onClick={onOpenManager}
          title="Install tools, manage AI models & inspect storage"
          className="w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] flex items-center justify-between gap-2 text-xs text-ink-2 hover:bg-hover hover:text-ink cursor-pointer transition-colors"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Blocks className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="truncate">Studio Manager</span>
          </span>
          {restartRequired ? (
            <span className="w-2 h-2 rounded-full bg-warning shrink-0" title="Restart recommended" />
          ) : moduleUpdateCount > 0 ? (
            <span
              className="px-1.5 py-0.5 rounded-[var(--radius-xs)] text-[10px] font-mono studio-badge-accent shrink-0"
              title={`${moduleUpdateCount} tool update${moduleUpdateCount === 1 ? '' : 's'} available`}
            >
              ↑{moduleUpdateCount}
            </span>
          ) : (
            <span className="text-[10px] font-mono text-ink-muted shrink-0">
              {sidebarModules.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title={projectsRoot?.path ? `Projects folder: ${projectsRoot.path}` : 'Open Preferences'}
          className="w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] flex items-center justify-between gap-2 text-xs text-ink-2 hover:bg-hover hover:text-ink cursor-pointer transition-colors"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Settings className="w-3.5 h-3.5 text-ink-muted shrink-0" />
            <span className="truncate">Preferences</span>
          </span>
          <span className="text-[10px] text-ink-muted truncate max-w-[92px]">
            {projectsRoot?.name || 'projects'}
          </span>
        </button>

        <div className="px-2.5 py-1 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${updateDotClass}`} />
            <span
              className={`text-[11px] truncate ${
                hasUpdate ? 'text-accent font-medium' : 'text-ink-muted'
              }`}
            >
              {updateStatusLabel}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant={hasUpdate ? 'primary' : 'ghost'}
              size="xs"
              onClick={onUpdate}
              disabled={updating}
              icon={RefreshCw}
              iconClassName={`w-3 h-3 ${updating ? 'animate-spin' : ''}`}
              className="shrink-0"
            >
              {updating ? 'Updating' : 'Update'}
            </Button>
            {onRestartApp && (
              <IconButton
                variant={restartRequired ? 'warning' : 'ghost'}
                size="xs"
                onClick={() => onRestartApp('sidebar')}
                title="Restart entire Fstudio app (backend, frontend & terminal launcher)"
                aria-label="Restart Fstudio"
              >
                <RotateCw className="w-3 h-3" />
              </IconButton>
            )}
          </div>
        </div>
      </div>
    </aside>
  )
}
