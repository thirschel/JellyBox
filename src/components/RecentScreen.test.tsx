// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { RecentScreen } from './RecentScreen'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('refreshes relative times while open and on focus, and releases its timer on leaving', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-03T21:00:00Z'))
  const lastUsed = Date.now() - 59_000
  const view = render(<RecentScreen recentTools={[{ id: 'json', lastUsed }]} headingRef={null} />)
  const time = screen.getByText('Just now')
  expect(time.getAttribute('datetime')).toBe(new Date(lastUsed).toISOString())
  expect(time.getAttribute('title')).toBe(new Date(lastUsed).toLocaleString())
  act(() => vi.advanceTimersByTime(60_000))
  expect(screen.getByText('1 minute ago')).toBeTruthy()
  vi.setSystemTime(lastUsed + 2 * 60 * 60_000)
  fireEvent.focus(window)
  expect(screen.getByText('2 hours ago')).toBeTruthy()
  view.unmount()
  expect(vi.getTimerCount()).toBe(0)
})
