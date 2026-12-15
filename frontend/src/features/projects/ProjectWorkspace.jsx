import ToolDropDeck from '../tools/ToolDropDeck.jsx'
import FloatingPreviewModal from '../editor/FloatingPreviewModal.jsx'
import MediaGallery from './MediaGallery.jsx'

export default function ProjectWorkspace({
  currentProject,
  projects,
  projectsRoot,
  activeFolder,
  setActiveFolder,
  selectedFile,
  setSelectedFile,
  activeTool,
  onSelectTool,
  droppedFile,
  onDropFile,
  downloadJobs,
  onRefreshJobs,
  onRefreshProjects,
  onOpenSettings,
  inboxVersion,
  onNotify,
}) {
  return (
    <main className="flex-1 overflow-y-auto p-4 lg:p-5 space-y-4">
      {/* Compact Active Tool Bar (renders ONLY when a tool is selected; 0px in Media Bin!) */}
      <ToolDropDeck
        activeTool={activeTool}
        onSelectTool={onSelectTool}
        currentProject={currentProject}
        activeFolder={activeFolder}
        projects={projects}
        projectsRootName={projectsRoot?.name}
        droppedFile={droppedFile}
        onDropFile={onDropFile}
        downloadJobs={downloadJobs}
        onRefreshJobs={onRefreshJobs}
        onRefreshProjects={onRefreshProjects}
        onSelectFile={setSelectedFile}
        onOpenSettings={onOpenSettings}
        inboxVersion={inboxVersion}
        onNotify={onNotify}
      />

      {/* Full-Height Folders + Adaptive Flex-Wrap Media Gallery */}
      <MediaGallery
        currentProject={currentProject}
        activeFolder={activeFolder}
        setActiveFolder={setActiveFolder}
        selectedFile={selectedFile}
        setSelectedFile={setSelectedFile}
        onRefresh={onRefreshProjects}
        onNotify={onNotify}
      />

      {/* Draggable & Expandable Floating Preview Window for Video, Image, Audio & Live Text Editor */}
      <FloatingPreviewModal
        file={selectedFile}
        onClose={() => setSelectedFile(null)}
        onRefreshProjects={onRefreshProjects}
        onNotify={onNotify}
        onSendToTool={(toolId, file) => {
          if (onDropFile) onDropFile(file)
          onSelectTool(toolId)
          setSelectedFile(null)
        }}
      />
    </main>
  )
}
