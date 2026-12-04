// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import * as catalog from '../tools/catalog'

beforeEach(() => {
  window.history.replaceState(null, '', '/#json-path')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function documentInput() { return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'JSON document' }) }
function queryInput() { return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'JSONPath expression' }) }
function home() { return within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', { name: 'Home' }) }
function resultText() { return screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' }) }

describe('JSONPath Tester workspace', () => {
  it('is a real Data tool in Home, categories, search, favorites, and existing ID-only Recent', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/')
    render(<App />)
    expect(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open JSONPath Tester' }).getAttribute('href')).toBe('#json-path')
    await user.click(within(screen.getByRole('region', { name: 'Browse categories' })).getByRole('link', { name: 'Data & formats' }))
    await screen.findByRole('heading', { name: 'Data & formats', level: 1 })
    expect(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open JSONPath Tester' })).toBeTruthy()
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'jsonpath')
    const link = screen.getByRole('link', { name: 'JSONPath Tester' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'JSONPath Tester', level: 1 })
    expect(screen.getByText('JSONPATH SUBSET')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Add JSONPath Tester to favorites' }))
    await user.click(screen.getByRole('link', { name: 'Recent' }))
    await screen.findByRole('heading', { name: 'Recent tools', level: 1 })
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: /JSONPath Tester/ }))
    await screen.findByRole('heading', { name: 'JSONPath Tester', level: 1 })
    const saved = JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')
    expect(Object.keys(saved).sort()).toEqual(['explicitRunButton', 'favorites', 'recentTools', 'theme'])
    expect(saved.favorites).toEqual(['json-path'])
    expect(saved.recentTools).toEqual([{ id: 'json-path', lastUsed: expect.any(Number) }])
    expect(documentInput().value).toBe('')
    expect(queryInput().value).toBe('')
  })

  it('requires Run, invalidates on either edit, runs the query shortcut, and clears both fields', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(documentInput().value).toContain('9007199254740993')
    expect(queryInput().value).toBe('$.items[*].value')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Run JSONPath' }))
    expect(JSON.parse((await resultText()).value).matches.map((match: { json: string }) => match.json)).toEqual(['9007199254740993', '1e400', '-0', 'null'])
    fireEvent.change(queryInput(), { target: { value: '$.items[3].value' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    queryInput().focus()
    await user.keyboard('{Control>}{Enter}{/Control}')
    expect(JSON.parse((await resultText()).value)).toMatchObject({ matchCount: 1, matches: [{ kind: 'null', json: 'null' }] })
    fireEvent.change(documentInput(), { target: { value: '{}' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    documentInput().focus()
    await user.keyboard('{Control>}{Enter}{/Control}')
    expect(JSON.parse((await resultText()).value)).toMatchObject({ matchCount: 0, matches: [] })
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(documentInput().value).toBe('')
    expect(queryInput().value).toBe('')
    fireEvent.change(queryInput(), { target: { value: '$' } })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Clear' }).disabled).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(queryInput().value).toBe('')
  })

  it('copies/downloads the complete typed JSON report and releases its owned URLs on query edits and navigation', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Clipboard denied.')).mockResolvedValue()
    const createUrl = vi.fn((_blob: Blob) => 'blob:json-path-result')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = revokeUrl
    })
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-json-path.json')
    })
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Run JSONPath' }))
    const output = (await resultText()).value
    expect(download).not.toHaveBeenCalled()
    expect(clipboard).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect((await screen.findByRole('alert')).textContent).toContain('copy it with your keyboard')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(output)
    await user.click(screen.getByRole('button', { name: 'Download' }))
    expect(download).toHaveBeenCalledOnce()
    const blob = createUrl.mock.calls[0]?.[0]
    if (!blob) throw new Error('Expected the complete JSONPath report download')
    expect(blob.type).toBe('application/json;charset=utf-8')
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsText(blob)
    })
    expect(text).toBe(output)
    expect(JSON.parse(text).matches).toHaveLength(4)
    fireEvent.change(queryInput(), { target: { value: '$' } })
    expect(revokeUrl).toHaveBeenCalledWith('blob:json-path-result')
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Run JSONPath' }))
    await resultText()
    await user.click(screen.getByRole('button', { name: 'Download' }))
    revokeUrl.mockClear()
    await user.click(home())
    await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
    expect(revokeUrl).toHaveBeenCalledWith('blob:json-path-result')
  })

  it.each([
    ['{}', '$.missing..x', 'Recursive descent'],
    ['{}', '$[?(@.x)]', 'No filters'],
    ['{"a":1,"\\u0061":2}', '$', 'duplicate decoded'],
    ['[1,]', '$', 'Invalid JSON'],
    ['null', '$' + ' '.repeat(4_096), '4,096'],
    ['[' + Array(1_001).fill(0).join(',') + ']', '$[*]', '1,000 matches'],
  ])('focuses an explicit error with no stale/partial exports and recovers after editing', async (input, query, message) => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Run JSONPath' }))
    await resultText()
    fireEvent.change(documentInput(), { target: { value: input } })
    fireEvent.change(queryInput(), { target: { value: query } })
    await user.click(screen.getByRole('button', { name: 'Run JSONPath' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain(message)
    expect(document.activeElement).toBe(error)
    expect(queryInput().getAttribute('aria-invalid')).toBe('true')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Run JSONPath' }))
    await resultText()
  })

  it('keeps document/query/report as inert tab-only content and clears both on return', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const log = vi.spyOn(console, 'log')
    render(<App />)
    const marker = 'jsonpath-private-7319'
    fireEvent.change(documentInput(), { target: { value: `{"__proto__":{"polluted":true},"${marker}":"<img src=https://example.test/${marker}>","number":1e400}` } })
    fireEvent.change(queryInput(), { target: { value: `$["${marker}"]` } })
    await user.click(screen.getByRole('button', { name: 'Run JSONPath' }))
    expect((await resultText()).value).toContain(marker)
    expect((await resultText()).readOnly).toBe(true)
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain(marker)
    expect(window.localStorage.length).toBe(1)
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#json-path')
    expect(window.location.search).toBe('')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    await user.click(screen.getByRole('link', { name: /^JSON$/ }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'JSONPath Tester' }))
    await screen.findByRole('heading', { name: 'JSONPath Tester', level: 1 })
    expect(documentInput().value).toBe('')
    expect(queryInput().value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it.each(['document', 'query', 'Clear', 'navigation'])('discards an in-flight report after %s changes', async (change) => {
    const user = userEvent.setup()
    const old = await catalog.runTool('json-path', '9007199254740993', { ...catalog.DEFAULT_SETTINGS, 'json-path': { query: '$' } })
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Run JSONPath' }))
    if (change === 'navigation') {
      await user.click(home())
      await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
      await user.click(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open JSONPath Tester' }))
      await screen.findByRole('heading', { name: 'JSONPath Tester', level: 1 })
      expect(queryInput().value).toBe('')
    } else if (change === 'Clear') await user.click(screen.getByRole('button', { name: 'Clear' }))
    else fireEvent.change(change === 'document' ? documentInput() : queryInput(), { target: { value: change === 'document' ? 'null' : '$' } })
    await act(async () => { finish?.(old) })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('discards a stale rejected run after a query edit', async () => {
    const user = userEvent.setup()
    let reject: ((failure: Error) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Run JSONPath' }))
    fireEvent.change(queryInput(), { target: { value: '$' } })
    await act(async () => { reject?.(new Error('stale private failure')) })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Run JSONPath' }).disabled).toBe(false)
  })

  it('preserves both fields and a deferred report when a late handler prevents navigation', async () => {
    const user = userEvent.setup()
    const next = await catalog.runTool('json-path', 'null', { ...catalog.DEFAULT_SETTINGS, 'json-path': { query: '$' } })
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Run JSONPath' }))
    window.addEventListener('click', (event) => { finish?.(next); event.preventDefault() }, { once: true })
    fireEvent.click(home())
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Result text' })).toBeTruthy())
    expect(window.location.hash).toBe('#json-path')
    expect(documentInput().value).toContain('9007199254740993')
    expect(queryInput().value).toBe('$.items[*].value')
  })

  it.each(['query', 'navigation'])('does not publish an old clipboard notice after %s changes', async (change) => {
    const user = userEvent.setup()
    let finish: (() => void) | undefined
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Run JSONPath' }))
    await resultText()
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    if (change === 'query') fireEvent.change(queryInput(), { target: { value: '$' } })
    else {
      await user.click(home())
      await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
    }
    await act(async () => { finish?.() })
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
  })
})
