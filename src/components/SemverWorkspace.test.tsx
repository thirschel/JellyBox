// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('SemVer calculator workspace', () => {
  it('discovers and parses the tool, compares exact versions, and invalidates results on input/operation edits', async () => {
    const user = userEvent.setup()
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'SemVer')
    const link = screen.getByRole('link', { name: 'SemVer calculator' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'SemVer calculator', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Calculate version' }))
    const parsed = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(JSON.parse(parsed.value)).toMatchObject({ major: '1', minor: '2', patch: '3', prerelease: ['rc', '1'], build: ['build', '007'] })
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(copy).toHaveBeenLastCalledWith(parsed.value)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'compare')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '9007199254740993.0.0\n9007199254740992.0.0' } })
    await user.click(screen.getByRole('button', { name: 'Calculate version' }))
    expect(JSON.parse((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value)).toMatchObject({ precedence: 1, relation: '>' })
    for (const [operation, version] of [['major', '2.0.0'], ['minor', '1.3.0'], ['patch', '1.2.4']] as const) {
      await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), operation)
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Calculate version' }))
      expect(JSON.parse((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).version).toBe(version)
    }
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '1.0.0' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
  })

  it('downloads complete parsed JSON while preserving large numeric lexemes', async () => {
    const user = userEvent.setup()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:semver')
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = vi.fn()
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-semver.json')
    })
    try {
      window.history.replaceState(null, '', '/#semver')
      render(<App />)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '9007199254740993.2.3+007' } })
      await user.click(screen.getByRole('button', { name: 'Calculate version' }))
      const output = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      expect(JSON.parse(output).major).toBe('9007199254740993')
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete JSON result')
      expect(blob.type).toBe('application/json;charset=utf-8')
      const text = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(text).toBe(output)
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('focuses strict-validation errors, keeps input private and inert, and clears on navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const log = vi.spyOn(console, 'log')
    const open = vi.spyOn(window, 'open')
    window.history.replaceState(null, '', '/#semver')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '1.2.3-01' } })
    await user.click(screen.getByRole('button', { name: 'Calculate version' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('Numeric prerelease identifiers')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '1.2.3+<img src="https://never-fetch.example/private-marker">' } })
    await user.click(screen.getByRole('button', { name: 'Calculate version' }))
    expect((await screen.findByRole('alert')).textContent).toContain('strict SemVer')
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#semver')
    expect(window.location.search).toBe('')
    expect(Object.keys(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}'))).toEqual(['theme', 'favorites', 'recentTools', 'explicitRunButton'])
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}').recentTools).toEqual([{ id: 'semver', lastUsed: expect.any(Number) }])
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('private-marker')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Calculate version' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'SemVer calculator' }))
    await screen.findByRole('heading', { name: 'SemVer calculator', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
