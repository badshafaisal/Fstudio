import { useCallback, useEffect, useRef, useState } from 'react'
import { ResizeHandle } from '../../components/ui'
import AiChatDrawer from '../ai-chat/AiChatDrawer.jsx'
import ToolDropDeck from '../tools/ToolDropDeck.jsx'
import FloatingPreviewModal from '../editor/FloatingPreviewModal.jsx'
import MediaGallery from './MediaGallery.jsx'

const HEIGHT_STORAGE_KEY = 'studioos:tool-pane-heights:v1'
const AI_WIDTH_STORAGE_KEY = 'studioos:ai-drawer-width:v1'
const MIN_TOOL_HEIGHT = 96
const MIN_AI_WIDTH = 280
const DEFAULT_AI_WIDTH = 380

function loadSavedHeights() {
  try {
    const raw = localStorage.getItem(HEIGHT_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function loadSavedAiWidth() {
  try {
    const raw = localStorage.getItem(AI_WIDTH_STORAGE_KEY)
    const parsed = raw ? Number(raw) : NaN
    return Number.isFinite(parsed) && parsed >= MIN_AI_WIDTH ? parsed : DEFAULT_AI_WIDTH
  } catch {
    return DEFAULT_AI_WIDTH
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
  aiChatOpen = false,
  onCloseAiChat,
  aiSettingsVersion = 0,
  droppedFile,
  onDropFile,
  downloadJobs,
  onRefreshJobs,
  onRefreshProjects,
  onOpenSettings,
  inboxVersion,
  onNotify,
}) {
  const splitRowRef = useRef(null)
  const mainRef = useRef(null)
  const toolPaneRef = useRef(null)
  const aiPaneRef = useRef(null)

  const [workspaceHeight, setWorkspaceHeight] = useState(0)
  const [splitRowWidth, setSplitRowWidth] = useState(0)
  const [savedHeights, setSavedHeights] = useState(loadSavedHeights)
  const [liveHeight, setLiveHeight] = useState(null)

  const [aiWidth, setAiWidth] = useState(loadSavedAiWidth)
  const aiWidthRef = useRef(aiWidth)

  const hasActiveTool = activeTool && activeTool !== 'media_bin'

  // Track workspace dimensions for accurate split clamping
  useEffect(() => {
    const rowEl = splitRowRef.current
    const mainEl = mainRef.current
    const update = () => {
      if (rowEl) setSplitRowWidth(rowEl.clientWidth)
      if (mainEl) setWorkspaceHeight(mainEl.clientHeight)
    }
    update()
    const observer = new ResizeObserver(update)
    if (rowEl) observer.observe(rowEl)
    if (mainEl) observer.observe(mainEl)
    return () => observer.disconnect()
  }, [])

  // Clear live height override when switching top tools
  useEffect(() => {
    setLiveHeight(null)
  }, [activeTool])

  const maxToolHeight =
    workspaceHeight > 0 ? Math.max(220, Math.round(workspaceHeight * 0.82)) : 680

  const defaultHeight = getDefaultToolHeight(activeTool, workspaceHeight)
  const storedHeight =
    typeof savedHeights[activeTool] === 'number' ? savedHeights[activeTool] : null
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

  // Right-side Gemini AI partition vertical border resize
  const maxAiWidth =
    splitRowWidth > 0 ? Math.max(320, Math.round(splitRowWidth * 0.58)) : 680
  const effectiveAiWidth = Math.max(MIN_AI_WIDTH, Math.min(maxAiWidth, aiWidth))

  const handleAiResizeStart = useCallback(() => {
    const measured = aiPaneRef.current?.getBoundingClientRect().width || effectiveAiWidth
    aiWidthRef.current = measured
    return measured
  }, [effectiveAiWidth])

  const handleAiResize = useCallback((nextW) => {
    aiWidthRef.current = nextW
    setAiWidth(nextW)
  }, [])

  const handleAiResizeEnd = useCallback(() => {
    try {
      localStorage.setItem(AI_WIDTH_STORAGE_KEY, String(Math.round(aiWidthRef.current)))
    } catch {
      // Ignore
    }
  }, [])

  const handleAiResetWidth = useCallback(() => {
    aiWidthRef.current = DEFAULT_AI_WIDTH
    setAiWidth(DEFAULT_AI_WIDTH)
    try {
      localStorage.setItem(AI_WIDTH_STORAGE_KEY, String(DEFAULT_AI_WIDTH))
    } catch {
      // Ignore
    }
  }, [])

  return (
    <div ref={splitRowRef} className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
      {/* Center Workspace: Top Resizable Tool Deck + Bottom Media Gallery */}
      <main ref={mainRef} className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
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
              orientation="horizontal"
              currentSize={effectiveHeight}
              minSize={MIN_TOOL_HEIGHT}
              maxSize={maxToolHeight}
              onResizeStart={handleResizeStart}
              onResize={handleResize}
              onResizeEnd={handleResizeEnd}
              onReset={handleResetHeight}
              className="px-4 lg:px-5 my-0.5"
            />
          </>
        )}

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
      </main>

      {/* Right Resizable Gemini AI Partition */}
      {aiChatOpen && (
        <>
          <ResizeHandle
            orientation="vertical"
            invertDelta
            currentSize={effectiveAiWidth}
            minSize={MIN_AI_WIDTH}
            maxSize={maxAiWidth}
            onResizeStart={handleAiResizeStart}
            onResize={handleAiResize}
            onResizeEnd={handleAiResizeEnd}
            onReset={handleAiResetWidth}
          />
          <aside
            ref={aiPaneRef}
            style={{ width: `${effectiveAiWidth}px` }}
            className="shrink-0 h-full min-h-0 flex flex-col bg-surface"
          >
            <AiChatDrawer
              currentProject={currentProject}
              aiSettingsVersion={aiSettingsVersion}
              onClose={onCloseAiChat}
              onRefreshProjects={onRefreshProjects}
              onSelectFile={setSelectedFile}
              onNotify={onNotify}
            />
          </aside>
        </>
      )}

      {/* Draggable & Expandable Floating Preview Window */}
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
    </div>
  )
}
