import { useCallback, useEffect, useState } from 'react'

export const THEMES = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'eye-care', label: 'Eye Care' },
]

const STORAGE_KEY = 'studioos:theme'

function readInitialTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'dark' || saved === 'light' || saved === 'eye-care') return saved
  } catch {
    // Ignore storage errors
  }
  return 'dark'
}

export function useTheme() {
  const [theme, setThemeState] = useState(readInitialTheme)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    try {
      localStorage.setItem(STORAGE_KEY, theme)
    } catch {
      // Ignore storage errors
    }
  }, [theme])

  const setTheme = useCallback((nextTheme) => {
    if (nextTheme === 'dark' || nextTheme === 'light' || nextTheme === 'eye-care') {
      setThemeState(nextTheme)
    }
  }, [])

  return { theme, setTheme, themes: THEMES }
}
