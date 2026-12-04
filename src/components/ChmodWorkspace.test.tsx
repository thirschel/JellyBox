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

describe('chmod calculator workspace', () => {
  it('discovers and converts both formats with special bits and clears stale exports after edits', async () => {
    const user = userEvent.setup()
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'chmod')
    const link = screen.getByRole('link', { name: 'chmod calculator' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'chmod calculator', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Calculate permissions' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(JSON.parse(output.value)).toMatchObject({ octal: '4755', symbolic: 'rwsr-xr-x', special: { setuid: true } })
    expect(output.readOnly).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(copy).toHaveBeenLastCalledWith(output.value)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '--S--S--T' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Calculate permissions' }))
    expect(JSON.parse((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value)).toMatchObject({
      octal: '7000', symbolic: '--S--S--T', user: { execute: false }, group: { execute: false }, other: { execute: false },
      special: { setuid: true, setgid: true, sticky: true },
    })
  })

  it('downloads the complete permission report as JSON', async () => {
    const user = userEvent.setup()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:chmod')
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = vi.fn()
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-chmod.json')
    })
    try {
      window.history.replaceState(null, '', '/#chmod')
      render(<App />)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '1777' } })
      await user.click(screen.getByRole('button', { name: 'Calculate permissions' }))
      const output = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      expect(JSON.parse(output).symbolic).toBe('rwxrwxrwt')
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete JSON report')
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

  it('focuses invalid-input errors, keeps content inert/private, and resets on navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const open = vi.spyOn(window, 'open')
    const log = vi.spyOn(console, 'log')
    window.history.replaceState(null, '', '/#chmod')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'rwxrwxrwS' } })
    await user.click(screen.getByRole('button', { name: 'Calculate permissions' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('t/T only in other execute position')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '<img src="https://never-fetch.example/private-marker">' } })
    await user.click(screen.getByRole('button', { name: 'Calculate permissions' }))
    await screen.findByRole('alert')
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#chmod')
    expect(window.location.search).toBe('')
    expect(Object.keys(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}'))).toEqual(['theme', 'favorites', 'recentTools', 'explicitRunButton'])
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}').recentTools).toEqual([{ id: 'chmod', lastUsed: expect.any(Number) }])
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('private-marker')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Calculate permissions' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'chmod calculator' }))
    await screen.findByRole('heading', { name: 'chmod calculator', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
