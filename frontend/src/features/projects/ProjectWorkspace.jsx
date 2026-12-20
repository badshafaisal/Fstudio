import { useCallback, useEffect, useRef, useState } from 'react'
import { FolderOpen, Maximize2, X } from 'lucide-react'
import { useModuleRegistry } from '../../core/moduleRuntime.jsx'
import ModuleSlot from '../../core/ModuleSlot.jsx'
import { IconButton, ResizeHandle } from '../../components/ui'
import ToolDropDeck from '../tools/ToolDropDeck.jsx'
import FloatingPreviewModal from '../editor/FloatingPreviewModal.jsx'
import ProjectDashboard from '../analytics/ProjectDashboard.jsx'
import MediaGallery from './MediaGallery.jsx'

const MEDIA_WIDTH_KEY = 'fstudio:media-drawer-width:v1'
const AI_WIDTH_KEY = 'fstudio:right-drawer-width:v1'
const MIN_MAIN_WIDTH = 340
const MIN_MEDIA_WIDTH = 260
const DEFAULT_MEDIA_WIDTH = 380
const MIN_AI_WIDTH = 280
const DEFAULT_AI_WIDTH = 380

function loadWidth(key, min, fallback) {
  try {
    const parsed = Number(localStorage.getItem(key))
    return Number.isFinite(parsed) && parsed >= min ? parsed : fallback
  } catch {
    return fallback
  }
}

function saveWidth(key, value) {
  try {
    localStorage.setItem(key, String(Math.round(value)))
  } catch {
    // Ignore storage quota errors
  }
}

