import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

function workspaceLocation(location: Pick<Location, 'origin' | 'pathname' | 'search' | 'hash'>) {
  return `${location.origin}${location.pathname}${location.search}#${location.hash.slice(1) || 'home'}`
}

function leavingLink(event: MouseEvent, currentLocation: string) {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return false
  const link = event.target instanceof Element ? event.target.closest('a[data-workspace-navigation], a.tool-link, a.brand') : null
  if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('href') || link.hasAttribute('download')) return false
  const target = link.getAttribute('target') ?? document.querySelector<HTMLBaseElement>('base[target]')?.target ?? ''
  return (!target || target.toLowerCase() === '_self') && link.origin === window.location.origin
    && workspaceLocation(link) !== currentLocation
}

interface Navigation {
  location: string
  leaving: boolean
  pending: Map<MouseEvent, number>
  events: EventTarget
}

const NavigationContext = createContext<Navigation | null>(null)

export function WorkspaceNavigationProvider({ children, onNavigate }: { children: ReactNode; onNavigate?: () => void }) {
  const [navigation] = useState<Navigation>(() => ({
    location: workspaceLocation(window.location), leaving: false, pending: new Map(), events: new EventTarget(),
  }))
  const onNavigateRef = useRef(onNavigate)

  useLayoutEffect(() => { onNavigateRef.current = onNavigate })
  useLayoutEffect(() => {
    const settle = () => navigation.events.dispatchEvent(new Event('settled'))
    function clearPending() {
      for (const timer of navigation.pending.values()) window.clearTimeout(timer)
      navigation.pending.clear()
    }
    function leave() {
      if (navigation.leaving) return
      navigation.leaving = true
      navigation.events.dispatchEvent(new Event('leave'))
    }
    function onClick(event: MouseEvent) {
      if (!leavingLink(event, navigation.location) || navigation.pending.has(event)) return
      // Capture closes the publication guard before React can flush passive effects.
      // A later listener can still preventDefault, so irreversible cleanup waits for dispatch.
      const timer = window.setTimeout(() => {
        navigation.pending.delete(event)
        if (leavingLink(event, navigation.location)) leave()
        settle()
      }, 0)
      navigation.pending.set(event, timer)
    }
    function onLocationChange() {
      const next = workspaceLocation(window.location)
      clearPending()
      if (next !== navigation.location) leave()
      navigation.location = next
      navigation.leaving = false
      settle()
      onNavigateRef.current?.()
    }
    function onPageHide() {
      clearPending()
      leave()
      settle()
    }
    function onPageShow() {
      if (navigation.leaving) onLocationChange()
    }
    document.addEventListener('click', onClick, true)
    window.addEventListener('hashchange', onLocationChange)
    window.addEventListener('popstate', onLocationChange)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      clearPending()
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('hashchange', onLocationChange)
      window.removeEventListener('popstate', onLocationChange)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [navigation])

  return <NavigationContext.Provider value={navigation}>{children}</NavigationContext.Provider>
}

export function useWorkspaceNavigation(onLeave?: () => void) {
  const context = useContext(NavigationContext)
  if (!context) throw new Error('Workspace navigation needs WorkspaceNavigationProvider.')
  const navigation = context
  const location = useRef(navigation.location)
  const mounted = useRef(false)
  const onLeaveRef = useRef(onLeave)
  const publications = useRef(new Set<() => void>())

  useLayoutEffect(() => { onLeaveRef.current = onLeave })
  useLayoutEffect(() => {
    mounted.current = true
    const leave = () => {
      for (const cancel of publications.current) cancel()
      onLeaveRef.current?.()
    }
    navigation.events.addEventListener('leave', leave)
    return () => {
      mounted.current = false
      navigation.events.removeEventListener('leave', leave)
      leave()
    }
  }, [navigation])

  const isCurrent = useCallback(() => mounted.current && !navigation.leaving && location.current === navigation.location
    && workspaceLocation(window.location) === navigation.location
    && ![...navigation.pending.keys()].some((event) => leavingLink(event, navigation.location)), [navigation])

  const publishWhenCurrent = useCallback((publish: () => void): () => void => {
    if (!mounted.current || navigation.leaving) return () => {}
    if (!navigation.pending.size) {
      if (isCurrent()) publish()
      return () => {}
    }
    const cancel = () => {
      navigation.events.removeEventListener('settled', settled)
      publications.current.delete(cancel)
    }
    function settled() {
      if (navigation.pending.size) return
      cancel()
      if (isCurrent()) publish()
    }
    publications.current.add(cancel)
    navigation.events.addEventListener('settled', settled)
    return cancel
  }, [navigation, isCurrent])

  return useMemo(() => ({ isCurrent, publishWhenCurrent }), [isCurrent, publishWhenCurrent])
}
