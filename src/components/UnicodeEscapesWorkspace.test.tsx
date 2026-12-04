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
afterEach(() => cleanup())

describe('Unicode escape converter workspace', () => {
  it('discovers the Data tool, runs both examples, and invalidates copy/download on option and input changes', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'Unicode escape')
    const link = screen.getByRole('link', { name: 'Unicode escape converter' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'Unicode escape converter', level: 1 })
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Operation' }).value).toBe('encode')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert Unicode escapes' }))
    const encoded = '\\u0063\\u0061\\u0066\\u00e9\\u0020\\ud83c\\udf4a'
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe(encoded)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(encoded)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert Unicode escapes' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('caf\u00e9 \u{1f34a}')
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '\\u0041' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
  })

  it('focuses strict decode errors, recovers on changes, and preserves shared empty-result behavior', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#unicode-escapes')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    for (const [input, message] of [
      ['"\\u0041"', 'only consecutive \\uXXXX'],
      ['\\ud800', 'unpaired Unicode surrogate'],
    ]) {
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      expect(screen.queryByRole('alert')).toBeNull()
      await user.click(screen.getByRole('button', { name: 'Convert Unicode escapes' }))
      const error = await screen.findByRole('alert')
      expect(error.textContent).toContain(message)
      expect(document.activeElement).toBe(error)
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    }
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'encode')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    for (const direction of ['encode', 'decode']) {
      await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), direction)
      await user.click(screen.getByRole('button', { name: 'Convert Unicode escapes' }))
      expect(await screen.findByText('The result is empty.')).toBeTruthy()
      expect(screen.queryByRole('alert')).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    }
  })

  it('keeps decoded markup inert and private and downloads the complete result as UTF-8 text', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:unicode-escapes-result')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-unicode-escapes.txt')
    })
    try {
      window.history.replaceState(null, '', '/#unicode-escapes')
      render(<App />)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
      const text = '<img src="https://example.test/unicode-private-4739" onerror="alert(1)">\u{1f34a}\uFEFF'
      const input = text.replace(/[\s\S]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'Convert Unicode escapes' }))
      const result = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
      expect(result.readOnly).toBe(true)
      expect(result.value).toBe(text)
      expect(document.querySelector('img, iframe, script')).toBeNull()
      expect(parse).not.toHaveBeenCalled()
      expect(fetch).not.toHaveBeenCalled()
      expect(request).not.toHaveBeenCalled()
      expect(window.location.hash).toBe('#unicode-escapes')
      expect(window.history.state).toBeNull()
      expect(window.localStorage.length).toBe(1)
      expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('unicode-private-4739')
      expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain(input)
      expect(window.sessionStorage.length).toBe(0)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete Unicode text download')
      expect(blob.type).toBe('text/plain;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(text)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'encode')
      expect(revokeUrl).toHaveBeenCalledWith('blob:unicode-escapes-result')
      expect(screen.queryByText('Download requested. Check your browser downloads.')).toBeNull()
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })
})
