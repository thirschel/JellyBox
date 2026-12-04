// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { loadPreferences, PREFERENCES_KEY, savePreferences } from './preferences'
import { formatLastUsed } from './recent-tools'

beforeEach(() => window.localStorage.clear())

describe('tool execution preferences', () => {
  it('defaults Explicit run button to off in a new browser profile', () => {
    expect(loadPreferences().preferences.explicitRunButton).toBe(false)
  })

  it('round-trips an explicit-run opt-in without saving tool content', () => {
    const { preferences } = loadPreferences()
    expect(savePreferences({ ...preferences, explicitRunButton: true })).toBe('')
    expect(loadPreferences().preferences.explicitRunButton).toBe(true)
  })

  it.each(['true', 1, null])('reports an invalid explicit-run preference (%s) and restores the default', (explicitRunButton) => {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'dark', favorites: [], explicitRunButton }))
    const loaded = loadPreferences()
    expect(loaded.notice).toContain('could not be read')
    expect(loaded.preferences.explicitRunButton).toBe(false)
  })
})

describe('recent tool preferences', () => {
  it('loads older preferences without losing theme or favorites', () => {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'dark', favorites: ['json'] }))
    expect(loadPreferences()).toEqual({
      preferences: { theme: 'dark', favorites: ['json'], recentTools: [], explicitRunButton: false },
      notice: '',
    })
  })

  it('keeps the newest entry per tool, sorts visits, and retains only IDs and times', () => {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({
      theme: 'light',
      favorites: [],
      recentTools: [
        { id: 'json', lastUsed: 200, input: 'private draft' },
        { id: 'case', lastUsed: 1000 },
        { id: 'json', lastUsed: 800 },
      ],
    }))
    const loaded = loadPreferences()
    expect(loaded.notice).toBe('')
    expect(loaded.preferences.recentTools).toEqual([
      { id: 'case', lastUsed: 1000 },
      { id: 'json', lastUsed: 800 },
    ])
    expect(savePreferences(loaded.preferences)).toBe('')
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('private draft')
    expect(loadPreferences().preferences).toEqual(loaded.preferences)
  })

  it.each([
    { name: 'a non-array history', value: {} },
    { name: 'an unknown tool', value: [{ id: 'missing-tool', lastUsed: 1000 }] },
    { name: 'a missing timestamp', value: [{ id: 'json' }] },
    { name: 'a string timestamp', value: [{ id: 'json', lastUsed: '1000' }] },
    { name: 'a negative timestamp', value: [{ id: 'json', lastUsed: -1 }] },
    { name: 'a fractional timestamp', value: [{ id: 'json', lastUsed: 0.5 }] },
    { name: 'an unrenderable date', value: [{ id: 'json', lastUsed: 8_640_000_000_000_001 }] },
  ])('reports $name instead of rendering corrupt history', ({ value }) => {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'light', favorites: [], recentTools: value }))
    const loaded = loadPreferences()
    expect(loaded.notice).toContain('could not be read')
    expect(loaded.preferences.recentTools).toEqual([])
  })
})

describe('last-used times', () => {
  it.each([
    [-60_000, 'Just now'],
    [0, 'Just now'],
    [59_999, 'Just now'],
    [60_000, '1 minute ago'],
    [5 * 60_000, '5 minutes ago'],
    [60 * 60_000, '1 hour ago'],
    [2 * 24 * 60 * 60_000, '2 days ago'],
    [30 * 24 * 60 * 60_000, '1 month ago'],
    [365 * 24 * 60 * 60_000, '1 year ago'],
  ] as const)('formats an elapsed time of %i milliseconds as %s', (elapsed, label) => {
    const now = 1_800_000_000_000
    expect(formatLastUsed(now - elapsed, now)).toBe(label)
  })
})
