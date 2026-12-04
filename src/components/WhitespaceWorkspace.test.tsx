// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import * as catalog from '../tools/catalog'

beforeEach(() => {
  window.history.replaceState(null, '', '/#whitespace-visualizer')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function source() { return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Source text (LF-normalized)' }) }
function view() { return screen.findByRole('region', { name: 'Whitespace view (read-only)' }) }
function home() { return within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', { name: 'Home' }) }
async function blobBytes(blob: Blob) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (reader.result === null || typeof reader.result === 'string') reject(new Error('Expected binary source download'))
      else resolve(new Uint8Array(reader.result))
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

describe('Whitespace Visualizer workspace', () => {
  it('joins Home, Text, search, favorites, and ID-only Recent under its frozen ID', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/')
    render(<App />)
    expect(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open Whitespace Visualizer' }).getAttribute('href')).toBe('#whitespace-visualizer')
    await user.click(within(screen.getByRole('region', { name: 'Browse categories' })).getByRole('link', { name: 'Text' }))
    await screen.findByRole('heading', { name: 'Text', level: 1 })
    expect(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open Whitespace Visualizer' })).toBeTruthy()
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'whitespace')
    const link = screen.getByRole('link', { name: 'Whitespace Visualizer' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Text')
    await user.click(link)
    await screen.findByRole('heading', { name: 'Whitespace Visualizer', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Add Whitespace Visualizer to favorites' }))
    await user.click(home())
    await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
    expect(within(screen.getByRole('region', { name: 'All tools' })).getByRole('button', { name: 'Remove Whitespace Visualizer from favorites' }).getAttribute('aria-pressed')).toBe('true')
    await user.click(screen.getByRole('link', { name: 'Recent' }))
    await screen.findByRole('heading', { name: 'Recent tools', level: 1 })
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: /Whitespace Visualizer/ }))
    await screen.findByRole('heading', { name: 'Whitespace Visualizer', level: 1 })
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({
      theme: 'system', favorites: ['whitespace-visualizer'], recentTools: [{ id: 'whitespace-visualizer', lastUsed: expect.any(Number) }], explicitRunButton: true,
    })
    expect(source().value).toBe('')
  })

  it('runs explicitly, distinguishes literal collisions and trailing/blank lines, and invalidates on edits', async () => {
    const user = userEvent.setup()
    render(<App />)
    const input = 'SP[TAB]LF EOF  \tword\t \n\nlast'
    fireEvent.change(source(), { target: { value: input } })
    expect(screen.queryByRole('region', { name: 'Whitespace view (read-only)' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy source' }).disabled).toBe(true)
    source().focus()
    await user.keyboard('{Control>}{Enter}{/Control}')
    const output = await view()
    expect(source().value).toBe(input)
    expect(output.querySelectorAll('li')).toHaveLength(3)
    expect(output.querySelector('.whitespace-text')?.textContent).toBe('SP[TAB]LF')
    expect(within(output).getByRole('img', { name: '2 U+0020 spaces' }).textContent).toBe('SP x2')
    expect(within(output).getByRole('img', { name: '1 TAB, trailing' }).classList.contains('is-trailing')).toBe(true)
    expect(within(output).getByRole('img', { name: 'Blank line; LF line ending' })).toBeTruthy()
    expect(within(output).getByRole('img', { name: 'End of source; no final newline' }).textContent).toBe('EOF')
    expect(screen.getByText(/^No final newline\./)).toBeTruthy()
    expect(output.querySelector('input, textarea, [contenteditable]')).toBeNull()
    fireEvent.change(source(), { target: { value: 'last\n' } })
    expect(screen.queryByRole('region', { name: 'Whitespace view (read-only)' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download source' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    expect((await view()).querySelectorAll('li')).toHaveLength(1)
    expect(screen.getByText(/^Final newline: LF\./)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('region', { name: 'Whitespace view (read-only)' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    await view()
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(source().value).toBe('')
    expect(screen.queryByRole('region', { name: 'Whitespace view (read-only)' })).toBeNull()
  })

  it('uses the normalized textarea value for mixed pasted endings and preserves other Unicode', async () => {
    const user = userEvent.setup()
    render(<App />)
    source().focus()
    await user.paste('\ufeffA\r\nB\rC\n e\u0301\u{1f34a}\u00a0\t\n')
    const normalized = '\ufeffA\nB\nC\n e\u0301\u{1f34a}\u00a0\t\n'
    expect(source().value).toBe(normalized)
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    const output = await view()
    expect(output.querySelectorAll('li')).toHaveLength(4)
    expect(within(output).getAllByRole('img', { name: 'LF line ending' })).toHaveLength(4)
    expect(output.textContent).not.toContain('CR')
    expect(source().value).toBe(normalized)
    await user.click(screen.getByText('Source snapshot (LF-normalized)', { selector: 'summary' }))
    const snapshot = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Source snapshot (LF-normalized)' })
    expect(snapshot.readOnly).toBe(true)
    expect(snapshot.value).toBe(normalized)
  })

  it('normalizes a raw Home Smart Paste handoff at run time without auto-running or exporting it', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    window.history.replaceState(null, '', '/')
    render(<App />)
    screen.getByRole('textbox', { name: 'Smart paste router' }).focus()
    await user.paste('alpha \r\n\tbeta\rgamma\n')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Choose a local tool' }), 'whitespace-visualizer')
    await user.click(screen.getByRole('button', { name: 'Open with paste' }))
    await screen.findByRole('heading', { name: 'Whitespace Visualizer', level: 1 })
    expect(source().value).toBe('alpha \n\tbeta\ngamma\n')
    expect(screen.queryByRole('region', { name: 'Whitespace view (read-only)' })).toBeNull()
    expect(clipboard).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    expect((await view()).querySelectorAll('li')).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: 'Copy source' }))
    expect(clipboard).toHaveBeenLastCalledWith('alpha \n\tbeta\ngamma\n')
  })

  it('copies/downloads full source bytes rather than the view, handles denial, and releases owned URLs', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Clipboard denied.')).mockResolvedValue()
    const createUrl = vi.fn((_blob: Blob) => 'blob:whitespace-source')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = revokeUrl
    })
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-whitespace-visualizer-source.txt')
    })
    render(<App />)
    const input = '\ufeffSP\t<TAB> \n\n' + 'e\u0301\u{1f34a}'.repeat(3_000) + '  \t\n'
    fireEvent.change(source(), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    await view()
    expect(download).not.toHaveBeenCalled()
    expect(clipboard).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Copy source' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Expand Source snapshot')
    await user.click(screen.getByRole('button', { name: 'Copy source' }))
    expect(clipboard).toHaveBeenLastCalledWith(input)
    await user.click(screen.getByRole('button', { name: 'Download source' }))
    const blob = createUrl.mock.calls[0]?.[0]
    if (!blob) throw new Error('Expected the complete source download')
    expect(blob.type).toBe('text/plain;charset=utf-8')
    expect(Array.from(await blobBytes(blob))).toEqual(Array.from(new TextEncoder().encode(input)))
    fireEvent.change(source(), { target: { value: 'changed' } })
    expect(revokeUrl).toHaveBeenCalledWith('blob:whitespace-source')
    expect(screen.queryByText('Source text copied to your clipboard.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    await view()
    await user.click(screen.getByRole('button', { name: 'Download source' }))
    revokeUrl.mockClear()
    await user.click(home())
    await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
    expect(revokeUrl).toHaveBeenCalledWith('blob:whitespace-source')
  })

  it('exports empty source as empty clipboard text and a zero-byte download', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const createUrl = vi.fn((_blob: Blob) => 'blob:empty-source')
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = vi.fn()
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    expect((await view()).querySelectorAll('li')).toHaveLength(0)
    expect(screen.getByText('Empty source.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Copy source' }))
    expect(clipboard).toHaveBeenLastCalledWith('')
    await user.click(screen.getByRole('button', { name: 'Download source' }))
    expect(createUrl.mock.calls[0]?.[0].size).toBe(0)
  })

  it('renders exact run limits and focuses excess/malformed errors without partial or stale output', async () => {
    const user = userEvent.setup()
    render(<App />)
    fireEvent.change(source(), { target: { value: 'x '.repeat(1_000) } })
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    const output = await view()
    expect(output.querySelectorAll('.whitespace-text, .whitespace-marker:not(.whitespace-ending)')).toHaveLength(2_000)
    for (const [input, message] of [
      ['a'.repeat(20_001), '20,000 input'],
      ['\n'.repeat(1_001), '1,000 LF-delimited lines'],
      ['x '.repeat(1_000) + 'x', '2,000 text/space/tab runs'],
      ['\ud800', 'unpaired Unicode surrogate'],
    ]) {
      fireEvent.change(source(), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
      const error = await screen.findByRole('alert')
      expect(error.textContent).toContain(message)
      expect(document.activeElement).toBe(error)
      expect(screen.queryByRole('region', { name: 'Whitespace view (read-only)' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy source' }).disabled).toBe(true)
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download source' }).disabled).toBe(true)
    }
  })

  it('keeps markup inert and source out of network, storage, routes, and navigation restoration', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    render(<App />)
    const input = '<img src="https://example.test/whitespace-private-7359" onerror="alert(1)"> \t\n'
    fireEvent.change(source(), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    expect((await view()).textContent).toContain('whitespace-private-7359')
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(parse).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#whitespace-visualizer')
    expect(window.history.state).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({
      theme: 'system', favorites: [], recentTools: [{ id: 'whitespace-visualizer', lastUsed: expect.any(Number) }], explicitRunButton: true,
    })
    expect(window.sessionStorage.length).toBe(0)
    await user.click(home())
    await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
    await user.click(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open Whitespace Visualizer' }))
    await screen.findByRole('heading', { name: 'Whitespace Visualizer', level: 1 })
    expect(source().value).toBe('')
    expect(screen.queryByRole('region', { name: 'Whitespace view (read-only)' })).toBeNull()
  })

  it.each(['edit', 'Clear', 'Use example', 'navigation'])('discards an in-flight visualization after %s', async (change) => {
    const user = userEvent.setup()
    const old = await catalog.runTool('whitespace-visualizer', 'old \t', catalog.DEFAULT_SETTINGS)
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    if (change === 'navigation') {
      await user.click(home())
      await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
      await user.click(within(screen.getByRole('region', { name: 'All tools' })).getByRole('link', { name: 'Open Whitespace Visualizer' }))
      await screen.findByRole('heading', { name: 'Whitespace Visualizer', level: 1 })
    } else if (change === 'edit') fireEvent.change(source(), { target: { value: 'new' } })
    else await user.click(screen.getByRole('button', { name: change }))
    await act(async () => { finish?.(old) })
    expect(screen.queryByRole('region', { name: 'Whitespace view (read-only)' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download source' }).disabled).toBe(true)
  })

  it('preserves a deferred view after late preventDefault and rejects it if the source also changed', async () => {
    const user = userEvent.setup()
    const next = await catalog.runTool('whitespace-visualizer', 'old \t', catalog.DEFAULT_SETTINGS)
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    fireEvent.change(source(), { target: { value: 'old \t' } })
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    window.addEventListener('click', (event) => { finish?.(next); event.preventDefault() }, { once: true })
    fireEvent.click(home())
    await view()
    expect(source().value).toBe('old \t')
    expect(window.location.hash).toBe('#whitespace-visualizer')

    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    window.addEventListener('click', (event) => {
      finish?.(next)
      fireEvent.change(source(), { target: { value: 'edited during click' } })
      event.preventDefault()
    }, { once: true })
    fireEvent.click(home())
    await waitFor(() => expect(source().value).toBe('edited during click'))
    expect(screen.queryByRole('region', { name: 'Whitespace view (read-only)' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download source' }).disabled).toBe(true)
  })

  it.each(['edit', 'navigation'])('discards stale clipboard feedback after %s', async (change) => {
    const user = userEvent.setup()
    let finish: (() => void) | undefined
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Visualize whitespace' }))
    await view()
    await user.click(screen.getByRole('button', { name: 'Copy source' }))
    if (change === 'edit') fireEvent.change(source(), { target: { value: 'new' } })
    else {
      await user.click(home())
      await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
    }
    await act(async () => { finish?.() })
    expect(screen.queryByText('Source text copied to your clipboard.')).toBeNull()
  })
})
