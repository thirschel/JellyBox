// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import * as catalog from '../tools/catalog'

beforeEach(() => {
  window.history.replaceState(null, '', '/#contrast-checker')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function foreground() { return screen.getByRole<HTMLInputElement>('textbox', { name: 'Foreground hex color' }) }
function background() { return screen.getByRole<HTMLInputElement>('textbox', { name: 'Background hex color' }) }
function home() { return within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', { name: 'Home' }) }

describe('Contrast Checker workspace', () => {
  it('is discoverable from Home, its category, sidebar search, and Recent without new storage fields', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/')
    render(<App />)
    expect(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open Contrast Checker' }).getAttribute('href')).toBe('#contrast-checker')
    await user.click(within(screen.getByRole('region', { name: 'Browse categories' })).getByRole('link', { name: 'Images' }))
    await screen.findByRole('heading', { name: 'Images', level: 1 })
    expect(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open Contrast Checker' })).toBeTruthy()
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'contrast')
    const link = screen.getByRole('link', { name: 'Contrast Checker' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Images')
    await user.click(link)
    await screen.findByRole('heading', { name: 'Contrast Checker', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Add Contrast Checker to favorites' }))
    await user.click(screen.getByRole('link', { name: 'Recent' }))
    await screen.findByRole('heading', { name: 'Recent tools', level: 1 })
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: /Contrast Checker/ }))
    await screen.findByRole('heading', { name: 'Contrast Checker', level: 1 })
    const saved = JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')
    expect(Object.keys(saved).sort()).toEqual(['explicitRunButton', 'favorites', 'recentTools', 'theme'])
    expect(saved.favorites).toEqual(['contrast-checker'])
    expect(saved.recentTools).toEqual([{ id: 'contrast-checker', lastUsed: expect.any(Number) }])
    expect(foreground().value).toBe('')
    expect(background().value).toBe('')
  })

  it('requires an explicit run, shows all four text verdicts, and invalidates on either edit or Clear', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(foreground().value).toBe('#000000')
    expect(background().value).toBe('#FFFFFF')
    expect(screen.queryByRole('region', { name: 'Text contrast report' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Check contrast' }))
    const report = await screen.findByRole('region', { name: 'Text contrast report' })
    expect(within(report).getByText('21.00:1')).toBeTruthy()
    expect(within(report).getAllByRole('cell', { name: 'Pass' })).toHaveLength(4)
    expect(report.querySelector('svg rect')?.getAttribute('fill')).toBe('#FFFFFF')
    expect(report.querySelector('svg text')?.getAttribute('fill')).toBe('#000000')
    expect(report.querySelector('[style]')).toBeNull()
    fireEvent.change(background(), { target: { value: '#000' } })
    expect(screen.queryByRole('region', { name: 'Text contrast report' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    background().focus()
    await user.keyboard('{Control>}{Enter}{/Control}')
    expect(within(await screen.findByRole('region', { name: 'Text contrast report' })).getAllByRole('cell', { name: 'Fail' })).toHaveLength(4)
    fireEvent.change(foreground(), { target: { value: '#FFF' } })
    expect(screen.queryByRole('region', { name: 'Text contrast report' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(foreground().value).toBe('')
    expect(background().value).toBe('')
    fireEvent.change(background(), { target: { value: '#123' } })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Clear' }).disabled).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(background().value).toBe('')
  })

  it('keeps a rounded 4.50:1 as Fail, copies/downloads complete JSON, and releases owned download URLs', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Clipboard denied.')).mockResolvedValue()
    const createUrl = vi.fn((_blob: Blob) => 'blob:contrast-result')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = revokeUrl
    })
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-contrast-checker.json')
    })
    try {
      render(<App />)
      fireEvent.change(foreground(), { target: { value: '#006ffb' } })
      fireEvent.change(background(), { target: { value: '#fff' } })
      await user.click(screen.getByRole('button', { name: 'Check contrast' }))
      const report = await screen.findByRole('region', { name: 'Text contrast report' })
      expect(within(report).getByText('4.50:1')).toBeTruthy()
      expect(within(report).getAllByRole('row')[1]?.textContent).toBe('NormalAA4.5:1Fail')
      expect(download).not.toHaveBeenCalled()
      expect(clipboard).not.toHaveBeenCalled()
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect((await screen.findByRole('alert')).textContent).toContain('copy it with your keyboard')
      await user.click(screen.getByText('JSON report', { selector: 'summary' }))
      const output = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' }).value
      expect(JSON.parse(output)).toMatchObject({ ratio: 4.499888087779618, displayRatio: '4.50:1' })
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(output)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete JSON download')
      expect(blob.type).toBe('application/json;charset=utf-8')
      const text = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(text).toBe(output)
      fireEvent.change(background(), { target: { value: '#000' } })
      expect(revokeUrl).toHaveBeenCalledWith('blob:contrast-result')
      expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
      await user.click(screen.getByRole('button', { name: 'Check contrast' }))
      await screen.findByRole('region', { name: 'Text contrast report' })
      await user.click(screen.getByRole('button', { name: 'Download' }))
      revokeUrl.mockClear()
      await user.click(home())
      await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
      expect(revokeUrl).toHaveBeenCalledWith('blob:contrast-result')
    } finally {
      cleanup()
      vi.unstubAllGlobals()
    }
  })

  it('focuses explicit input errors and keeps markup, colors, and results out of storage, requests, routes, and logs', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const log = vi.spyOn(console, 'log')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Check contrast' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Foreground:')
    fireEvent.change(foreground(), { target: { value: '#123456' } })
    fireEvent.change(background(), { target: { value: '<svg onload="private-marker">' } })
    await user.click(screen.getByRole('button', { name: 'Check contrast' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('Background:')
    expect(document.activeElement).toBe(error)
    expect(background().getAttribute('aria-invalid')).toBe('true')
    expect(document.querySelector('svg[onload], img, iframe, script')).toBeNull()
    fireEvent.change(background(), { target: { value: '#FEDCBA' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Check contrast' }))
    await screen.findByRole('region', { name: 'Text contrast report' })
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    for (const value of ['#123456', '#FEDCBA', 'private-marker', 'relativeLuminance']) expect(saved).not.toContain(value)
    expect(window.localStorage.length).toBe(1)
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#contrast-checker')
    expect(window.location.search).toBe('')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
  })

  it.each(['foreground', 'background', 'navigation'])('discards an old in-flight report after %s changes', async (change) => {
    const user = userEvent.setup()
    const old = await catalog.runTool('contrast-checker', '#000', { ...catalog.DEFAULT_SETTINGS, 'contrast-checker': { background: '#FFF' } })
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Check contrast' }))
    if (change === 'navigation') {
      await user.click(home())
      await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
      await user.click(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open Contrast Checker' }))
      await screen.findByRole('heading', { name: 'Contrast Checker', level: 1 })
      expect(foreground().value).toBe('')
      expect(background().value).toBe('')
    } else {
      fireEvent.change(change === 'foreground' ? foreground() : background(), { target: { value: '#777' } })
    }
    await act(async () => { finish?.(old) })
    expect(screen.queryByRole('region', { name: 'Text contrast report' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('preserves the current pair and deferred report when a late handler prevents navigation', async () => {
    const user = userEvent.setup()
    const next = await catalog.runTool('contrast-checker', '#000', { ...catalog.DEFAULT_SETTINGS, 'contrast-checker': { background: '#FFF' } })
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Check contrast' }))
    const prevent = (event: MouseEvent) => { finish?.(next); event.preventDefault() }
    window.addEventListener('click', prevent, { once: true })
    fireEvent.click(home())
    await waitFor(() => expect(screen.getByRole('region', { name: 'Text contrast report' })).toBeTruthy())
    expect(window.location.hash).toBe('#contrast-checker')
    expect(foreground().value).toBe('#000000')
    expect(background().value).toBe('#FFFFFF')
  })
})
