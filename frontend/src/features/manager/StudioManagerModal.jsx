import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpCircle, Blocks, Box, HardDrive, Info, Loader2, RotateCw, Trash2 } from 'lucide-react'
import { Alert, Badge, Button, Modal } from '../../components/ui'
import AboutTab from './AboutTab.jsx'
import ModelsTab from './ModelsTab.jsx'
import ModuleActionDialog from './ModuleActionDialog.jsx'
import ModulesTab from './ModulesTab.jsx'
import StorageTab from './StorageTab.jsx'
import UpdatesTab from './UpdatesTab.jsx'
import { useStudioManager } from './useStudioManager.js'

const TABS = [
  { id: 'modules', label: 'Install Tools', icon: Blocks },
  { id: 'updates', label: 'Updates', icon: ArrowUpCircle },
  { id: 'models', label: 'Model Manager', icon: Box },
  { id: 'storage', label: 'Storage & Runtime', icon: HardDrive },
  { id: 'about', label: 'About', icon: Info },
]

export default function StudioManagerModal({
  open,
  initialTab = 'modules',
  onClose,
  onModulesChanged,
  onRestartApp,
  onNotify,
}) {
  const [activeTab, setActiveTab] = useState(initialTab || 'modules')
  const [pendingAction, setPendingAction] = useState(null)
  const tabRefs = useRef([])

  useEffect(() => {
    if (open && initialTab) setActiveTab(initialTab)
  }, [open, initialTab])

  const mgr = useStudioManager({ open, onModulesChanged, onNotify })
  const handleRestart = onRestartApp ? () => onRestartApp('manager') : mgr.restartBackend

  const installedModelIds = useMemo(() => {
    const set = new Set()
    for (const m of mgr.modelsData?.items || []) {
      if (m.status === 'installed' || m.status === 'legacy_cache') set.add(m.id)
    }
    return set
  }, [mgr.modelsData])

  const handleTabKeyDown = useCallback((e, idx) => {
    let next = null
    if (e.key === 'ArrowRight') next = (idx + 1) % TABS.length
    else if (e.key === 'ArrowLeft') next = (idx - 1 + TABS.length) % TABS.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = TABS.length - 1
    if (next === null) return
    e.preventDefault()
    setActiveTab(TABS[next].id)
    const el = tabRefs.current[next]
    el?.focus()
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [])

  const legacyCount = mgr.modelsData?.legacy_items?.length || 0
  const moduleUpdateCount = Number(mgr.modulesData?.update_count || 0)
  const coreUpdateCount = mgr.coreUpdate?.remote_configured && mgr.coreUpdate?.update_available ? 1 : 0
  const totalUpdates = moduleUpdateCount + coreUpdateCount
  const restartRequired =
    Boolean(mgr.coreRestartNeeded) ||
    Boolean(mgr.modulesData?.restart_required) ||
    mgr.jobs.some((j) => j.status === 'completed' && j.restart_required)

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Studio Manager"
        subtitle="Tools, portable AI models & runtime storage"
        icon={Blocks}
        maxWidth="max-w-4xl"
      >
        {/* Accessible Single-Row Underline Tabs */}
        <div className="px-4 bg-panel shrink-0 flex items-center justify-between gap-2 border-b border-line-subtle">
          <div role="tablist" aria-label="Studio Manager sections" className="studio-tab-bar border-b-0">
            {TABS.map((tab, idx) => {
              const Icon = tab.icon
              const selected = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el
                  }}
                  type="button"
                  role="tab"
                  id={`sm-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`sm-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className="studio-tab"
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.id === 'updates' && totalUpdates > 0 && (
                    <Badge tone="accent" size="xxs">
                      {totalUpdates}
                    </Badge>
                  )}
                  {tab.id === 'models' && legacyCount > 0 && (
                    <Badge tone="info" size="xxs">
                      {legacyCount}
                    </Badge>
                  )}
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {mgr.activeJobs.length > 0 && (
              <Badge tone="info">
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                {mgr.activeJobs.length} running
              </Badge>
            )}
            {mgr.jobs.length > 0 && mgr.activeJobs.length === 0 && (
              <Button size="xs" variant="ghost" icon={Trash2} onClick={mgr.clearJobs}>
                Clear log
              </Button>
            )}
          </div>
        </div>

        {/* Restart Banner if Windows locked native files during uninstall */}
        {restartRequired && (
          <div className="px-4 pt-3 shrink-0">
            <Alert tone="warning" compact>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>Restart Fstudio to apply updates and finish cleaning up files.</span>
                <Button
                  size="xs"
                  variant="warning"
                  icon={RotateCw}
                  loading={mgr.busyAction === 'restart'}
                  onClick={handleRestart}
                >
                  Restart Now
                </Button>
              </div>
            </Alert>
          </div>
        )}

        {mgr.error && (
          <div className="px-4 pt-3 shrink-0">
            <Alert tone="error" compact>
              {mgr.error}
            </Alert>
          </div>
        )}

        {/* Active Tab Panel */}
        <div
          role="tabpanel"
          id={`sm-panel-${activeTab}`}
          aria-labelledby={`sm-tab-${activeTab}`}
          className="flex-1 min-h-[380px] overflow-y-auto p-4 bg-canvas"
        >
          {activeTab === 'about' ? (
            <AboutTab coreVersion={mgr.coreUpdate?.core_version || mgr.modulesData?.core_version} />
          ) : mgr.loading && !mgr.modulesData ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-ink-muted">
              <Loader2 className="w-4 h-4 animate-spin text-accent" />
              <span>Loading Studio Manager...</span>
            </div>
          ) : activeTab === 'modules' ? (
            <ModulesTab
              modulesData={mgr.modulesData}
              jobs={mgr.jobs}
              busyAction={mgr.busyAction}
              onRequestInstall={(module) => setPendingAction({ mode: 'install', module })}
              onRequestUninstall={(module) => setPendingAction({ mode: 'uninstall', module })}
              onToggleModule={mgr.toggleModule}
              onUploadZip={mgr.uploadModuleZip}
              onRefreshCatalog={mgr.refreshCatalog}
              onOpenFolder={mgr.openFolder}
              onCancelJob={mgr.cancelJob}
            />
          ) : activeTab === 'updates' ? (
            <UpdatesTab
              modulesData={mgr.modulesData}
              coreUpdate={mgr.coreUpdate}
              coreRestartNeeded={mgr.coreRestartNeeded}
              jobs={mgr.jobs}
              busyAction={mgr.busyAction}
              onCheckAll={mgr.checkAllUpdates}
              onApplyCoreUpdate={mgr.applyCoreUpdate}
              onUpdateModule={mgr.installModule}
              onUpdateAllModules={mgr.updateAllModules}
              onInstallNew={(module) => setPendingAction({ mode: 'install', module })}
              onRestart={handleRestart}
              onCancelJob={mgr.cancelJob}
            />
          ) : activeTab === 'models' ? (
            <ModelsTab
              modelsData={mgr.modelsData}
              jobs={mgr.jobs}
              busyAction={mgr.busyAction}
              onRescan={mgr.loadModels}
              onInstallModel={mgr.installModel}
              onImportModel={mgr.importExternalModel}
              onDeleteModel={mgr.deleteModel}
              onMigrateLegacy={mgr.migrateLegacyModels}
              onSetModelsDir={mgr.setModelsDirectory}
              onOpenFolder={mgr.openFolder}
              onCancelJob={mgr.cancelJob}
            />
          ) : (
            <StorageTab
              storageData={mgr.storageData}
              busyAction={mgr.busyAction}
              onClearCaches={mgr.clearCaches}
              onOpenFolder={mgr.openFolder}
            />
          )}
        </div>
      </Modal>

      <ModuleActionDialog
        action={pendingAction}
        diskFreeBytes={mgr.modulesData?.disk_free_bytes || 0}
        devGitMode={Boolean(mgr.modulesData?.dev_git_mode)}
        installedModelIds={installedModelIds}
        busy={Boolean(mgr.busyAction)}
        onClose={() => setPendingAction(null)}
        onConfirmInstall={async (payload) => {
          await mgr.installModule(payload)
          setPendingAction(null)
        }}
        onConfirmUninstall={async (payload) => {
          await mgr.uninstallModule(payload)
          setPendingAction(null)
        }}
      />
    </>
  )
}
