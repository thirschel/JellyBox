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
afterEach(cleanup)

describe('JSON key sorter workspace', () => {
  it('discovers the Data tool and copies/downloads complete token-preserving JSON, clearing stale exports on edits', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:json-sort-result')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-json-sort.json')
    })
    try {
      render(<App />)
      await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'JSON key sorter')
      const link = screen.getByRole('link', { name: 'JSON key sorter' })
      expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
      await user.click(link)
      await screen.findByRole('heading', { name: 'JSON key sorter', level: 1 })
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Sort JSON keys' }))
      const expected = '{\n  "a": [\n    3,\n    2,\n    1\n  ],\n  "nested": {\n    "a": "\\u0061",\n    "b": 9007199254740993\n  },\n  "z": 1e400\n}'
      expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe(expected)
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(expected)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected JSON download')
      expect(blob.type).toBe('application/json;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(expected)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '{}' } })
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
      expect(revokeUrl).toHaveBeenCalledWith('blob:json-sort-result')
      expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it.each([
    ['{"a":1,"\\u0061":2}', 'duplicate decoded'],
    ['[1,]', 'Invalid JSON'],
    [' '.repeat(100_001), '100,000'],
    ['['.repeat(41) + ']'.repeat(41), '40 nested containers'],
  ])('focuses errors without result output and recovers after editing', async (input, message) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json-sort')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Sort JSON keys' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain(message)
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'null' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Sort JSON keys' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('null')
  })

  it('keeps markup inert and private, and discards input when navigating away', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const input = '{"__proto__":{"polluted":true},"a":"<img src=https://example.test/json-sort-private-4739>"}'
    window.history.replaceState(null, '', '/#json-sort')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Sort JSON keys' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toContain('json-sort-private-4739')
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#json-sort')
    expect(window.history.state).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'json-sort', lastUsed: expect.any(Number) }], explicitRunButton: true })
    expect(window.sessionStorage.length).toBe(0)
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'JSON key sorter' }))
    await screen.findByRole('heading', { name: 'JSON key sorter', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
