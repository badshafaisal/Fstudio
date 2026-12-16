import { useModuleRegistry } from '../../core/moduleRuntime.jsx'
import ModuleSlot from '../../core/ModuleSlot.jsx'

export default function ToolDropDeck({
  activeTool,
  onSelectTool,
  currentProject,
  activeFolder,
  projects,
  projectsRootName,
  droppedFile,
  onDropFile,
  onRefreshProjects,
  selectedFile,
  onSelectFile,
  onOpenSettings,
  onOpenManager,
  settingsVersion,
  onReportJobs,
  onNotify,
}) {
  const { getModule } = useModuleRegistry()

  if (!activeTool || activeTool === 'media_bin') return null

  const mod = getModule(activeTool)
  const deckExport = mod?.ui_slots?.deck
  if (!mod || !deckExport) return null

  return (
    <ModuleSlot
      module={mod}
      exportName={deckExport}
      onOpenManager={onOpenManager}
      props={{
        currentProject,
        activeFolder,
        projects,
        projectsRootName,
        droppedFile,
        onDropFile,
        selectedFile,
        onSelectFile,
        onClose: () => onSelectTool('media_bin'),
        onRefreshProjects,
        onOpenSettings,
        onOpenManager,
        settingsVersion,
        inboxVersion: settingsVersion,
        onReportJobs: (info) => onReportJobs?.(mod.id, info),
        onNotify,
      }}
    />
  )
}