function useResizableWidth(storageKey, minWidth, defaultWidth) {
  const [width, setWidth] = useState(() => loadWidth(storageKey, minWidth, defaultWidth))
  const widthRef = useRef(width)
  const paneRef = useRef(null)

  const onStart = useCallback(
    (fallback) => {
      const measured = paneRef.current?.getBoundingClientRect().width || fallback
      widthRef.current = measured
      return measured
    },
    []
  )
  const onResize = useCallback((nextW) => {
    widthRef.current = nextW
    setWidth(nextW)
  }, [])
  const onEnd = useCallback(() => saveWidth(storageKey, widthRef.current), [storageKey])
  const onReset = useCallback(() => {
    widthRef.current = defaultWidth
    setWidth(defaultWidth)
    saveWidth(storageKey, defaultWidth)
  }, [storageKey, defaultWidth])

  return { width, paneRef, onStart, onResize, onEnd, onReset }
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
  mediaDrawerOpen = false,
  onCloseMediaDrawer,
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
  const isProjectDashboard = activeTool === 'project_dashboard'
  const activeMod =
    activeTool && activeTool !== 'media_bin' && !isProjectDashboard ? getModule(activeTool) : null
  const hasActiveTool = Boolean(activeMod?.ui_slots?.deck)
  const canCompress = Boolean(getModule('video_to_audio'))
  const showMediaDrawer = Boolean(hasActiveTool && mediaDrawerOpen)
  const showRightDrawer = Boolean(rightDrawerOpen && rightDrawerModule?.ui_slots?.right_drawer)

  const splitRowRef = useRef(null)
  const [rowWidth, setRowWidth] = useState(0)

  const mediaPane = useResizableWidth(MEDIA_WIDTH_KEY, MIN_MEDIA_WIDTH, DEFAULT_MEDIA_WIDTH)
  const aiPane = useResizableWidth(AI_WIDTH_KEY, MIN_AI_WIDTH, DEFAULT_AI_WIDTH)

  useEffect(() => {
    const rowEl = splitRowRef.current
    if (!rowEl) return undefined
    const update = () => setRowWidth(rowEl.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(rowEl)
    return () => observer.disconnect()
  }, [])

  // Clamp side drawers cleanly so the active tool always retains usable horizontal width
  const reservedForAi = showRightDrawer ? Math.min(aiPane.width, rowWidth ? Math.round(rowWidth * 0.45) : 480) : 0
  const maxMediaWidth =
    rowWidth > 0 ? Math.max(MIN_MEDIA_WIDTH, Math.min(Math.round(rowWidth * 0.62), rowWidth - MIN_MAIN_WIDTH - reservedForAi)) : 680
  const effectiveMediaWidth = Math.max(MIN_MEDIA_WIDTH, Math.min(maxMediaWidth, mediaPane.width))

  const reservedForMedia = showMediaDrawer ? effectiveMediaWidth : 0
  const maxAiWidth =
    rowWidth > 0 ? Math.max(MIN_AI_WIDTH, Math.min(Math.round(rowWidth * 0.58), rowWidth - MIN_MAIN_WIDTH - reservedForMedia)) : 680
  const effectiveAiWidth = Math.max(MIN_AI_WIDTH, Math.min(maxAiWidth, aiPane.width))

  const mediaFolderLabel = activeFolder ? activeFolder.split('/').slice(-1)[0] : currentProject?.name || 'Media'

  return (
    <div ref={splitRowRef} className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
      {/* Main Full-Height Pane: Active Tool (100% height) OR Full Media Bin */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {hasActiveTool ? (
          <div className="flex-1 min-w-0 min-h-0 px-4 lg:px-5 py-3.5 lg:py-4 flex flex-col overflow-hidden">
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
        ) : isProjectDashboard ? (
          <ProjectDashboard
            currentProject={currentProject}
            canCompress={canCompress}
            onOpenFolder={(folderPath) => {
              setActiveFolder(folderPath || currentProject.path)
              onSelectTool('media_bin')
            }}
            onCompressFile={(file) => {
              onDropFile?.({
                name: file.name,
                path: file.path,
                kind: file.kind,
                size: file.size_bytes,
                type: 'file',
              })
              onSelectTool('video_to_audio')
            }}
            onRefreshProjects={onRefreshProjects}
            onNotify={onNotify}
          />
        ) : (
          <div className="flex-1 min-h-0 studio-scroll px-4 lg:px-5 py-4 lg:py-5">
            <MediaGallery
              currentProject={currentProject}
              projects={projects}
              activeFolder={activeFolder}
              setActiveFolder={setActiveFolder}
              selectedFile={selectedFile}
              setSelectedFile={setSelectedFile}
              onRefresh={onRefreshProjects}
              onNotify={onNotify}
            />
          </div>
        )}
      </main>

      {/* Collapsible, Mouse-Resizable Right-Side Folders / Media Drawer (only when a tool is active) */}
      {showMediaDrawer && (
        <>
          <ResizeHandle
            orientation="vertical"
            invertDelta
            currentSize={effectiveMediaWidth}
            minSize={MIN_MEDIA_WIDTH}
            maxSize={maxMediaWidth}
            onResizeStart={() => mediaPane.onStart(effectiveMediaWidth)}
            onResize={mediaPane.onResize}
            onResizeEnd={mediaPane.onEnd}
            onReset={mediaPane.onReset}
            label="Resize Folders panel width. Drag horizontally or use arrow keys. Double-click to reset."
          />
          <aside
            ref={mediaPane.paneRef}
            style={{
              width: `${effectiveMediaWidth}px`,
              '--folder-box-w': '114px',
              '--card-stage-h': '96px',
              '--card-total-h': '126px',
            }}
            className="shrink-0 h-full min-h-0 flex flex-col bg-surface border-l border-line-subtle"
          >
            <div className="shrink-0 h-9 px-3 border-b border-line-subtle flex items-center justify-between gap-2 bg-panel">
              <div className="flex items-center gap-1.5 min-w-0">
                <FolderOpen className="w-3.5 h-3.5 text-accent shrink-0" />
                <span className="text-xs font-semibold text-ink shrink-0">Folders</span>
                <span className="text-[11px] text-ink-muted truncate" title={activeFolder || currentProject?.name}>
                  · {mediaFolderLabel}
                </span>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <IconButton
                  variant="ghost"
                  size="xs"
                  onClick={() => onSelectTool('media_bin')}
                  title="Open full Media Bin"
                >
                  <Maximize2 className="w-3 h-3" />
                </IconButton>
                <IconButton
                  variant="ghost"
                  size="xs"
                  onClick={onCloseMediaDrawer}
                  title="Close Folders panel"
                >
                  <X className="w-3.5 h-3.5" />
                </IconButton>
              </div>
            </div>
            <div className="flex-1 min-h-0 studio-scroll p-3">
              <MediaGallery
                compact
                currentProject={currentProject}
                projects={projects}
                activeFolder={activeFolder}
                setActiveFolder={setActiveFolder}
                selectedFile={selectedFile}
                setSelectedFile={setSelectedFile}
                onRefresh={onRefreshProjects}
                onNotify={onNotify}
              />
            </div>
          </aside>
        </>
      )}

      {/* Optional Right-Side Module Drawer (e.g. AI Script Agent / Gemini) */}
      {showRightDrawer && (
        <>
          <ResizeHandle
            orientation="vertical"
            invertDelta
            currentSize={effectiveAiWidth}
            minSize={MIN_AI_WIDTH}
            maxSize={maxAiWidth}
            onResizeStart={() => aiPane.onStart(effectiveAiWidth)}
            onResize={aiPane.onResize}
            onResizeEnd={aiPane.onEnd}
            onReset={aiPane.onReset}
          />
          <aside
            ref={aiPane.paneRef}
            style={{ width: `${effectiveAiWidth}px` }}
            className="shrink-0 h-full min-h-0 flex flex-col bg-surface border-l border-line-subtle"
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
