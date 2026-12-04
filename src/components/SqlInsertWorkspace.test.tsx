// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import * as catalog from '../tools/catalog'

beforeEach(() => {
  window.history.replaceState(null, '', '/#sql-insert')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('SQLite INSERT text workspace', () => {
  it('discovers the Data tool and runs explicit CSV/TSV/JSON examples with distinct scalar typing', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/')
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'SQL INSERT')
    const link = screen.getByRole('link', { name: 'SQL INSERT generator' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'SQL INSERT generator', level: 1 })
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Input format' }).value).toBe('csv')
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Table name' }).value).toBe('data')
    expect(screen.getByText(/SQLite only/).textContent).toContain('use database parameters')
    for (const format of ['csv', 'tsv', 'json']) {
      await user.selectOptions(screen.getByRole('combobox', { name: 'Input format' }), format)
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Generate INSERT' }))
      const result = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
      expect(result.value.startsWith('INSERT INTO "data"')).toBe(true)
      expect(result.value.endsWith(';\n')).toBe(true)
      expect(result.value).toContain(format === 'json' ? "1, NULL, NULL" : "'true', '=1+1'")
    }
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('copies/downloads complete inert SQL with identifiers, quotes and Unicode without requests or persistence', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const open = vi.spyOn(window, 'open')
    const log = vi.spyOn(console, 'log')
    const database = vi.fn()
    vi.stubGlobal('openDatabase', database)
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:sql-insert-export')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-sql-insert.sql')
    })
    try {
      render(<App />)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Input format' }), 'json')
      fireEvent.change(screen.getByRole('textbox', { name: 'Table name' }), { target: { value: 'order"details' } })
      const value = '</textarea><img src="https://never-fetch.example/private-4739"><script>alert(1)</script>\u96ea \u{1f34a}\r\nO\'Reilly'
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: JSON.stringify([{ text: value, formula: '=1+1' }, {}]) } })
      const expected = `INSERT INTO "order""details" ("text", "formula")\nVALUES\n  ('${value.replaceAll("'", "''")}', '=1+1'),\n  (NULL, NULL);\n`
      await user.click(screen.getByRole('button', { name: 'Generate INSERT' }))
      const result = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
      expect(result.readOnly).toBe(true)
      expect(result.value).toBe(expected.replaceAll('\r\n', '\n'))
      expect(document.querySelector('img, iframe, script')).toBeNull()
      expect(fetch).not.toHaveBeenCalled()
      expect(xhr).not.toHaveBeenCalled()
      expect(open).not.toHaveBeenCalled()
      expect(log).not.toHaveBeenCalled()
      expect(database).not.toHaveBeenCalled()
      expect(window.location.hash).toBe('#sql-insert')
      expect(window.location.search).toBe('')
      expect(window.history.state).toBeNull()
      expect(window.localStorage.length).toBe(1)
      expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'sql-insert', lastUsed: expect.any(Number) }], explicitRunButton: true })
      expect(window.sessionStorage.length).toBe(0)
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(expected)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete SQLite INSERT download')
      expect(blob.type).toBe('application/sql;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(expected)
      fireEvent.change(screen.getByRole('textbox', { name: 'Table name' }), { target: { value: 'changed' } })
      expect(revokeUrl).toHaveBeenCalledWith('blob:sql-insert-export')
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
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

  it.each([
    ['csv', '', 'x\n1', /Table name.*empty/],
    ['csv', 'data', 'a,b\nprivate-marker', /found 1 fields/],
    ['csv', 'data', 'A,a\nx,y', /duplicate SQLite identifiers/],
    ['csv', 'data', 'x\nprivate-marker\0', /cannot contain NUL/],
    ['csv', 'data', 'x', /at least one data row/],
    ['json', 'data', '[{"x":9007199254740992}]', /safe integer literals/],
    ['json', 'data', '[{"private-marker":1,"private\\u002dmarker":2}]', /duplicate decoded key/],
    ['json', 'data', '[{"x":"private-marker\\ud800"}]', /unpaired Unicode surrogate/],
  ])('focuses actionable %s errors without stale SQL or echoing private input', async (format, tableName, input, message) => {
    const user = userEvent.setup()
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Input format' }), format)
    fireEvent.change(screen.getByRole('textbox', { name: 'Table name' }), { target: { value: tableName } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Generate INSERT' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toMatch(message)
    expect(error.textContent).not.toContain('private-marker')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: 'Table name' }), { target: { value: 'data' } })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Generate INSERT' }))
    expect(await screen.findByRole('textbox', { name: 'Result text' })).toBeTruthy()
  })

  it.each(['input', 'format', 'table', 'navigation'])('discards pending SQL after a %s change', async (change) => {
    const user = userEvent.setup()
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Generate INSERT' }))
    if (change === 'input') fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'x\nchanged' } })
    if (change === 'format') await user.selectOptions(screen.getByRole('combobox', { name: 'Input format' }), 'json')
    if (change === 'table') fireEvent.change(screen.getByRole('textbox', { name: 'Table name' }), { target: { value: 'changed' } })
    if (change === 'navigation') {
      await user.click(screen.getByRole('link', { name: 'JSON' }))
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
    }
    await act(async () => finish?.({ text: 'stale SQL', message: 'stale' }))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
  })

  it('clears completed results and restores default format/table after navigation', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Input format' }), 'json')
    fireEvent.change(screen.getByRole('textbox', { name: 'Table name' }), { target: { value: 'private table' } })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Generate INSERT' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'SQL INSERT generator' }))
    await screen.findByRole('heading', { name: 'SQL INSERT generator', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Input format' }).value).toBe('csv')
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Table name' }).value).toBe('data')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
