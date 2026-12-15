import { useCallback, useEffect, useRef, useState } from 'react'
import { ResizeHandle } from '../../components/ui'
import ToolDropDeck from '../tools/ToolDropDeck.jsx'
import FloatingPreviewModal from '../editor/FloatingPreviewModal.jsx'
import MediaGallery from './MediaGallery.jsx'

const HEIGHT_STORAGE_KEY = 'studioos:tool-pane-heights:v1'
const MIN_TOOL_HEIGHT = 96

function loadSavedHeights() {
  try {
    const raw = localStorage.getItem(HEIGHT_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function getDefaultToolHeight(toolId, workspaceHeight) {
  if (toolId === 'global_inbox') {
    const basis = workspaceHeight > 0 ? Math.round(workspaceHeight * 0.48) : 380
    return Math.max(320, Math.min(500, basis))
  }
  return null
}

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
  const mainRef = useRef(null)
  const toolPaneRef = useRef(null)
  const [workspaceHeight, setWorkspaceHeight] = useState(0)
  const [savedHeights, setSavedHeights] = useState(loadSavedHeights)
  const [liveHeight, setLiveHeight] = useState(null)

  const hasActiveTool = activeTool && activeTool !== 'media_bin'

  // Track workspace viewport height for accurate min/max split clamping
  useEffect(() => {
    const el = mainRef.current
    if (!el) return
    const update = () => setWorkspaceHeight(el.clientHeight)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Clear live drag override when switching tools
  useEffect(() => {
    setLiveHeight(null)
  }, [activeTool])

  const maxToolHeight =
    workspaceHeight > 0 ? Math.max(220, Math.round(workspaceHeight * 0.82)) : 680

  const defaultHeight = getDefaultToolHeight(activeTool, workspaceHeight)
  const storedHeight = typeof savedHeights[activeTool] === 'number' ? savedHeights[activeTool] : null
  const rawHeight = liveHeight ?? storedHeight ?? defaultHeight
  const effectiveHeight =
    rawHeight != null ? Math.max(MIN_TOOL_HEIGHT, Math.min(maxToolHeight, rawHeight)) : null

  const persistHeight = useCallback(
    (heightVal) => {
      if (!activeTool || activeTool === 'media_bin') return
      setSavedHeights((prev) => {
        const next = { ...prev }
        if (heightVal == null) {
          delete next[activeTool]
        } else {
          next[activeTool] = Math.round(heightVal)
        }
        try {
          localStorage.setItem(HEIGHT_STORAGE_KEY, JSON.stringify(next))
        } catch {
          // Ignore storage quota errors
        }
        return next
      })
    },
    [activeTool]
  )

  const liveHeightRef = useRef(null)
  const handleResizeStart = useCallback(() => {
    const measured = toolPaneRef.current?.getBoundingClientRect().height || effectiveHeight || 220
    liveHeightRef.current = measured
    return measured
  }, [effectiveHeight])

  const handleResize = useCallback((nextH) => {
    liveHeightRef.current = nextH
    setLiveHeight(nextH)
  }, [])

  const handleResizeEnd = useCallback(() => {
    if (liveHeightRef.current != null) {
      persistHeight(liveHeightRef.current)
    }
  }, [persistHeight])

  const handleResetHeight = useCallback(() => {
    liveHeightRef.current = null
    setLiveHeight(null)
    persistHeight(null)
  }, [persistHeight])

  return (
    <main ref={mainRef} className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Top Resizable Tool Deck Area (applies to Global Downloads, Video->Audio, Downloader, Voice Studio, Scripts, etc.) */}
      {hasActiveTool && (
        <>
          <div
            ref={toolPaneRef}
            style={
              effectiveHeight != null
                ? { height: `${effectiveHeight}px` }
                : { maxHeight: `${maxToolHeight}px` }
            }
            className="shrink-0 min-h-0 px-4 lg:px-5 pt-3.5 lg:pt-4 flex flex-col"
          >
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
              selectedFile={selectedFile}
              onSelectFile={setSelectedFile}
              onOpenSettings={onOpenSettings}
              inboxVersion={inboxVersion}
              onNotify={onNotify}
            />
          </div>

          <ResizeHandle
            currentHeight={effectiveHeight}
            minHeight={MIN_TOOL_HEIGHT}
            maxHeight={maxToolHeight}
            onResizeStart={handleResizeStart}
            onResize={handleResize}
            onResizeEnd={handleResizeEnd}
            onReset={handleResetHeight}
            className="px-4 lg:px-5 my-0.5"
          />
        </>
      )}

      {/* Bottom Pane: Folders + Adaptive Flex-Wrap Media Gallery */}
      <div
        className={`flex-1 min-h-[120px] studio-scroll px-4 lg:px-5 pb-4 lg:pb-5 ${
          hasActiveTool ? 'pt-1.5' : 'pt-4 lg:pt-5'
        }`}
      >
        <MediaGallery
          currentProject={currentProject}
          activeFolder={activeFolder}
          setActiveFolder={setActiveFolder}
          selectedFile={selectedFile}
          setSelectedFile={setSelectedFile}
          onRefresh={onRefreshProjects}
          onNotify={onNotify}
        />
      </div>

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
