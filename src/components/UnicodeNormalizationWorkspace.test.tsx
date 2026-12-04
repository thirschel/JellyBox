// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'

beforeEach(() => {
  window.history.replaceState(null, '', '/#unicode-normalization')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => cleanup())

describe('Unicode normalization workspace', () => {
  it('shows before/after metrics, warns about compatibility forms, and copies/downloads only normalized text', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const createUrl = vi.fn((_blob: Blob) => 'blob:normalization-result')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = revokeUrl
    })
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-unicode-normalization.txt')
    })
    try {
      render(<App />)
      const link = screen.getByRole('link', { name: 'Unicode normalization' })
      expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Normalize Unicode' }))
      expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('Caf\u00e9 \ufb03 \uff21 \u{1f34a}')
      expect(screen.getByText('Input code points').nextElementSibling?.textContent).toBe('11')
      expect(screen.getByText('Output code points').nextElementSibling?.textContent).toBe('10')
      expect(screen.getByText(/Changed by NFC/)).toBeTruthy()
      await user.selectOptions(screen.getByRole('combobox', { name: 'Normalization form' }), 'NFKC')
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByText('Compatibility normalization can change meaning.')).toBeTruthy()
      await user.click(screen.getByRole('button', { name: 'Normalize Unicode' }))
      const text = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      expect(text).toBe('Caf\u00e9 ffi A \u{1f34a}')
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(text)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the normalized text download')
      expect(blob.type).toBe('text/plain;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(text)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: text } })
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(revokeUrl).toHaveBeenCalledWith('blob:normalization-result')
      await user.click(screen.getByRole('button', { name: 'Normalize Unicode' }))
      expect(await screen.findByText(/Unchanged by NFKC/)).toBeTruthy()
    } finally {
      cleanup()
      vi.unstubAllGlobals()
    }
  })

  it('focuses Unicode and expansion errors without stale exports and accepts empty input', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Normalization form' }), 'NFKD')
    for (const [input, message] of [
      ['\ud800', 'unpaired Unicode surrogate'],
      ['a'.repeat(100_001), '100,000 input'],
      ['\ufdfa'.repeat(22_223), '400,000'],
    ]) {
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'Normalize Unicode' }))
      const error = await screen.findByRole('alert')
      expect(error.textContent).toContain(message)
      expect(document.activeElement).toBe(error)
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    }
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    await user.click(screen.getByRole('button', { name: 'Normalize Unicode' }))
    expect(await screen.findByText('The result is empty.')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
  })

  it('keeps normalized markup inert and private and discards input when navigating away', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    const input = '<script src="https://example.test/normalize-private-4739">e\u0301</script>'
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Normalize Unicode' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(output.value).toBe('<script src="https://example.test/normalize-private-4739">\u00e9</script>')
    expect(output.readOnly).toBe(true)
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(parse).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#unicode-normalization')
    expect(window.history.state).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'unicode-normalization', lastUsed: expect.any(Number) }], explicitRunButton: true })
    expect(window.sessionStorage.length).toBe(0)
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'Unicode normalization' }))
    await screen.findByRole('heading', { name: 'Unicode normalization', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
  })
})
