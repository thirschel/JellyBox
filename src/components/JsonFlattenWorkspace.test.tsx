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

describe('JSON flatten / unflatten workspace', () => {
  it('discovers the Data tool, copies typed records, and rebuilds its example after an option change', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'JSON flatten')
    const link = screen.getByRole('link', { name: 'JSON flatten / unflatten' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'JSON flatten / unflatten', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert JSON records' }))
    const records = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
    expect(JSON.parse(records)).toHaveLength(5)
    expect(records).toContain('"json": "9007199254740993"')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(records)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'unflatten')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert JSON records' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('{\n  "a/b": [\n    9007199254740993,\n    {}\n  ],\n  "empty": {}\n}')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), ' ')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('focuses malformed record errors and recovers after editing', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json-flatten')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'unflatten')
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), {
      target: { value: '[{"path":"","kind":"array"},{"path":"/1","kind":"primitive","json":"0"}]' },
    })
    await user.click(screen.getByRole('button', { name: 'Convert JSON records' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('canonical, contiguous')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Convert JSON records' }))
    await screen.findByRole('textbox', { name: 'Result text' })
  })

  it('downloads complete JSON records and keeps markup/prototype-like names inert and private', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:json-flatten-result')
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = vi.fn()
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-json-flatten.json')
    })
    try {
      window.history.replaceState(null, '', '/#json-flatten')
      render(<App />)
      const input = '{"__proto__":{"polluted":true},"a":"<img src=https://example.test/json-flatten-private-4739>"}'
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'Convert JSON records' }))
      const result = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected node-record JSON download')
      expect(blob.type).toBe('application/json;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(result)
      expect(document.querySelector('img, iframe, script')).toBeNull()
      expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
      expect(fetch).not.toHaveBeenCalled()
      expect(request).not.toHaveBeenCalled()
      expect(window.location.hash).toBe('#json-flatten')
      expect(window.history.state).toBeNull()
      expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'json-flatten', lastUsed: expect.any(Number) }], explicitRunButton: true })
      expect(window.sessionStorage.length).toBe(0)
      await user.click(screen.getByRole('link', { name: 'JSON' }))
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
      await user.click(screen.getByRole('link', { name: 'JSON flatten / unflatten' }))
      await screen.findByRole('heading', { name: 'JSON flatten / unflatten', level: 1 })
      expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })
})
