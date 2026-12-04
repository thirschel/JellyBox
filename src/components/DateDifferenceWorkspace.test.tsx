// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import * as catalog from '../tools/catalog'

beforeEach(() => {
  window.history.replaceState(null, '', '/#date-difference')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function startDate() { return screen.getByRole<HTMLInputElement>('textbox', { name: 'Start date (YYYY-MM-DD)' }) }
function endDate() { return screen.getByRole<HTMLInputElement>('textbox', { name: 'End date (YYYY-MM-DD)' }) }
function home() { return within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', { name: 'Home' }) }
function resultText() { return screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' }) }
function setDates(start: string, end: string) {
  fireEvent.change(startDate(), { target: { value: start } })
  fireEvent.change(endDate(), { target: { value: end } })
}

describe('Date Difference workspace', () => {
  it('joins Home, Time, search, favorites, and ID-only Recent under its frozen ID', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/')
    render(<App />)
    expect(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open Date Difference' }).getAttribute('href')).toBe('#date-difference')
    await user.click(within(screen.getByRole('region', { name: 'Browse categories' })).getByRole('link', { name: 'Time' }))
    await screen.findByRole('heading', { name: 'Time', level: 1 })
    expect(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open Date Difference' })).toBeTruthy()
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'date difference')
    const link = screen.getByRole('link', { name: 'Date Difference' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Time')
    await user.click(link)
    await screen.findByRole('heading', { name: 'Date Difference', level: 1 })
    expect(screen.getByText('CALENDAR DAYS')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Add Date Difference to favorites' }))
    await user.click(home())
    await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
    expect(within(screen.getByRole('region', { name: 'All tools' })).getByRole('button', { name: 'Remove Date Difference from favorites' }).getAttribute('aria-pressed')).toBe('true')
    await user.click(screen.getByRole('link', { name: 'Recent' }))
    await screen.findByRole('heading', { name: 'Recent tools', level: 1 })
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: /Date Difference/ }))
    await screen.findByRole('heading', { name: 'Date Difference', level: 1 })
    const saved = JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')
    expect(Object.keys(saved).sort()).toEqual(['explicitRunButton', 'favorites', 'recentTools', 'theme'])
    expect(saved.favorites).toEqual(['date-difference'])
    expect(saved.recentTools).toEqual([{ id: 'date-difference', lastUsed: expect.any(Number) }])
    expect(startDate().value).toBe('')
    expect(endDate().value).toBe('')
  })

  it('runs only on an explicit action, preserves signs, invalidates either edit, and clears both fields', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(startDate().type).toBe('text')
    expect(endDate().type).toBe('text')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(startDate().value).toBe('2026-03-07')
    expect(endDate().value).toBe('2026-03-09')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    expect((await resultText()).value).toBe('Start date: 2026-03-07\nEnd date: 2026-03-09\nCalendar days (end - start): +2')
    fireEvent.change(endDate(), { target: { value: '2026-03-08' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    endDate().focus()
    await user.keyboard('{Control>}{Enter}{/Control}')
    expect((await resultText()).value).toContain('Calendar days (end - start): +1')
    fireEvent.change(startDate(), { target: { value: '2026-03-08' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    startDate().focus()
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect((await resultText()).value).toContain('Calendar days (end - start): 0')
    fireEvent.change(endDate(), { target: { value: '2026-03-07' } })
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    expect((await resultText()).value).toContain('Calendar days (end - start): -1')
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(startDate().value).toBe('')
    expect(endDate().value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    fireEvent.change(endDate(), { target: { value: '0000-02-29' } })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Clear' }).disabled).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(endDate().value).toBe('')
  })

  it('copies/downloads the complete signed plain-text report and releases owned URLs on edits and navigation', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Clipboard denied.')).mockResolvedValue()
    const createUrl = vi.fn((_blob: Blob) => 'blob:date-difference-result')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = revokeUrl
    })
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-date-difference.txt')
    })
    render(<App />)
    setDates('0000-01-01', '9999-12-31')
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    const output = (await resultText()).value
    expect(output).toBe('Start date: 0000-01-01\nEnd date: 9999-12-31\nCalendar days (end - start): +3652424')
    expect(download).not.toHaveBeenCalled()
    expect(clipboard).not.toHaveBeenCalled()
    expect(createUrl).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect((await screen.findByRole('alert')).textContent).toContain('copy it with your keyboard')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(output)
    await user.click(screen.getByRole('button', { name: 'Download' }))
    expect(download).toHaveBeenCalledOnce()
    const blob = createUrl.mock.calls[0]?.[0]
    if (!blob) throw new Error('Expected the complete Date Difference report download')
    expect(blob.type).toBe('text/plain;charset=utf-8')
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsText(blob)
    })
    expect(text).toBe(output)
    fireEvent.change(endDate(), { target: { value: '0000-01-01' } })
    expect(revokeUrl).toHaveBeenCalledWith('blob:date-difference-result')
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    await resultText()
    await user.click(screen.getByRole('button', { name: 'Download' }))
    revokeUrl.mockClear()
    await user.click(home())
    await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
    expect(revokeUrl).toHaveBeenCalledWith('blob:date-difference-result')
  })

  it.each([
    ['1900-02-29', '2000-02-29', 'Start date: invalid'],
    ['2000-02-29', '2100-02-29', 'End date: invalid'],
    ['2026-01-01Z', '2026-01-02', 'Start date: use exactly YYYY-MM-DD'],
    ['2026-01-01', '2026-01-02T00:00:00Z', 'End date: use exactly YYYY-MM-DD'],
    ['2026-01-01', '2026-1-02', 'End date: use exactly YYYY-MM-DD'],
    ['2026-01-01', '', 'End date: use exactly YYYY-MM-DD'],
  ])('focuses an explicit error for %s / %s without stale results or exports', async (start, end, message) => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    await resultText()
    setDates(start, end)
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain(message)
    expect(document.activeElement).toBe(error)
    expect(startDate().getAttribute('aria-invalid')).toBe('true')
    expect(endDate().getAttribute('aria-describedby')).toContain('workspace-error')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    await resultText()
  })

  it('keeps content inert and tab-only, makes no service calls, and clears both dates on return', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const log = vi.spyOn(console, 'log')
    render(<App />)
    setDates('0096-02-28', '<img src="https://example.test/date-private-7319">')
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    expect((await screen.findByRole('alert')).textContent).toContain('End date:')
    expect(document.querySelector('img, iframe, script')).toBeNull()
    fireEvent.change(endDate(), { target: { value: '0096-03-01' } })
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    expect((await resultText()).value).toContain('Calendar days (end - start): +2')
    expect((await resultText()).readOnly).toBe(true)
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    for (const value of ['0096-02-28', '0096-03-01', 'date-private-7319', 'Calendar days']) expect(saved).not.toContain(value)
    expect(window.localStorage.length).toBe(1)
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#date-difference')
    expect(window.location.search).toBe('')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    await user.click(home())
    await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
    await user.click(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open Date Difference' }))
    await screen.findByRole('heading', { name: 'Date Difference', level: 1 })
    expect(startDate().value).toBe('')
    expect(endDate().value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it.each(['start', 'end', 'Clear', 'Use example', 'navigation'])('discards an in-flight report after %s changes', async (change) => {
    const user = userEvent.setup()
    const old = await catalog.runTool('date-difference', '0000-01-01', { ...catalog.DEFAULT_SETTINGS, 'date-difference': { endDate: '9999-12-31' } })
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    if (change === 'navigation') {
      await user.click(home())
      await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
      await user.click(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open Date Difference' }))
      await screen.findByRole('heading', { name: 'Date Difference', level: 1 })
    } else if (change === 'Clear' || change === 'Use example') await user.click(screen.getByRole('button', { name: change }))
    else fireEvent.change(change === 'start' ? startDate() : endDate(), { target: { value: '2000-02-29' } })
    await act(async () => { finish?.(old) })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('discards a stale rejected comparison after an end-date edit', async () => {
    const user = userEvent.setup()
    let reject: ((failure: Error) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    fireEvent.change(endDate(), { target: { value: '2000-02-29' } })
    await act(async () => { reject?.(new Error('stale private failure')) })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Compare dates' }).disabled).toBe(false)
  })

  it('preserves both dates and a deferred result when a late handler prevents navigation', async () => {
    const user = userEvent.setup()
    const next = await catalog.runTool('date-difference', '2026-03-07', { ...catalog.DEFAULT_SETTINGS, 'date-difference': { endDate: '2026-03-09' } })
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    window.addEventListener('click', (event) => { finish?.(next); event.preventDefault() }, { once: true })
    fireEvent.click(home())
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Result text' })).toBeTruthy())
    expect(window.location.hash).toBe('#date-difference')
    expect(startDate().value).toBe('2026-03-07')
    expect(endDate().value).toBe('2026-03-09')
    expect((await resultText()).value).toBe(next.text)
  })

  it.each(['start', 'end', 'navigation'])('does not publish an old clipboard notice after %s changes', async (change) => {
    const user = userEvent.setup()
    let finish: (() => void) | undefined
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Compare dates' }))
    await resultText()
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    if (change === 'navigation') {
      await user.click(home())
      await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
    } else fireEvent.change(change === 'start' ? startDate() : endDate(), { target: { value: '2000-02-29' } })
    await act(async () => { finish?.() })
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
  })
})
