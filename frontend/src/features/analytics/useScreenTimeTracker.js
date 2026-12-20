import { useEffect, useRef } from 'react'
import { API_URL } from '../../api/client.js'

const HEARTBEAT_MS = 30_000
const IDLE_CUTOFF_MS = 120_000

/**
 * Lightweight AFK-proof screen-time tracker.
 * Only logs active seconds when the tab is visible AND user interacted within the last 2 minutes.
 */
export function useScreenTimeTracker({ projectPath = '', toolId = 'workspace' }) {
  const stateRef = useRef({ projectPath, toolId })
  const lastActivityRef = useRef(Date.now())

  useEffect(() => {
    stateRef.current = { projectPath: projectPath || '', toolId: toolId || 'workspace' }
  }, [projectPath, toolId])

  // Broadcast active project immediately to backend so Chrome Companion stays strictly synced
  useEffect(() => {
    fetch(`${API_URL}/api/system/active-project`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_path: projectPath || '' }),
    }).catch(() => {})
  }, [projectPath])

  useEffect(() => {
    let lastMoveStamp = 0
    const markActive = () => {
      lastActivityRef.current = Date.now()
    }
    const onMove = () => {
      const now = Date.now()
      if (now - lastMoveStamp > 4000) {
        lastMoveStamp = now
        lastActivityRef.current = now
      }
    }

    window.addEventListener('pointerdown', markActive, { passive: true })
    window.addEventListener('keydown', markActive, { passive: true })
    window.addEventListener('wheel', onMove, { passive: true })
    window.addEventListener('mousemove', onMove, { passive: true })

    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastActivityRef.current > IDLE_CUTOFF_MS) return
      const { projectPath: curProject, toolId: curTool } = stateRef.current
      fetch(`${API_URL}/api/analytics/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_path: curProject,
          tool_id: curTool,
          seconds: Math.round(HEARTBEAT_MS / 1000),
        }),
      }).catch(() => {})
    }, HEARTBEAT_MS)

    return () => {
      window.clearInterval(timer)
      window.removeEventListener('pointerdown', markActive)
      window.removeEventListener('keydown', markActive)
      window.removeEventListener('wheel', onMove)
      window.removeEventListener('mousemove', onMove)
    }
  }, [])
}
