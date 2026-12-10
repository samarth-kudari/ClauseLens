import { useEffect, useState } from 'react'

function getSystemDark() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

function getStoredScheme() {
  try {
    const val = localStorage.getItem('color-scheme')
    return val === 'light' || val === 'dark' ? val : null
  } catch {
    return null
  }
}

export function useTheme() {
  const [override, setOverride] = useState(getStoredScheme)
  const [systemDark, setSystemDark] = useState(getSystemDark)

  const resolvedTheme = override || (systemDark ? 'dark' : 'light')

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e) => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)

    const onStorage = (e) => {
      if (e.key === 'color-scheme') {
        setOverride(e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : null)
      }
    }
    window.addEventListener('storage', onStorage)

    return () => {
      mq.removeEventListener('change', onChange)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  useEffect(() => {
    const meta = document.querySelector('meta[name="color-scheme"]')
    if (meta) {
      meta.content = override || 'light dark'
    }
    if (override) {
      document.documentElement.dataset.theme = override
    } else {
      delete document.documentElement.dataset.theme
    }
  }, [override])

  function toggleTheme() {
    const target = resolvedTheme === 'dark' ? 'light' : 'dark'
    const sys = getSystemDark() ? 'dark' : 'light'
    if (target === sys) {
      setOverride(null)
      try {
        localStorage.removeItem('color-scheme')
      } catch {}
    } else {
      setOverride(target)
      try {
        localStorage.setItem('color-scheme', target)
      } catch {}
    }
  }

  return { resolvedTheme, toggleTheme }
}
