import { useCallback, useEffect, useRef, useState } from 'react'
import { useModuleRegistry } from '../../core/moduleRuntime.jsx'
import ModuleSlot from '../../core/ModuleSlot.jsx'
import { ResizeHandle } from '../../components/ui'
import ToolDropDeck from '../tools/ToolDropDeck.jsx'
import FloatingPreviewModal from '../editor/FloatingPreviewModal.jsx'
import MediaGallery from './MediaGallery.jsx'

const HEIGHT_STORAGE_KEY = 'studioos:tool-pane-heights:v1'
const DRAWER_WIDTH_STORAGE_KEY = 'studioos:right-drawer-width:v1'
const MIN_TOOL_HEIGHT = 96
const MIN_DRAWER_WIDTH = 280
const DEFAULT_DRAWER_WIDTH = 380

function loadSavedHeights() {
  try {
    const raw = localStorage.getItem(HEIGHT_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function loadSavedDrawerWidth() {
  try {
    const raw = localStorage.getItem(DRAWER_WIDTH_STORAGE_KEY)
    const parsed = raw ? Number(raw) : NaN
    return Number.isFinite(parsed) && parsed >= MIN_DRAWER_WIDTH ? parsed : DEFAULT_DRAWER_WIDTH
  } catch {
    return DEFAULT_DRAWER_WIDTH
  }
}

function getDefaultToolHeight(mod, workspaceHeight) {
  const ratio = Number(mod?.ui_slots?.default_height_ratio || 0)
  if (ratio > 0) {
    const basis = workspaceHeight > 0 ? Math.round(workspaceHeight * ratio) : 380
    return Math.max(260, Math.min(540, basis))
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
  rightDrawerOpen = false,
  onCloseRightDrawer,
  settingsVersion = 0,
  droppedFile,
  onDropFile,
  onRefreshProjects,
  onOpenSettings,
  onOpenManager,
  onReportJobs,
  onNotify,
}) {
  const { getModule, rightDrawerModule } = useModuleRegistry()
  const activeMod = activeTool && activeTool !== 'media_bin' ? getModule(activeTool) : null
  const hasActiveTool = Boolean(activeMod?.ui_slots?.deck)
  const showRightDrawer = Boolean(rightDrawerOpen && rightDrawerModule?.ui_slots?.right_drawer)

  const splitRowRef = useRef(null)
  const mainRef = useRef(null)
  const toolPaneRef = useRef(null)
  const drawerPaneRef = useRef(null)

  const [workspaceHeight, setWorkspaceHeight] = useState(0)
  const [splitRowWidth, setSplitRowWidth] = useState(0)
  const [savedHeights, setSavedHeights] = useState(loadSavedHeights)
  const [liveHeight, setLiveHeight] = useState(null)

  const [drawerWidth, setDrawerWidth] = useState(loadSavedDrawerWidth)
  const drawerWidthRef = useRef(drawerWidth)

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

  useEffect(() => {
    setLiveHeight(null)
  }, [activeTool])

  const maxToolHeight =
    workspaceHeight > 0 ? Math.max(220, Math.round(workspaceHeight * 0.82)) : 680

  const defaultHeight = getDefaultToolHeight(activeMod, workspaceHeight)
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
        if (heightVal == null) delete next[activeTool]
        else next[activeTool] = Math.round(heightVal)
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
    if (liveHeightRef.current != null) persistHeight(liveHeightRef.current)
  }, [persistHeight])

  const handleResetHeight = useCallback(() => {
    liveHeightRef.current = null
    setLiveHeight(null)
    persistHeight(null)
  }, [persistHeight])

  const maxDrawerWidth =
    splitRowWidth > 0 ? Math.max(320, Math.round(splitRowWidth * 0.58)) : 680
  const effectiveDrawerWidth = Math.max(MIN_DRAWER_WIDTH, Math.min(maxDrawerWidth, drawerWidth))

  const handleDrawerResizeStart = useCallback(() => {
    const measured = drawerPaneRef.current?.getBoundingClientRect().width || effectiveDrawerWidth
    drawerWidthRef.current = measured
    return measured
  }, [effectiveDrawerWidth])

  const handleDrawerResize = useCallback((nextW) => {
    drawerWidthRef.current = nextW
    setDrawerWidth(nextW)
  }, [])

  const handleDrawerResizeEnd = useCallback(() => {
    try {
      localStorage.setItem(DRAWER_WIDTH_STORAGE_KEY, String(Math.round(drawerWidthRef.current)))
    } catch {
      // Ignore
    }
  }, [])

  const handleDrawerResetWidth = useCallback(() => {
    drawerWidthRef.current = DEFAULT_DRAWER_WIDTH
    setDrawerWidth(DEFAULT_DRAWER_WIDTH)
    try {
      localStorage.setItem(DRAWER_WIDTH_STORAGE_KEY, String(DEFAULT_DRAWER_WIDTH))
    } catch {
      // Ignore
    }
  }, [])

  return (
    <div ref={splitRowRef} className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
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
                onRefreshProjects={onRefreshProjects}
                selectedFile={selectedFile}
                onSelectFile={setSelectedFile}
                onOpenSettings={onOpenSettings}
                onOpenManager={onOpenManager}
                settingsVersion={settingsVersion}
                onReportJobs={onReportJobs}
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

      {showRightDrawer && (
        <>
          <ResizeHandle
            orientation="vertical"
            invertDelta
            currentSize={effectiveDrawerWidth}
            minSize={MIN_DRAWER_WIDTH}
            maxSize={maxDrawerWidth}
            onResizeStart={handleDrawerResizeStart}
            onResize={handleDrawerResize}
            onResizeEnd={handleDrawerResizeEnd}
            onReset={handleDrawerResetWidth}
          />
          <aside
            ref={drawerPaneRef}
            style={{ width: `${effectiveDrawerWidth}px` }}
            className="shrink-0 h-full min-h-0 flex flex-col bg-surface"
          >
            <ModuleSlot
              module={rightDrawerModule}
              exportName={rightDrawerModule.ui_slots.right_drawer}
              onOpenManager={onOpenManager}
              props={{
                currentProject,
                aiSettingsVersion: settingsVersion,
                settingsVersion,
                onClose: onCloseRightDrawer,
                onRefreshProjects,
                onSelectFile: setSelectedFile,
                onOpenSettings,
                onNotify,
              }}
            />
          </aside>
        </>
      )}

      <FloatingPreviewModal
        file={selectedFile}
        onClose={() => setSelectedFile(null)}
        onRefreshProjects={onRefreshProjects}
        onOpenManager={onOpenManager}
        onNotify={onNotify}
        onSendToTool={(toolId, file) => {
          onDropFile?.(file)
          onSelectTool(toolId)
          setSelectedFile(null)
        }}
      />
    </div>
  )
}
