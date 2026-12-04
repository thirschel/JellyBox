// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import * as catalog from '../tools/catalog'

beforeEach(() => {
  window.history.replaceState(null, '', '/#random-string')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('random string workspace', () => {
  it('discovers a standalone generator with URL-safe, 21-symbol defaults and copies the full result', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'random string')
    const link = screen.getByRole('link', { name: 'Random string generator' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Length (symbols)' }).value).toBe('21')
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Quantity' }).value).toBe('1')
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Alphabet' }).value).toBe('url-safe')
    expect(screen.queryByRole('textbox', { name: 'Input' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Custom alphabet' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Generate strings' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(output.value).toMatch(/^[A-Za-z0-9_-]{21}$/)
    expect(output.readOnly).toBe(true)
    expect(screen.getByText(/Strings may repeat; no uniqueness guarantee/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(output.value)
  })

  it('supports supplementary Unicode alphabets and downloads all symbols and LF separators', async () => {
    const user = userEvent.setup()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:random-string-result')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-random-string.txt')
    })
    try {
      render(<App />)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Alphabet' }), 'custom')
      fireEvent.change(screen.getByRole('textbox', { name: 'Custom alphabet' }), { target: { value: '\u{1f34a}\u{1f600}' } })
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Length (symbols)' }), { target: { value: '3' } })
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity' }), { target: { value: '2' } })
      await user.click(screen.getByRole('button', { name: 'Generate strings' }))
      const text = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      expect(text).toHaveLength(13)
      expect(text.split('\n')).toHaveLength(2)
      text.split('\n').forEach((value) => expect(Array.from(value)).toHaveLength(3))
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected a complete random string download')
      expect(blob.type).toBe('text/plain;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(text)
      fireEvent.change(screen.getByRole('textbox', { name: 'Custom alphabet' }), { target: { value: 'ab' } })
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
      expect(revokeUrl).toHaveBeenCalledWith('blob:random-string-result')
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('focuses duplicate-alphabet and blank-number errors, recovers, and clears results on option edits', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Alphabet' }), 'custom')
    fireEvent.change(screen.getByRole('textbox', { name: 'Custom alphabet' }), { target: { value: 'aba' } })
    await user.click(screen.getByRole('button', { name: 'Generate strings' }))
    let error = await screen.findByRole('alert')
    expect(error.textContent).toContain('duplicate Unicode code points')
    expect(document.activeElement).toBe(error)
    fireEvent.change(screen.getByRole('textbox', { name: 'Custom alphabet' }), { target: { value: 'ab' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.clear(screen.getByRole('spinbutton', { name: 'Length (symbols)' }))
    await user.click(screen.getByRole('button', { name: 'Generate strings' }))
    error = await screen.findByRole('alert')
    expect(error.textContent).toContain('String length must be a whole number')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Length (symbols)' }), { target: { value: '3' } })
    await user.click(screen.getByRole('button', { name: 'Generate strings' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toMatch(/^[ab]{3}$/)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Alphabet' }), 'url-safe')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
  })

  it.each(['preset', 'alphabet', 'length', 'quantity', 'navigation'])('invalidates an in-flight result after %s changes', async (change) => {
    const user = userEvent.setup()
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Alphabet' }), 'custom')
    await user.click(screen.getByRole('button', { name: 'Generate strings' }))
    if (change === 'preset') await user.selectOptions(screen.getByRole('combobox', { name: 'Alphabet' }), 'url-safe')
    else if (change === 'alphabet') fireEvent.change(screen.getByRole('textbox', { name: 'Custom alphabet' }), { target: { value: 'ab' } })
    else if (change === 'length') fireEvent.change(screen.getByRole('spinbutton', { name: 'Length (symbols)' }), { target: { value: '12' } })
    else if (change === 'quantity') fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity' }), { target: { value: '2' } })
    else {
      await user.click(screen.getByRole('link', { name: 'JSON' }))
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
      await user.click(screen.getByRole('link', { name: 'Random string generator' }))
      await screen.findByRole('heading', { name: 'Random string generator', level: 1 })
    }
    await act(async () => { finish?.({ text: 'old random strings', message: 'Old result' }) })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
  })

  it('keeps alphabet/output outside requests, storage, and routes, and discards options on navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const alphabet = '<>Q7\u{1f34a}\u{1f600}'
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Alphabet' }), 'custom')
    fireEvent.change(screen.getByRole('textbox', { name: 'Custom alphabet' }), { target: { value: alphabet } })
    await user.click(screen.getByRole('button', { name: 'Generate strings' }))
    const result = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(result.readOnly).toBe(true)
    expect(Array.from(result.value)).toHaveLength(21)
    expect(document.querySelector('img, iframe, script')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add Random string generator to favorites' }))
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    expect(saved).not.toContain(alphabet)
    expect(saved).not.toContain(result.value)
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#random-string')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'Random string generator' }))
    await screen.findByRole('heading', { name: 'Random string generator', level: 1 })
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Alphabet' }).value).toBe('url-safe')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Alphabet' }), 'custom')
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Custom alphabet' }).value).toBe(catalog.DEFAULT_SETTINGS['random-string'].alphabet)
  })
})
