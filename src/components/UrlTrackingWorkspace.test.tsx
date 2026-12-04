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
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('URL tracking cleaner workspace', () => {
  it('discovers the Data tool and copies/downloads the complete JSON example', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:url-tracking-export')
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = vi.fn()
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-url-tracking.json')
    })
    try {
      render(<App />)
      await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'URL tracking cleaner')
      const link = screen.getByRole('link', { name: 'URL tracking cleaner' })
      expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
      await user.click(link)
      await screen.findByRole('heading', { name: 'URL tracking cleaner', level: 1 })
      expect(screen.getByText(/not complete tracker detection/).textContent).toContain('invalidate signed URLs')
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Clean URL' }))
      const output = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      expect(JSON.parse(output)).toMatchObject({
        cleanedUrl: 'https://example.com/tools?tag=tea+time&tag=local%20tools#details',
        removedParameters: [{ name: 'utm_source' }, { name: 'fbclid' }],
      })
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(output)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete JSON report')
      expect(blob.type).toBe('application/json;charset=utf-8')
      const exported = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(exported).toBe(output)
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it.each(['javascript:private-marker', 'https://example.com:99999/private-marker', 'https://example.com/?private-marker=%FF'])('focuses actionable errors without echoing private input: %s', async (input) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#url-tracking')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Clean URL' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toMatch(/absolute http:\/\/|Check the hostname|percent-encoded UTF-8/)
    expect(error.textContent).not.toContain('private-marker')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'https://example.com/?' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Clean URL' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(JSON.parse(output.value)).toEqual({ cleanedUrl: 'https://example.com/?', removedParameters: [] })
  })

  it('invalidates results/exports on edits and clear, and discards input when navigating away', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#url-tracking')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Clean URL' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'https://changed.example/' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Clean URL' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Clean URL' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'URL tracking cleaner' }))
    await screen.findByRole('heading', { name: 'URL tracking cleaner', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('keeps URLs, credentials, and removed markup inert and out of requests, routes, logs, and storage', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const open = vi.spyOn(window, 'open')
    const log = vi.spyOn(console, 'log')
    window.history.replaceState(null, '', '/#url-tracking')
    render(<App />)
    const raw = 'https://user:secret@example.test/private-marker?utm_content=%3Cimg%20src%3D%22https%3A%2F%2Fnever-fetch.example%2Fpixel%22%3E&q=%3Cscript%3Ealert(1)%3C%2Fscript%3E#fragment-marker'
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: raw } })
    await user.click(screen.getByRole('button', { name: 'Clean URL' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(output.tagName).toBe('TEXTAREA')
    expect(output.readOnly).toBe(true)
    expect(JSON.parse(output.value)).toMatchObject({
      cleanedUrl: 'https://user:secret@example.test/private-marker?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E#fragment-marker',
      removedParameters: [{ name: 'utm_content', value: '<img src="https://never-fetch.example/pixel">' }],
    })
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#url-tracking')
    expect(window.location.search).toBe('')
    expect(window.history.state).toBeNull()
    expect(window.localStorage.length).toBe(1)
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'url-tracking', lastUsed: expect.any(Number) }], explicitRunButton: true })
    expect(window.sessionStorage.length).toBe(0)
  })
})
