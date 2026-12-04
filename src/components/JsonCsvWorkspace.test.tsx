// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import * as catalog from '../tools/catalog'

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
}

beforeEach(() => {
  window.history.replaceState(null, '', '/#json-csv')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
  vi.stubGlobal('Blob', class extends Blob {
    text() { return readBlob(this) }
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('JSON to CSV text workspace', () => {
  it('discovers the Data tool and runs its example with default-on protection and raw opt-out', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/')
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'JSON to CSV')
    const link = screen.getByRole('link', { name: 'JSON to CSV' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'JSON to CSV', level: 1 })
    const protection = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Prefix formula-like fields with an apostrophe' })
    expect(protection.checked).toBe(true)
    expect(screen.getByText(/Columns follow first-seen key order/).textContent).toContain('missing, null, and empty strings')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert to CSV' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toContain('"\'=1+1"')
    await user.click(protection)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Convert to CSV' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toContain('"=1+1"')
    expect(screen.getByText(/Formula prefixing is off/)).toBeTruthy()
  })

  it('copies/downloads complete CRLF CSV with inert private markup, without requests, storage or logs', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const open = vi.spyOn(window, 'open')
    const log = vi.spyOn(console, 'log')
    const createUrl = vi.fn((_blob: Blob) => 'blob:json-csv-export')
    const revokeUrl = vi.fn()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-json-csv.csv')
    })
    try {
      render(<App />)
      const value = '</textarea><img src="https://never-fetch.example/private-4739"><script>alert(1)</script>\u96ea \u{1f34a}'
      const input = JSON.stringify([{ text: value }, {}, { text: '' }, { text: null }])
      const expected = `"text"\r\n"${value.replaceAll('"', '""')}"\r\n""\r\n""\r\n""\r\n`
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'Convert to CSV' }))
      const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
      expect(output.readOnly).toBe(true)
      expect(output.value).toBe(expected.replaceAll('\r\n', '\n'))
      expect(document.querySelector('img, iframe, script')).toBeNull()
      expect(fetch).not.toHaveBeenCalled()
      expect(xhr).not.toHaveBeenCalled()
      expect(open).not.toHaveBeenCalled()
      expect(log).not.toHaveBeenCalled()
      expect(window.location.hash).toBe('#json-csv')
      expect(window.location.search).toBe('')
      expect(window.history.state).toBeNull()
      expect(window.localStorage.length).toBe(1)
      expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'json-csv', lastUsed: expect.any(Number) }], explicitRunButton: true })
      expect(window.sessionStorage.length).toBe(0)
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(expected)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete CSV download')
      expect(blob.type).toBe('text/csv;charset=utf-8')
      expect(await readBlob(blob)).toBe(expected)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '[{"text":"changed"}]' } })
      expect(revokeUrl).toHaveBeenCalledWith('blob:json-csv-export')
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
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
    ['[]', /no columns to export/],
    ['[{"private-marker":1,"private\\u002dmarker":2}]', /duplicate decoded key/],
    ['[{"x":1.0}]', /safe integer literals/],
    ['[{"x":9007199254740992}]', /safe integer literals/],
    ['[{"x":{"private-marker":true}}]', /scalar cells only/],
    ['[{"x":"\\ud800private-marker"}]', /unpaired Unicode surrogate/],
    [' '.repeat(100_001), /100,000 input/],
  ])('focuses admission errors and clears stale exports without echoing input', async (input, message) => {
    const user = userEvent.setup()
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Convert to CSV' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toMatch(message)
    expect(error.textContent).not.toContain('private-marker')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each(['input', 'option', 'navigation'])('discards a pending result after an %s change', async (change) => {
    const user = userEvent.setup()
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert to CSV' }))
    if (change === 'input') fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '[{"x":1}]' } })
    if (change === 'option') await user.click(screen.getByRole('checkbox', { name: 'Prefix formula-like fields with an apostrophe' }))
    if (change === 'navigation') {
      await user.click(screen.getByRole('link', { name: 'JSON' }))
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
    }
    await act(async () => finish?.({ text: 'stale-private-result', message: 'stale' }))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
  })

  it('clears completed results and resets input and protection after navigation', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('checkbox', { name: 'Prefix formula-like fields with an apostrophe' }))
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert to CSV' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'JSON to CSV' }))
    await screen.findByRole('heading', { name: 'JSON to CSV', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Prefix formula-like fields with an apostrophe' }).checked).toBe(true)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
