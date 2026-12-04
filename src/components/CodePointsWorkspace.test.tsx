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

describe('Unicode code-point inspector workspace', () => {
  it('discovers the Data tool and copies/downloads complete JSON with explicit counts and indices', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:code-points-result')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-code-points.json')
    })
    try {
      render(<App />)
      await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'code point')
      const link = screen.getByRole('link', { name: 'Unicode code-point inspector' })
      expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
      await user.click(link)
      await screen.findByRole('heading', { name: 'Unicode code-point inspector', level: 1 })
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Inspect code points' }))
      const text = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      const entries = JSON.parse(text)
      expect(entries).toHaveLength(6)
      expect(entries[1]).toMatchObject({ codePointIndex: 1, utf16CodeUnitIndex: 1, character: '\u{1f34a}', utf8Hex: 'f0 9f 8d 8a', utf16CodeUnitsHex: ['d83c', 'df4a'] })
      expect(entries[2]).toMatchObject({ codePointIndex: 2, utf16CodeUnitIndex: 3, character: 'e' })
      expect(screen.getByText('Code points').nextElementSibling?.textContent).toBe('6')
      expect(screen.getByText('UTF-16 code units').nextElementSibling?.textContent).toBe('7')
      expect(screen.getByText('UTF-8 bytes').nextElementSibling?.textContent).toBe('14')
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(text)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete inspector JSON download')
      expect(blob.type).toBe('application/json;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(text)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'changed' } })
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
      expect(revokeUrl).toHaveBeenCalledWith('blob:code-points-result')
      expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
      expect(screen.queryByText('Download requested. Check your browser downloads.')).toBeNull()
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('focuses invalid Unicode and size errors without partial/stale results, then exports an empty array', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#code-points')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Inspect code points' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    for (const [input, message] of [
      ['\ud800', 'unpaired Unicode surrogate'],
      ['a'.repeat(2_049), '2,048 code points'],
      ['\u{1f34a}'.repeat(2_048), '500,000'],
    ]) {
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      expect(screen.queryByRole('alert')).toBeNull()
      await user.click(screen.getByRole('button', { name: 'Inspect code points' }))
      const error = await screen.findByRole('alert')
      expect(error.textContent).toContain(message)
      expect(document.activeElement).toBe(error)
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    }
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Inspect code points' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('[]')
    expect(screen.getByText('Code points').nextElementSibling?.textContent).toBe('0')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(false)
  })

  it('keeps markup-shaped Unicode input and JSON outside network, storage, and routes', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    const input = '<script src="https://example.test/points-private-4739"></script>\u{1f34a}\u0301'
    window.history.replaceState(null, '', '/#code-points')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Inspect code points' }))
    const result = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(result.readOnly).toBe(true)
    expect(JSON.parse(result.value).map((entry: { character: string }) => entry.character).join('')).toBe(input)
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(parse).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#code-points')
    expect(window.history.state).toBeNull()
    expect(window.localStorage.length).toBe(1)
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'code-points', lastUsed: expect.any(Number) }], explicitRunButton: true })
    expect(window.sessionStorage.length).toBe(0)
  })
})
