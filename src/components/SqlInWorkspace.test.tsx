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
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('SQL IN-clause generator workspace', () => {
  it('discovers the Data tool, runs text/numeric examples and invalidates results on mode changes', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'SQL IN')
    const link = screen.getByRole('link', { name: 'SQL IN-clause generator' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'SQL IN-clause generator', level: 1 })
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Value mode' }).value).toBe('text')
    expect(screen.getByText(/Not parameterized SQL/).textContent).toContain('not safe for column or table identifiers')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Generate IN fragment' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe(
      "IN ('O''Reilly', ' tea & coffee ', '', '9007199254740993')",
    )
    await user.selectOptions(screen.getByRole('combobox', { name: 'Value mode' }), 'numeric')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Generate IN fragment' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe(
      'IN (9007199254740993, -42, +.50, 0.125)',
    )
  })

  it('copies/downloads complete UTF-8 text with quotes, empty rows and inert markup without requests or persistence', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const open = vi.spyOn(window, 'open')
    const log = vi.spyOn(console, 'log')
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:sql-in-export')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-sql-in.txt')
    })
    try {
      window.history.replaceState(null, '', '/#sql-in')
      render(<App />)
      const input = '\ufeff O\'Reilly \n\nx\'); DROP TABLE accounts;--\n</textarea><img src="https://never-fetch.example/private-4739"><script>alert(1)</script>\n\u96ea \u{1f34a}\n'
      const expected = 'IN (\'\ufeff O\'\'Reilly \', \'\', \'x\'\'); DROP TABLE accounts;--\', \'</textarea><img src="https://never-fetch.example/private-4739"><script>alert(1)</script>\', \'\u96ea \u{1f34a}\')'
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'Generate IN fragment' }))
      const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
      expect(output.tagName).toBe('TEXTAREA')
      expect(output.readOnly).toBe(true)
      expect(output.value).toBe(expected)
      expect(document.querySelector('img, iframe, script')).toBeNull()
      expect(fetch).not.toHaveBeenCalled()
      expect(xhr).not.toHaveBeenCalled()
      expect(open).not.toHaveBeenCalled()
      expect(log).not.toHaveBeenCalled()
      expect(window.location.hash).toBe('#sql-in')
      expect(window.location.search).toBe('')
      expect(window.history.state).toBeNull()
      expect(window.localStorage.length).toBe(1)
      expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'sql-in', lastUsed: expect.any(Number) }], explicitRunButton: true })
      expect(window.sessionStorage.length).toBe(0)
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(expected)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete SQLite fragment')
      expect(blob.type).toBe('text/plain;charset=utf-8')
      const exported = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(exported).toBe(expected)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Value mode' }), 'numeric')
      expect(revokeUrl).toHaveBeenCalledWith('blob:sql-in-export')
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
    { mode: 'text', input: 'private-marker\u0000', error: /cannot contain NUL/ },
    { mode: 'text', input: 'private-marker\ud800', error: /unpaired Unicode surrogate/ },
    { mode: 'numeric', input: '1\n\nprivate-marker', error: /Row 2 must be a plain decimal/ },
    { mode: 'numeric', input: '1e9999999999-private-marker', error: /Row 1 must be a plain decimal/ },
  ])('focuses actionable $mode errors without stale exports or echoing private input', async ({ mode, input, error: message }) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#sql-in')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Value mode' }), mode)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Generate IN fragment' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toMatch(message)
    expect(error.textContent).not.toContain('private-marker')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Generate IN fragment' }))
    expect(await screen.findByRole('textbox', { name: 'Result text' })).toBeTruthy()
  })

  it('invalidates results on input edits and clear, and resets input and mode on navigation', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#sql-in')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Generate IN fragment' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'changed' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Generate IN fragment' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    await user.click(screen.getByRole('button', { name: 'Generate IN fragment' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Enter at least one value')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Value mode' }), 'numeric')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Generate IN fragment' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'SQL IN-clause generator' }))
    await screen.findByRole('heading', { name: 'SQL IN-clause generator', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Value mode' }).value).toBe('text')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
