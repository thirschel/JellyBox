// @vitest-environment jsdom
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceNavigationProvider, useWorkspaceNavigation } from './navigation'

beforeEach(() => {
  vi.useFakeTimers()
  window.history.replaceState(null, '', '/#json')
})
afterEach(() => {
  cleanup()
  document.querySelectorAll('[data-navigation-test]').forEach((element) => element.remove())
  vi.useRealTimers()
})

function link(href = '#csv', className = 'tool-link') {
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.className = className
  anchor.dataset.navigationTest = ''
  document.body.append(anchor)
  return anchor
}

describe('App-owned workspace navigation', () => {
  it('closes the capture guard before target handlers, then retries a publication after late preventDefault', () => {
    const leave = vi.fn()
    const publish = vi.fn()
    const { result } = renderHook(() => useWorkspaceNavigation(leave), { wrapper: WorkspaceNavigationProvider })
    const anchor = link()
    anchor.addEventListener('click', () => {
      expect(result.current.isCurrent()).toBe(false)
      result.current.publishWhenCurrent(publish)
      expect(publish).not.toHaveBeenCalled()
    })
    window.addEventListener('click', (event) => event.preventDefault(), { once: true })
    fireEvent.click(anchor)
    expect(leave).not.toHaveBeenCalled()
    act(() => vi.runOnlyPendingTimers())
    expect(result.current.isCurrent()).toBe(true)
    expect(leave).not.toHaveBeenCalled()
    expect(publish).toHaveBeenCalledOnce()
  })

  it('discards deferred publications and invalidates before App handles a confirmed location change', () => {
    const order: string[] = []
    const leave = vi.fn(() => order.push('leave'))
    const navigate = vi.fn(() => order.push('navigate'))
    const publish = vi.fn()
    const { result } = renderHook(() => useWorkspaceNavigation(leave), {
      wrapper: ({ children }) => <WorkspaceNavigationProvider onNavigate={navigate}>{children}</WorkspaceNavigationProvider>,
    })
    const anchor = link()
    anchor.addEventListener('click', () => result.current.publishWhenCurrent(publish))
    fireEvent.click(anchor)
    expect(result.current.isCurrent()).toBe(false)
    act(() => {
      window.history.replaceState(null, '', '/#csv')
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(order).toEqual(['leave', 'navigate'])
    act(() => vi.runOnlyPendingTimers())
    expect(leave).toHaveBeenCalledOnce()
    expect(publish).not.toHaveBeenCalled()
    expect(result.current.isCurrent()).toBe(false)
  })

  it.each([
    { name: 'Ctrl', modifiers: { ctrlKey: true } },
    { name: 'Cmd', modifiers: { metaKey: true } },
    { name: 'Shift', modifiers: { shiftKey: true } },
    { name: 'Alt', modifiers: { altKey: true } },
    { name: 'middle button', modifiers: { button: 1 } },
    { name: 'right button', modifiers: { button: 2 } },
    { name: 'same tool', href: '#json' },
    { name: 'same tool absolute path', href: '/#json' },
    { name: 'skip link', href: '#main-content', className: 'skip-link' },
    { name: 'external origin', href: 'https://example.test/#csv' },
    { name: 'download', download: true },
    { name: 'new tab', target: '_blank' },
    { name: 'named target', target: 'other-tab' },
    { name: 'parent target', target: '_parent' },
    { name: 'top target', target: '_top' },
  ])('does not close the guard for $name links/clicks', (test) => {
    const leave = vi.fn()
    const { result } = renderHook(() => useWorkspaceNavigation(leave), { wrapper: WorkspaceNavigationProvider })
    const anchor = link(test.href, test.className)
    if (test.target) anchor.target = test.target
    if (test.download) anchor.download = 'local.txt'
    anchor.addEventListener('click', (event) => {
      expect(result.current.isCurrent()).toBe(true)
      event.preventDefault()
    })
    fireEvent.click(anchor, test.modifiers)
    act(() => vi.runOnlyPendingTimers())
    expect(leave).not.toHaveBeenCalled()
    expect(result.current.isCurrent()).toBe(true)
  })

  it('respects navigation prevented before capture and inherited non-self targets', () => {
    const leave = vi.fn()
    const { result } = renderHook(() => useWorkspaceNavigation(leave), { wrapper: WorkspaceNavigationProvider })
    const anchor = link()
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    event.preventDefault()
    fireEvent(anchor, event)
    expect(result.current.isCurrent()).toBe(true)
    const base = document.createElement('base')
    base.target = '_blank'
    base.dataset.navigationTest = ''
    document.head.append(base)
    anchor.addEventListener('click', (click) => {
      expect(result.current.isCurrent()).toBe(true)
      click.preventDefault()
    })
    fireEvent.click(anchor)
    act(() => vi.runOnlyPendingTimers())
    expect(leave).not.toHaveBeenCalled()
  })

  it.each(['tool-link', 'brand', 'rail-item', 'topbar-home', 'home-open-link', 'home-quick-card'])('treats a primary %s link with an explicit case-insensitive self target as navigation', (className) => {
    const leave = vi.fn()
    const { result } = renderHook(() => useWorkspaceNavigation(leave), { wrapper: WorkspaceNavigationProvider })
    const anchor = link('#home', className)
    anchor.setAttribute('data-workspace-navigation', '')
    anchor.target = '_SELF'
    fireEvent.click(anchor)
    expect(result.current.isCurrent()).toBe(false)
    act(() => vi.runOnlyPendingTimers())
    expect(leave).toHaveBeenCalledOnce()
  })

  it.each(['/', '/#', '/#home'])('keeps Home aliases current at %s', (href) => {
    window.history.replaceState(null, '', '/#home')
    const leave = vi.fn()
    const { result } = renderHook(() => useWorkspaceNavigation(leave), { wrapper: WorkspaceNavigationProvider })
    const anchor = link(href, 'rail-item')
    anchor.setAttribute('data-workspace-navigation', '')
    anchor.addEventListener('click', (event) => {
      expect(result.current.isCurrent()).toBe(true)
      event.preventDefault()
    })
    fireEvent.click(anchor)
    act(() => vi.runOnlyPendingTimers())
    expect(leave).not.toHaveBeenCalled()
    expect(result.current.isCurrent()).toBe(true)
  })

  it.each(['hashchange', 'popstate'])('invalidates synchronously on %s and blocks actions before the event arrives', (type) => {
    const leave = vi.fn()
    const publish = vi.fn()
    const { result } = renderHook(() => useWorkspaceNavigation(leave), { wrapper: WorkspaceNavigationProvider })
    window.history.replaceState(null, '', '/#csv')
    expect(result.current.isCurrent()).toBe(false)
    result.current.publishWhenCurrent(publish)
    expect(publish).not.toHaveBeenCalled()
    act(() => window.dispatchEvent(new Event(type)))
    expect(leave).toHaveBeenCalledOnce()
    expect(result.current.isCurrent()).toBe(false)
  })

  it('keeps callbacks stable across renders while invoking the latest cleanup', () => {
    const first = vi.fn()
    const latest = vi.fn()
    const { result, rerender } = renderHook(({ leave }) => useWorkspaceNavigation(leave), {
      wrapper: WorkspaceNavigationProvider, initialProps: { leave: first },
    })
    const original = result.current
    rerender({ leave: latest })
    expect(result.current).toBe(original)
    act(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))
    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledOnce()
    expect(result.current.isCurrent()).toBe(false)
    act(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
    expect(result.current.isCurrent()).toBe(true)
  })

  it('cancels a superseded publication and releases subscriptions, pending timers and work on unmount', () => {
    const leave = vi.fn()
    const publish = vi.fn()
    const { result, unmount } = renderHook(() => useWorkspaceNavigation(leave), { wrapper: WorkspaceNavigationProvider })
    const anchor = link()
    anchor.addEventListener('click', (event) => {
      const cancel = result.current.publishWhenCurrent(publish)
      cancel()
      event.preventDefault()
    })
    fireEvent.click(anchor)
    act(() => vi.runOnlyPendingTimers())
    expect(publish).not.toHaveBeenCalled()
    fireEvent.click(anchor)
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    const old = result.current
    unmount()
    expect(leave).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    expect(old.isCurrent()).toBe(false)
    old.publishWhenCurrent(publish)
    act(() => window.dispatchEvent(new HashChangeEvent('hashchange')))
    expect(leave).toHaveBeenCalledOnce()
    expect(publish).not.toHaveBeenCalled()
  })
})
