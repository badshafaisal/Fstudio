import { AlertCircle, CheckCircle2, RotateCw } from 'lucide-react'
import { API_URL } from '../api/client.js'
import { Button, ConfirmDialog, Modal } from '../components/ui'

export async function runCoreUpdateRequest() {
  const res = await fetch(`${API_URL}/api/system/update`, { method: 'POST' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || `Update failed (${res.status})`)
  if (data.updated) {
    const syncedText =
      Array.isArray(data.synced) && data.synced.length > 0
        ? ` Synced: ${data.synced.join(', ')}.`
        : ''
    return {
      kind: 'done',
      title: 'Update Done',
      restartRequired: Boolean(data.restart_required),
      message: `Fstudio has been updated successfully.${syncedText}${
        data.restart_required ? ' Restart is recommended to load updated backend code.' : ''
      }`,
    }
  }
  return {
    kind: 'up-to-date',
    title: 'Up to Date',
    message: 'You are already running the latest version.',
  }
}

export function getProjectFromUrl() {
  try {
    return new URLSearchParams(window.location.search).get('project') || ''
  } catch {
    return ''
  }
}

export function setProjectInUrl(projectPath, replace = false) {
  try {
    const url = new URL(window.location.href)
    if (projectPath) url.searchParams.set('project', projectPath)
    else url.searchParams.delete('project')
    const nextUrl = `${url.pathname}${url.search}${url.hash}`
    if (replace) window.history.replaceState({ project: projectPath }, '', nextUrl)
    else window.history.pushState({ project: projectPath }, '', nextUrl)
  } catch {
    // Ignore history errors
  }
}

export function findFileInNodes(nodes = [], targetPath) {
  if (!targetPath) return null
  for (const node of nodes) {
    if (node.type === 'file' && node.path === targetPath) return node
    if (node.type === 'folder' && node.children?.length) {
      const found = findFileInNodes(node.children, targetPath)
      if (found) return found
    }
  }
  return null
}

export function UpdateStatusModal({ dialog, onClose, onRestartNow }) {
  return (
    <Modal
      open={Boolean(dialog)}
      onClose={onClose}
      title={dialog?.title || ''}
      icon={dialog?.kind === 'error' ? AlertCircle : CheckCircle2}
      iconClassName={dialog?.kind === 'error' ? 'text-danger' : 'text-accent'}
      maxWidth="max-w-xs"
    >
      {dialog && (
        <div className="p-4 space-y-3">
          <p className="text-xs text-ink-2 leading-relaxed">{dialog.message}</p>
          <div className="flex justify-end gap-2 pt-1">
            {dialog.restartRequired ? (
              <>
                <Button variant="ghost" size="md" onClick={onClose}>
                  Later
                </Button>
                <Button variant="primary" size="md" icon={RotateCw} onClick={onRestartNow}>
                  Restart Now
                </Button>
              </>
            ) : (
              <Button variant="secondary" size="md" onClick={onClose}>
                OK
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}

export function RestartConfirmModal({ restartConfirm, onClose, onConfirm }) {
  const activeJobs = restartConfirm?.activeJobs || 0
  return (
    <ConfirmDialog
      open={Boolean(restartConfirm)}
      onClose={onClose}
      onConfirm={onConfirm}
      tone={activeJobs > 0 ? 'warning' : 'accent'}
      icon={activeJobs > 0 ? undefined : RotateCw}
      title={activeJobs > 0 ? 'Background Jobs Running' : 'Restart Fstudio?'}
      message={
        activeJobs > 0
          ? `${activeJobs} background job${activeJobs === 1 ? ' is' : 's are'} still running. Restarting now will interrupt them.`
          : 'Backend, frontend, and the terminal launcher will restart and reload this page automatically.'
      }
      confirmLabel={activeJobs > 0 ? 'Restart Anyway' : 'Restart'}
      cancelLabel="Cancel"
      confirmIcon={RotateCw}
    />
  )
}
