// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'

beforeEach(() => {
  window.history.replaceState(null, '', '/#morse')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => cleanup())

describe('Morse code workspace', () => {
  it('encodes the discoverable example, exports complete Morse text, and clears output on direction changes', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const createUrl = vi.fn((_blob: Blob) => 'blob:morse-result')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = revokeUrl
    })
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-morse.txt')
    })
    try {
      render(<App />)
      expect(screen.getByRole('link', { name: 'Morse code' }).closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
      expect(screen.getByText('Case and spacing are lossy:')).toBeTruthy()
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Convert Morse' }))
      const encoded = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      expect(encoded).toBe('.... . .-.. .-.. --- --..-- / .--- . .-.. .-.. -.-- -... --- -..- .-.-.-')
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(encoded)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the Morse text download')
      expect(blob.type).toBe('text/plain;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(encoded)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(revokeUrl).toHaveBeenCalledWith('blob:morse-result')
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Convert Morse' }))
      expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('HELLO, JELLYBOX.')
    } finally {
      cleanup()
      vi.unstubAllGlobals()
    }
  })

  it('focuses unsupported text/boundary/size errors without stale exports and handles empty text', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert Morse' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    for (const [direction, input, message] of [
      ['encode', 'caf\u00e9', 'Unsupported Morse character'],
      ['encode', 'a'.repeat(100_001), '100,000 text'],
      ['decode', '. / / .', 'between letter codes'],
      ['decode', '.\u00a0.', 'ASCII dots and dashes'],
    ] as const) {
      await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), direction)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'Convert Morse' }))
      const error = await screen.findByRole('alert')
      expect(error.textContent).toContain(message)
      expect(document.activeElement).toBe(error)
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    }
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    await user.click(screen.getByRole('button', { name: 'Convert Morse' }))
    expect(await screen.findByText('The result is empty.')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
  })

  it('keeps content outside network/storage/routes and clears it on navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'private morse 4739' } })
    await user.click(screen.getByRole('button', { name: 'Convert Morse' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(output.readOnly).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(parse).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#morse')
    expect(window.history.state).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'morse', lastUsed: expect.any(Number) }], explicitRunButton: true })
    expect(window.sessionStorage.length).toBe(0)
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'Morse code' }))
    await screen.findByRole('heading', { name: 'Morse code', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
  })
})
