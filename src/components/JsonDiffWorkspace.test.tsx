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

describe('JSON semantic diff workspace', () => {
  it('discovers the Data tool and copies/downloads the complete report with exact numeric tokens', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:json-diff-result')
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = vi.fn()
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-json-diff.json')
    })
    try {
      render(<App />)
      await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'JSON semantic diff')
      const link = screen.getByRole('link', { name: 'JSON semantic diff' })
      expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
      await user.click(link)
      await screen.findByRole('heading', { name: 'JSON semantic diff', level: 1 })
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Compare JSON' }))
      const result = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      expect(JSON.parse(result).changes).toHaveLength(4)
      expect(result).toContain('"beforeJson": "9007199254740993"')
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(result)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected semantic diff download')
      expect(blob.type).toBe('application/json;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(result)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '{"left":-0,"right":0}' } })
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
      await user.click(screen.getByRole('button', { name: 'Compare JSON' }))
      expect(JSON.parse((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value)).toEqual({ equal: true, changes: [] })
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it.each([
    ['{"left":0}', 'exactly left and right'],
    ['{"left":{"a":1,"\\u0061":2},"right":{}}', 'duplicate decoded'],
    ['{"left":[' + '0,'.repeat(1_000) + '0],"right":[' + '1,'.repeat(1_000) + '1]}', '1,000 changes'],
  ])('focuses errors without partial output and recovers after editing', async (input, message) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json-diff')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Compare JSON' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain(message)
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Compare JSON' }))
    await screen.findByRole('textbox', { name: 'Result text' })
  })

  it('keeps snapshots as private inert text and discards results on navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    window.history.replaceState(null, '', '/#json-diff')
    render(<App />)
    const input = '{"left":{"__proto__":{"polluted":true}},"right":"<img src=https://example.test/json-diff-private-4739>"}'
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Compare JSON' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(output.value).toContain('json-diff-private-4739')
    expect(output.readOnly).toBe(true)
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#json-diff')
    expect(window.history.state).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'json-diff', lastUsed: expect.any(Number) }], explicitRunButton: true })
    expect(window.sessionStorage.length).toBe(0)
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'JSON semantic diff' }))
    await screen.findByRole('heading', { name: 'JSON semantic diff', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
