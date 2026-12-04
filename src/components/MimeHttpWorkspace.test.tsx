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

describe('MIME / HTTP reference workspace', () => {
  it('discovers the tool, preserves ambiguous matches, and invalidates results on mode/input changes', async () => {
    const user = userEvent.setup()
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'MIME')
    const link = screen.getByRole('link', { name: 'MIME / HTTP reference' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'MIME / HTTP reference', level: 1 })
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Reference' }).value).toBe('extension')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Look up reference' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(JSON.parse(output.value).matches).toHaveLength(2)
    expect(output.readOnly).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(copy).toHaveBeenLastCalledWith(output.value)

    for (const mode of ['mime', 'status', 'method']) {
      await user.selectOptions(screen.getByRole('combobox', { name: 'Reference' }), mode)
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Look up reference' }))
      expect(JSON.parse((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).reference).toBe(mode)
    }
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'HEAD' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
  })

  it('downloads the complete selected table as inert JSON', async () => {
    const user = userEvent.setup()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:mime-http')
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = vi.fn()
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-mime-http.json')
    })
    try {
      window.history.replaceState(null, '', '/#mime-http')
      render(<App />)
      await user.click(screen.getByRole('button', { name: 'Look up reference' }))
      const output = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      expect(JSON.parse(output).matches).toHaveLength(27)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete JSON reference')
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

  it('focuses no-match errors, keeps content private, and discards input after navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const open = vi.spyOn(window, 'open')
    const log = vi.spyOn(console, 'log')
    window.history.replaceState(null, '', '/#mime-http')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'private-marker' } })
    await user.click(screen.getByRole('button', { name: 'Look up reference' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('No matching entry')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '<img src="https://never-fetch.example/private-marker">' } })
    await user.click(screen.getByRole('button', { name: 'Look up reference' }))
    expect((await screen.findByRole('alert')).textContent).toContain('one ASCII extension')
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#mime-http')
    expect(window.location.search).toBe('')
    expect(window.localStorage.length).toBe(1)
    expect(Object.keys(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}'))).toEqual(['theme', 'favorites', 'recentTools', 'explicitRunButton'])
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}').recentTools).toEqual([{ id: 'mime-http', lastUsed: expect.any(Number) }])
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('private-marker')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Look up reference' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'MIME / HTTP reference' }))
    await screen.findByRole('heading', { name: 'MIME / HTTP reference', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
