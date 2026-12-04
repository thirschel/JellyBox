import { useCallback, useEffect, useEffectEvent, useRef } from 'react'
import { useWorkspaceNavigation } from './navigation'

export const AUTO_RUN_DELAY_MS = 300
export const AUTO_RUN_LIMIT = 50_000

export function useAutomaticRun<T>(input: T, enabled: boolean, run: (input: T) => void) {
  const pending = useRef<(() => void) | null>(null)
  const execute = useEffectEvent(run)
  const cancel = useCallback(() => {
    const cleanup = pending.current
    pending.current = null
    cleanup?.()
  }, [])
  const { publishWhenCurrent } = useWorkspaceNavigation(cancel)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let cancelPublication = () => {}
    const timer = window.setTimeout(() => {
      cancelPublication = publishWhenCurrent(() => {
        if (!cancelled) execute(input)
      })
    }, AUTO_RUN_DELAY_MS)
    pending.current = () => {
      cancelled = true
      window.clearTimeout(timer)
      cancelPublication()
    }
    return cancel
  }, [input, enabled, publishWhenCurrent, cancel])

  return cancel
}
