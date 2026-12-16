import { useEffect, useState } from 'react'

export function useStoredToggle(storageKey, defaultValue = false) {
  const [open, setOpen] = useState(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      return raw == null ? defaultValue : raw === '1'
    } catch {
      return defaultValue
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, open ? '1' : '0')
    } catch {
      // Ignore storage quota errors
    }
  }, [storageKey, open])

  return [open, setOpen]
}
