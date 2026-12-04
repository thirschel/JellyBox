import { useEffect, useState } from 'react'
import type { Theme } from './preferences'

export function useTheme(theme: Theme) {
  const [systemDark, setSystemDark] = useState(() =>
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  const resolved = theme === 'system' ? systemDark ? 'dark' : 'light' : theme

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => { document.documentElement.dataset.theme = resolved }, [resolved])
  return resolved
}
