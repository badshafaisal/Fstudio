import { Cpu, Folder, FolderKanban, FolderOpen, Loader2 } from 'lucide-react'
import { getModuleIcon } from '../../core/iconMap.js'
import { Badge, Button, ThemeSwitcher } from '../ui'

export default function TopHeader({
  currentProject,
  activeFolder,
  activeTool = 'media_bin',
  hubView = 'projects',
  selectedFile,
  projectsRoot,
  headerActions = [],
  activeJobsByModule = {},
  showFoldersToggle = false,
  mediaDrawerOpen = false,
  onToggleMediaDrawer,
  rightDrawerOpen = false,
  onHeaderAction,
  health,
  theme,
  onChangeTheme,
  onBackToHub,
}) {
  return (
    <header
      style={{ height: 'var(--header-h)' }}
      className="shrink-0 border-b border-line-subtle bg-surface px-4 flex items-center justify-between gap-4"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onBackToHub}
          title="Return to Projects Hub"
          className="flex items-center gap-2 font-semibold text-sm text-ink hover:text-accent cursor-pointer shrink-0 transition-colors"
        >
          <span
            className="w-6 h-6 rounded-[var(--radius-xs)] flex items-center justify-center"
            style={{ backgroundColor: 'var(--accent-soft)' }}
          >
            <FolderKanban className="w-3.5 h-3.5 text-accent" />
          </span>
          <span className="tracking-tight">Fstudio</span>
        </button>

        <span className="text-ink-muted/50 text-xs">/</span>

        <span className="text-xs text-ink-2 truncate" title={projectsRoot?.path || ''}>
          {currentProject
            ? activeTool === 'project_dashboard'
              ? `${currentProject.name} / Project Dashboard`
              : selectedFile
              ? selectedFile.source === 'inbox'
                ? `Global Downloads / ${selectedFile.path}`
                : selectedFile.path
              : activeFolder || currentProject.name
            : hubView === 'dashboard'
            ? 'Studio Dashboard'
            : 'All Projects'}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <ThemeSwitcher theme={theme} onChange={onChangeTheme} />

        {showFoldersToggle && (
          <Button
            variant={mediaDrawerOpen ? 'primary' : 'secondary'}
            size="sm"
            onClick={onToggleMediaDrawer}
            aria-pressed={mediaDrawerOpen}
            title={mediaDrawerOpen ? 'Hide Folders panel' : 'Open Folders panel on the right'}
          >
            {mediaDrawerOpen ? (
              <FolderOpen className="w-3.5 h-3.5" />
            ) : (
              <Folder className="w-3.5 h-3.5 text-accent" />
            )}
            <span className="hidden sm:inline">Folders</span>
          </Button>
        )}

        {headerActions.map((action) => {
          const isDrawer = Boolean(action.module?.ui_slots?.right_drawer && !action.module?.ui_slots?.global_modal)
          if (isDrawer && !currentProject) return null
          const Icon = getModuleIcon(action.icon || action.module?.icon)
          const jobInfo = activeJobsByModule[action.moduleId]
          const activeCount = jobInfo?.count || 0
          const isActive = isDrawer && rightDrawerOpen

          return (
            <Button
              key={`${action.moduleId}:${action.id}`}
              variant={activeCount > 0 ? 'info' : isActive ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => onHeaderAction?.(action)}
              title={action.module?.tagline || action.label}
            >
              {activeCount > 0 ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    Queue ({activeCount}) · {Math.round(jobInfo?.percent || 0)}%
                  </span>
                </>
              ) : (
                <>
                  <Icon
                    className={`w-3.5 h-3.5 ${isActive ? 'text-accent' : action.module?.accent || 'text-accent'}`}
                  />
                  <span className="hidden sm:inline">{action.label}</span>
                </>
              )}
            </Button>
          )
        })}

        {health && (
          <Badge tone="neutral" size="sm" className="uppercase">
            <Cpu className="w-3 h-3 text-accent" />
            <span>
              {health.compute_device} ({health.cuda_devices})
            </span>
          </Badge>
        )}
      </div>
    </header>
  )
}
