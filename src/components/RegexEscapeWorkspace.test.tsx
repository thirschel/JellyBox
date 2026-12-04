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

describe('Regex literal escape workspace', () => {
  it('discovers the Data tool and copies/downloads a complete literal pattern without native RegExp.escape', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const nativeDescriptor = Object.getOwnPropertyDescriptor(RegExp, 'escape')
    Object.defineProperty(RegExp, 'escape', { configurable: true, value: undefined })
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:regex-escape-result')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-regex-escape.txt')
    })
    try {
      render(<App />)
      await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'regex literal')
      const link = screen.getByRole('link', { name: 'Regex literal escape' })
      expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
      await user.click(link)
      await screen.findByRole('heading', { name: 'Regex literal escape', level: 1 })
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Escape regex literal' }))
      const expected = '\\x31\\x20\\+\\x20\\(caf\u00e9\\)\\x20\\/\\x20\\[a\\x2dz\\]\\n\u{1f34a}'
      expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe(expected)
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(expected)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete escaped pattern download')
      expect(blob.type).toBe('text/plain;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(expected)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'changed' } })
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
      expect(revokeUrl).toHaveBeenCalledWith('blob:regex-escape-result')
      expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
      expect(screen.queryByText('Download requested. Check your browser downloads.')).toBeNull()
    } finally {
      cleanup()
      if (nativeDescriptor) Object.defineProperty(RegExp, 'escape', nativeDescriptor)
      else Reflect.deleteProperty(RegExp, 'escape')
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('focuses size errors, preserves lone units through ASCII escapes, and keeps shared empty-output behavior', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#regex-escape')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Escape regex literal' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    for (const [input, message] of [
      ['a'.repeat(100_001), '100,000'],
      ['\u2028'.repeat(83_334), '500,000'],
    ]) {
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'Escape regex literal' }))
      const error = await screen.findByRole('alert')
      expect(error.textContent).toContain(message)
      expect(document.activeElement).toBe(error)
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    }
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '\ud800' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Escape regex literal' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('\\ud800')
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    await user.click(screen.getByRole('button', { name: 'Escape regex literal' }))
    expect(await screen.findByText('The result is empty.')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
  })

  it('keeps regex syntax and markup as private text without workers, fetching, or evaluation', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    const worker = vi.fn()
    vi.stubGlobal('Worker', worker)
    const input = '^(a+)+$ <img src="https://example.test/regex-private-4739" onerror="alert(1)">\u{1f34a}\n'
    window.history.replaceState(null, '', '/#regex-escape')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Escape regex literal' }))
    const result = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(result.readOnly).toBe(true)
    expect(result.value.startsWith('\\^\\(a\\+\\)\\+\\$')).toBe(true)
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(worker).not.toHaveBeenCalled()
    expect(parse).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#regex-escape')
    expect(window.history.state).toBeNull()
    expect(window.localStorage.length).toBe(1)
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'regex-escape', lastUsed: expect.any(Number) }], explicitRunButton: true })
    expect(window.sessionStorage.length).toBe(0)
  })
})
