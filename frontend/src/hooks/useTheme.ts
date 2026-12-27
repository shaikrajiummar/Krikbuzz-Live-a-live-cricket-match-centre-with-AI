import { useCallback, useEffect, useState } from 'react'

export type Theme = 'light' | 'dark' | 'system'

const THEME_KEY = 'krikbuzz-theme'

function getStoredTheme(): Theme {
  if (typeof window === 'undefined') return 'system'
  try {
    const val = localStorage.getItem(THEME_KEY)
    if (val === 'light' || val === 'dark' || val === 'system') return val
  } catch {
    // Ignore storage errors.
  }
  return 'system'
}

function resolveIsDark(theme: Theme): boolean {
  if (typeof window === 'undefined') return false
  if (theme === 'dark') return true
  if (theme === 'light') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(getStoredTheme)
  const [isDark, setIsDark] = useState<boolean>(() => resolveIsDark(getStoredTheme()))

  useEffect(() => {
    const apply = () => {
      const dark = resolveIsDark(theme)
      setIsDark(dark)
      document.documentElement.classList.toggle('dark', dark)
    }

    apply()

    if (theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      mq.addEventListener('change', apply)
      return () => mq.removeEventListener('change', apply)
    }
    return undefined
  }, [theme])

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next)
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      // Ignore storage errors.
    }
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme(resolveIsDark(theme) ? 'light' : 'dark')
  }, [theme, setTheme])

  return { theme, isDark, setTheme, toggleTheme }
}

