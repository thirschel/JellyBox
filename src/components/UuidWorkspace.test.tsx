// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import * as catalog from '../tools/catalog'

beforeEach(() => {
  window.history.replaceState(null, '', '/#uuid')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('UUID version selection', () => {
  it('keeps the existing Generators workspace, default v4, quantity, and copy contract', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    const link = screen.getByRole('link', { name: 'UUID generator' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Generators')
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Version' }).value).toBe('v4')
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Quantity' }).value).toBe('5')
    expect(screen.queryByText('UUIDv7 embeds creation time.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Generate UUIDs' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(output.value.split('\n')).toHaveLength(5)
    output.value.split('\n').forEach((value) => expect(value).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/))
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(output.value)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Version' }), 'v7')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Quantity' }).value).toBe('5')
    expect(screen.getByText('UUIDv7 embeds creation time.')).toBeTruthy()
    expect(screen.getByText(/UUIDs are not authentication tokens/)).toBeTruthy()
  })

  it('retains the selected v7 when quantity changes and downloads the complete timestamped batch', async () => {
    const user = userEvent.setup()
    vi.spyOn(Date, 'now').mockReturnValue(0x017f_22e2_79b0)
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:uuid-result')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-uuid.txt')
    })
    try {
      render(<App />)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Version' }), 'v7')
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity' }), { target: { value: '2' } })
      expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Version' }).value).toBe('v7')
      await user.click(screen.getByRole('button', { name: 'Generate UUIDs' }))
      const text = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      expect(text.split('\n')).toHaveLength(2)
      text.split('\n').forEach((value) => expect(value).toMatch(/^017f22e2-79b0-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/))
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected a complete UUID batch download')
      expect(blob.type).toBe('text/plain;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(text)
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity' }), { target: { value: '3' } })
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(revokeUrl).toHaveBeenCalledWith('blob:uuid-result')
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('focuses v7 clock errors, then recovers after editing an option', async () => {
    const user = userEvent.setup()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(-1)
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Version' }), 'v7')
    await user.click(screen.getByRole('button', { name: 'Generate UUIDs' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('Check the system clock')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    clock.mockReturnValue(0)
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity' }), { target: { value: '1' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Generate UUIDs' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toMatch(/^00000000-0000-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it.each(['version', 'quantity', 'navigation'])('discards an in-flight batch after %s changes', async (change) => {
    const user = userEvent.setup()
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Generate UUIDs' }))
    if (change === 'version') await user.selectOptions(screen.getByRole('combobox', { name: 'Version' }), 'v7')
    else if (change === 'quantity') fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity' }), { target: { value: '2' } })
    else {
      await user.click(screen.getByRole('button', { name: 'Data & formats' }))
      await user.click(screen.getByRole('link', { name: 'JSON' }))
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
      await user.click(screen.getByRole('button', { name: 'Generators' }))
      await user.click(screen.getByRole('link', { name: 'UUID generator' }))
      await screen.findByRole('heading', { name: 'UUID generator', level: 1 })
    }
    await act(async () => { finish?.({ text: 'old UUID batch', message: 'Old result' }) })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
  })

  it('keeps UUIDs outside requests, storage, and routes, and restores v4 after navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Version' }), 'v7')
    await user.click(screen.getByRole('button', { name: 'Generate UUIDs' }))
    const text = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
    await user.click(screen.getByRole('button', { name: 'Add UUID generator to favorites' }))
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    text.split('\n').forEach((value) => expect(saved).not.toContain(value))
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#uuid')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Data & formats' }))
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Generators' }))
    await user.click(screen.getByRole('link', { name: 'UUID generator' }))
    await screen.findByRole('heading', { name: 'UUID generator', level: 1 })
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Version' }).value).toBe('v4')
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Quantity' }).value).toBe('5')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
