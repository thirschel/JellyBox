// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'

beforeEach(() => {
  window.history.replaceState(null, '', '/#idn')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => cleanup())

describe('Punycode / IDN inspector workspace', () => {
  it('discovers the hostname tool and copies/downloads complete verified JSON', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const createUrl = vi.fn((_blob: Blob) => 'blob:idn-result')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = revokeUrl
    })
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-idn.json')
    })
    try {
      render(<App />)
      expect(screen.getByRole('link', { name: 'Punycode / IDN inspector' }).closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
      expect(screen.getByText('Unicode display is not a safety verdict:')).toBeTruthy()
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Inspect hostname' }))
      const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
      expect(JSON.parse(output.value)).toMatchObject({
        asciiHostname: 'xn--bcher-kva.example.', unicodeHostname: 'b\u00fccher.example.', trailingDot: true,
      })
      expect(output.readOnly).toBe(true)
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(output.value)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the IDN JSON download')
      expect(blob.type).toBe('application/json;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(output.value)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'example.com' } })
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(revokeUrl).toHaveBeenCalledWith('blob:idn-result')
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    } finally {
      cleanup()
      vi.unstubAllGlobals()
    }
  })

  it('focuses invalid hostnames/A-labels/limits without partial results or stale exports', async () => {
    const user = userEvent.setup()
    render(<App />)
    for (const [input, message] of [
      ['', 'Enter a hostname'],
      ['https://example.com/path', 'only a hostname'],
      ['xn--abc-.example', 'Punycode'],
      ['127.1', 'IP addresses are unsupported'],
      ['a'.repeat(64) + '.example', '1-63'],
      ['a'.repeat(1_025), '1,024 input'],
    ]) {
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'Inspect hostname' }))
      const error = await screen.findByRole('alert')
      expect(error.textContent).toContain(message)
      expect(document.activeElement).toBe(error)
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    }
  })

  it('keeps normalized hostnames outside network, markup, storage, and routes, and discards input on navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'private-idn-4739.\u4f8b\u3048' } })
    await user.click(screen.getByRole('button', { name: 'Inspect hostname' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(parse).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#idn')
    expect(window.history.state).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'idn', lastUsed: expect.any(Number) }], explicitRunButton: true })
    expect(window.sessionStorage.length).toBe(0)
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'Punycode / IDN inspector' }))
    await screen.findByRole('heading', { name: 'Punycode / IDN inspector', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
  })
})
