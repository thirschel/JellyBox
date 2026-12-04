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

describe('URL parser workspace', () => {
  it('discovers the parser under Data and copies/downloads the complete example as JSON', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn<(blob: Blob) => string>(() => 'blob:url-parser-export')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-url-parser.json')
      expect(this.getAttribute('href')).toBe('blob:url-parser-export')
    })
    try {
      render(<App />)
      await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'URL parser')
      const link = screen.getByRole('link', { name: 'URL parser' })
      expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
      await user.click(link)
      await screen.findByRole('heading', { name: 'URL parser', level: 1 })
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Parse URL' }))
      const output = (await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value
      expect(JSON.parse(output)).toMatchObject({ host: 'example.com', port: '', pathname: '/tools' })
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(output)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('URL parser did not create an export Blob')
      expect(blob.type).toBe('application/json;charset=utf-8')
      const exported = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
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

  it.each(['/private-marker', 'javascript:alert(1)', 'https://example.com:99999/private-marker'])('shows an actionable error and no export for invalid input: %s', async (input) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#url-parser')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Parse URL' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toMatch(/absolute http:\/\/|Check the hostname/)
    expect(error.textContent).not.toContain('private-marker')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'https://example.com/' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Parse URL' }))
    expect(await screen.findByRole('textbox', { name: 'Result text' })).toBeTruthy()
  })

  it('invalidates results and exports on edits/clear and discards input when navigating away', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#url-parser')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Parse URL' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'https://changed.example/' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Parse URL' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Parse URL' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'URL parser' }))
    await screen.findByRole('heading', { name: 'URL parser', level: 1 })
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('keeps credentials and decoded markup inert and out of requests, routes, logs, and storage', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const open = vi.spyOn(window, 'open')
    const log = vi.spyOn(console, 'log')
    const input = 'https://parser-user:parser-secret@example.test/private-marker?markup=%3Cimg%20src%3D%22https%3A%2F%2Fnever-fetch.example%2Fpixel%22%3E&markup=%3Cscript%3Ealert(1)%3C%2Fscript%3E#fragment-marker'
    window.history.replaceState(null, '', '/#url-parser')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Parse URL' }))
    const result = JSON.parse((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value)
    expect(result).toMatchObject({
      username: 'parser-user',
      password: 'parser-secret',
      queryEntries: [
        { name: 'markup', value: '<img src="https://never-fetch.example/pixel">' },
        { name: 'markup', value: '<script>alert(1)</script>' },
      ],
    })
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#url-parser')
    expect(window.location.search).toBe('')
    expect(window.history.state).toBeNull()
    expect(window.localStorage.length).toBe(1)
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'url-parser', lastUsed: expect.any(Number) }], explicitRunButton: true })
    expect(window.sessionStorage.length).toBe(0)
  })
})
