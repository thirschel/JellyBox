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
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('IPv4 / CIDR calculator workspace', () => {
  it('discovers normalized subnet output, copies exact results, and clears stale exports after edits', async () => {
    const user = userEvent.setup()
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'CIDR')
    const link = screen.getByRole('link', { name: 'IPv4 / CIDR calculator' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'IPv4 / CIDR calculator', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Calculate subnet' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(JSON.parse(output.value)).toMatchObject({
      address: '192.0.2.129', normalizedCidr: '192.0.2.0/24', hostBitsSet: true, totalAddresses: 256, usableAddresses: 254,
    })
    expect(output.readOnly).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(copy).toHaveBeenLastCalledWith(output.value)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '192.0.2.5/31' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Calculate subnet' }))
    expect(JSON.parse((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value)).toMatchObject({
      normalizedCidr: '192.0.2.4/31', broadcast: null, usableAddresses: 2,
      usableRange: { first: '192.0.2.4', last: '192.0.2.5' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '192.0.2.5' } })
    await user.click(screen.getByRole('button', { name: 'Calculate subnet' }))
    expect(JSON.parse((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value)).toMatchObject({
      normalizedCidr: '192.0.2.5/32', broadcast: null, usableAddresses: 1,
    })
  })

  it('downloads the complete /0 report with exact unsigned counts', async () => {
    const user = userEvent.setup()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:ipv4-cidr')
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = vi.fn()
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-ipv4-cidr.json')
    })
    try {
      window.history.replaceState(null, '', '/#ipv4-cidr')
      render(<App />)
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '255.255.255.255/0' } })
      await user.click(screen.getByRole('button', { name: 'Calculate subnet' }))
      const output = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      expect(JSON.parse(output)).toMatchObject({ totalAddresses: 4_294_967_296, usableAddresses: 4_294_967_294 })
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete JSON report')
      expect(blob.type).toBe('application/json;charset=utf-8')
      const text = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(text).toBe(output)
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('focuses actionable validation errors, never resolves inputs, and clears content on navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const open = vi.spyOn(window, 'open')
    const log = vi.spyOn(console, 'log')
    window.history.replaceState(null, '', '/#ipv4-cidr')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '192.0.2.1/33' } })
    await user.click(screen.getByRole('button', { name: 'Calculate subnet' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('from 0 to 32')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '<img src="https://never-fetch.example/private-marker">' } })
    await user.click(screen.getByRole('button', { name: 'Calculate subnet' }))
    expect((await screen.findByRole('alert')).textContent).toContain('four decimal IPv4 octets')
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#ipv4-cidr')
    expect(window.location.search).toBe('')
    expect(Object.keys(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}'))).toEqual(['theme', 'favorites', 'recentTools', 'explicitRunButton'])
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}').recentTools).toEqual([{ id: 'ipv4-cidr', lastUsed: expect.any(Number) }])
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('private-marker')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Calculate subnet' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'IPv4 / CIDR calculator' }))
    await screen.findByRole('heading', { name: 'IPv4 / CIDR calculator', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
