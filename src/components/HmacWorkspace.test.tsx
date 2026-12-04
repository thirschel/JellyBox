// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import * as catalog from '../tools/catalog'

const publicMac = '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'

beforeEach(() => {
  window.history.replaceState(null, '', '/#hmac')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
  vi.stubGlobal('crypto', webcrypto)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('HMAC workspace', () => {
  it('discovers the generator with a blank masked key and runs an explicitly public example', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'HMAC')
    const link = screen.getByRole('link', { name: 'HMAC generator' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    const key = screen.getByLabelText<HTMLInputElement>('Secret key')
    expect(key.value).toBe('')
    expect(key.type).toBe('password')
    expect(key.autocomplete).toBe('off')
    expect(key.getAttribute('spellcheck')).toBe('false')
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Algorithm' }).value).toBe('SHA-256')
    expect(screen.getByText(/public UTF-8 key "Jefe"/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Use public example' }))
    expect(key.value).toBe('Jefe')
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('what do ya want for nothing?')
    await user.click(screen.getByRole('button', { name: 'Generate HMAC' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(output.value).toBe(publicMac)
    expect(output.readOnly).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(publicMac)
    expect(clipboard).not.toHaveBeenCalledWith('Jefe')
  })

  it('downloads only the complete plain-text MAC and revokes it after a key edit', async () => {
    const user = userEvent.setup()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:hmac-result')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-hmac.txt')
    })
    try {
      render(<App />)
      await user.click(screen.getByRole('button', { name: 'Use public example' }))
      await user.click(screen.getByRole('button', { name: 'Generate HMAC' }))
      await screen.findByRole('textbox', { name: 'Result text' })
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete HMAC download')
      expect(blob.type).toBe('text/plain;charset=utf-8')
      const text = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(text).toBe(publicMac)
      fireEvent.change(screen.getByLabelText('Secret key'), { target: { value: 'changed key' } })
      expect(revokeUrl).toHaveBeenCalledWith('blob:hmac-result')
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('keeps entered keys and their encoding when loading the public message, and invalidates completed output', async () => {
    const user = userEvent.setup()
    render(<App />)
    const key = screen.getByLabelText<HTMLInputElement>('Secret key')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Key encoding' }), 'hex')
    await user.type(key, '0b'.repeat(20))
    await user.click(screen.getByRole('button', { name: 'Use public example' }))
    expect(key.value).toBe('0b'.repeat(20))
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Key encoding' }).value).toBe('hex')
    await user.click(screen.getByRole('button', { name: 'Generate HMAC' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    for (const change of [
      () => fireEvent.change(key, { target: { value: '4a656665' } }),
      () => fireEvent.change(screen.getByRole('combobox', { name: 'Algorithm' }), { target: { value: 'SHA-512' } }),
      () => fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'changed message' } }),
    ]) {
      change()
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
      await user.click(screen.getByRole('button', { name: 'Generate HMAC' }))
      await screen.findByRole('textbox', { name: 'Result text' })
    }
    await user.selectOptions(screen.getByRole('combobox', { name: 'Key encoding' }), 'base64')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('focuses key errors and recovers after editing, including an empty message', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Generate HMAC' }))
    let error = await screen.findByRole('alert')
    expect(error.textContent).toContain('nonempty secret key')
    expect(document.activeElement).toBe(error)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Key encoding' }), 'hex')
    fireEvent.change(screen.getByLabelText('Secret key'), { target: { value: 'gg' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Generate HMAC' }))
    error = await screen.findByRole('alert')
    expect(error.textContent).toContain('complete hex byte pairs')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Secret key'), { target: { value: '4a656665' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Generate HMAC' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toMatch(/^[a-f0-9]{64}$/)
  })

  it.each(['key', 'encoding', 'algorithm', 'message', 'navigation'])('discards an in-flight result after %s changes', async (change) => {
    const user = userEvent.setup()
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use public example' }))
    await user.click(screen.getByRole('button', { name: 'Generate HMAC' }))
    if (change === 'key') fireEvent.change(screen.getByLabelText('Secret key'), { target: { value: 'changed key' } })
    else if (change === 'encoding') await user.selectOptions(screen.getByRole('combobox', { name: 'Key encoding' }), 'hex')
    else if (change === 'algorithm') await user.selectOptions(screen.getByRole('combobox', { name: 'Algorithm' }), 'SHA-384')
    else if (change === 'message') fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'changed message' } })
    else {
      await user.click(screen.getByRole('link', { name: 'JSON' }))
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
      await user.click(screen.getByRole('link', { name: 'HMAC generator' }))
      await screen.findByRole('heading', { name: 'HMAC generator', level: 1 })
      expect(screen.getByLabelText<HTMLInputElement>('Secret key').value).toBe('')
    }
    await act(async () => { finish?.({ text: publicMac, message: 'Old HMAC' }) })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
  })

  it('keeps keys, messages, and MACs outside requests, storage, routes, and logs, and clears the key on navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const log = vi.spyOn(console, 'log')
    const error = vi.spyOn(console, 'error')
    const key = 'private-hmac-key-4739'
    const message = '<img src="https://example.test/hmac-private" onerror="alert(1)">'
    render(<App />)
    fireEvent.change(screen.getByLabelText('Secret key'), { target: { value: key } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: message } })
    await user.click(screen.getByRole('button', { name: 'Generate HMAC' }))
    const result = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
    await user.click(screen.getByRole('button', { name: 'Add HMAC generator to favorites' }))
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    for (const content of [key, message, result]) expect(saved).not.toContain(content)
    expect(catalog.DEFAULT_SETTINGS.hmac.key).toBe('')
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#hmac')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    expect(document.querySelector('img, iframe, script')).toBeNull()
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'HMAC generator' }))
    await screen.findByRole('heading', { name: 'HMAC generator', level: 1 })
    expect(screen.getByLabelText<HTMLInputElement>('Secret key').value).toBe('')
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
