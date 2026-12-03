// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { WorkspaceNavigationProvider } from './navigation'
import { ResultPanel } from './components/ResultPanel'
import { ToolWorkspace } from './components/ToolWorkspace'
import * as catalog from './tools/catalog'
import * as qrTools from './tools/qr'
import { encodeBase64 } from './tools/text'
import { loadPreferences, PREFERENCES_KEY, savePreferences } from './preferences'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
})
afterEach(() => cleanup())

describe('workspace interactions and privacy', () => {
  it.each([
    ['PDF merge', 'Merge PDFs on server'],
    ['PDF extract', 'Extract pages on server'],
    ['PDF reorder', 'Reorder pages on server'],
  ])('separately labels %s as a native server workspace while keeping the incumbent browser tools', async (name, action) => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    render(<App />)
    const links = screen.getAllByRole('link').filter((link) => link.classList.contains('tool-link'))
    expect(links.map((link) => link.getAttribute('href')?.slice(1)).sort()).toEqual(catalog.TOOLS.map((tool) => tool.id).sort())
    expect(screen.getByText('Local browser tool')).toBeTruthy()
    await user.click(screen.getByRole('link', { name }))
    await screen.findByRole('heading', { name, level: 1 })
    expect(screen.getByRole('heading', { name: 'Native PDF (server)', level: 2 })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'PDF source files' })).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: action }).disabled).toBe(true)
    expect(screen.getByText('Processed on this server')).toBeTruthy()
    expect(fetch).not.toHaveBeenCalled()
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect(screen.getByText('Local browser tool')).toBeTruthy()
    expect(screen.queryByText('Processed on this server')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('runs a tool and clears stale output on input or option changes', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Run JSON' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toContain('"project": "Jellybox"')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), ' ')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Run JSON' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'minify')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('reports invalid input, focuses the error, and does not show success output', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'not JSON')
    await user.click(screen.getByRole('button', { name: 'Run JSON' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('Invalid JSON')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('persists favorites and theme but never tool content or search terms', async () => {
    const user = userEvent.setup()
    render(<App />)
    const secret = 'private-input-4739'
    await user.type(screen.getByRole('textbox', { name: 'Input' }), secret)
    await user.click(screen.getByRole('button', { name: 'Add JSON to favorites' }))
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'JSON')
    await user.click(screen.getByRole('button', { name: /Switch to .* theme/ }))
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    expect(saved).not.toContain(secret)
    expect(saved).not.toContain('JSON')
    expect(Object.keys(JSON.parse(saved ?? '{}'))).toEqual(['theme', 'favorites'])
    expect(JSON.parse(saved ?? '{}').favorites).toEqual(['json'])
    expect(window.localStorage.length).toBe(1)
  })

  it('discovers real tools and discards input when navigating away and back', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'discard me')
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'timestamp')
    expect(screen.getByRole('link', { name: 'UUID generator' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'JSON' })).toBeNull()
    await user.click(screen.getByRole('link', { name: 'Timestamp converter' }))
    await screen.findByRole('heading', { name: 'Timestamp converter', level: 1 })
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
    await user.clear(screen.getByRole('searchbox', { name: 'Find a tool' }))
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
  })

  it.each([
    ['Image resize', 'Image input'],
    ['Image convert', 'Image input'],
    ['Image compress', 'Image input'],
    ['CSV workspace', 'CSV file input'],
    ['ZIP creator', 'ZIP source files'],
    ['ZIP extractor', 'ZIP file input'],
  ])('opens %s in its local-file workspace and discards prior text input', async (name, inputRegion) => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'discard on file navigation')
    await user.click(screen.getByRole('link', { name }))
    await screen.findByRole('heading', { name, level: 1 })
    expect(screen.getByRole('region', { name: inputRegion }).querySelector('input[type="file"]')).not.toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Input' })).toBeNull()
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
  })

  it.each([
    ['Regex tester', 'Test text'],
    ['Line diff', 'Before text'],
  ])('opens %s in its worker-backed text workspace and clears prior inputs', async (name, inputLabel) => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'discard on text navigation')
    await user.click(screen.getByRole('link', { name }))
    await screen.findByRole('heading', { name, level: 1 })
    expect(screen.queryByRole('textbox', { name: 'Input' })).toBeNull()
    await user.type(screen.getByRole('textbox', { name: inputLabel }), 'discard this input too')
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
    await user.click(screen.getByRole('link', { name }))
    await screen.findByRole('heading', { name, level: 1 })
    expect((screen.getByRole('textbox', { name: inputLabel }) as HTMLTextAreaElement).value).toBe('')
  })

  it('does not replace blank generation fields with defaults', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#uuid')
    render(<App />)
    await user.clear(screen.getByRole('spinbutton', { name: 'Quantity' }))
    await user.click(screen.getByRole('button', { name: 'Generate UUIDs' }))
    expect((await screen.findByRole('alert')).textContent).toContain('whole number')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('keeps the result available and explains manual copying when clipboard permission fails', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('Permission denied.', 'NotAllowedError'))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Run JSON' }))
    const output = await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect((await screen.findByRole('alert')).textContent).toContain('copy it with your keyboard')
    expect(screen.getByRole('textbox', { name: 'Result text' })).toBe(output)
    clipboard.mockResolvedValue()
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith((output as HTMLTextAreaElement).value)
    expect(await screen.findByText('Result copied to your clipboard.')).toBeTruthy()
  })

  it('does not publish an async hash result for input that has changed', async () => {
    const user = userEvent.setup()
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const hashTool = catalog.TOOLS.find((tool) => tool.id === 'hash')
    if (!hashTool) throw new Error('Hash workspace is missing')
    render(<ToolWorkspace tool={hashTool} />, { wrapper: WorkspaceNavigationProvider })
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'old input')
    await user.click(screen.getByRole('button', { name: 'Calculate hash' }))
    await user.type(screen.getByRole('textbox', { name: 'Input' }), ' changed')
    await act(async () => { finish?.({ text: 'stale hash', message: 'Old result' }) })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByText('No result yet')).toBeTruthy()
  })

  it.each([false, true])('guards a pending HMAC result completed while navigating to native PDF (prevented: %s)', async (prevented) => {
    const user = userEvent.setup()
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const fetch = vi.spyOn(globalThis, 'fetch')
    window.history.replaceState(null, '', '/#hmac')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use public example' }))
    await user.click(screen.getByRole('button', { name: 'Generate HMAC' }))
    const link = screen.getByRole('link', { name: 'PDF merge' })
    link.addEventListener('click', () => finish?.({ text: 'guarded MAC', message: 'HMAC complete' }), { once: true })
    if (prevented) window.addEventListener('click', (event) => event.preventDefault(), { once: true })
    fireEvent.click(link)
    if (prevented) {
      expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('guarded MAC')
      expect(window.location.hash).toBe('#hmac')
    } else {
      await screen.findByRole('heading', { name: 'PDF merge', level: 1 })
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Merge PDFs on server' }).disabled).toBe(true)
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows a real QR preview, explains export failures, and clears it when the payload changes', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#qr')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Generate QR code' }))
    expect(await screen.findByRole('img', { name: 'Generated QR code' })).toBeTruthy()
    vi.spyOn(qrTools, 'qrPngBlob').mockRejectedValueOnce(new Error('PNG canvas unavailable. Download SVG instead.'))
    await user.click(screen.getByRole('button', { name: 'PNG' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Download SVG instead')
    expect(screen.getByRole('img', { name: 'Generated QR code' })).toBeTruthy()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Export size' }), '256')
    expect(screen.queryByRole('img', { name: 'Generated QR code' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect((screen.getByRole('button', { name: 'SVG' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Generate QR code' }))
    await screen.findByRole('img', { name: 'Generated QR code' })
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'changed')
    expect(screen.queryByRole('img', { name: 'Generated QR code' })).toBeNull()
  })

  it('resets units when switching measurements and preserves an explicit zero input', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#units')
    render(<App />)
    const from = screen.getByRole('combobox', { name: 'From unit' }) as HTMLSelectElement
    const lengthUnit = from.value
    await user.selectOptions(screen.getByRole('combobox', { name: 'Measurement' }), 'mass')
    expect(from.value).not.toBe(lengthUnit)
    await user.selectOptions(screen.getByRole('combobox', { name: 'To unit' }), from.value)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '0')
    await user.click(screen.getByRole('button', { name: 'Convert units' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toMatch(/^0 /)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Measurement' }), 'temperature')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('discovers and runs the signed number-base converter with exact copyable output', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'number base')
    const link = screen.getByRole('link', { name: 'Number base converter' })
    expect(link.closest('.nav-group')?.querySelector('h2')?.textContent).toBe('Data')
    await user.click(link)
    await screen.findByRole('heading', { name: 'Number base converter', level: 1 })
    expect((screen.getByRole('spinbutton', { name: 'Source base' }) as HTMLInputElement).value).toBe('10')
    expect((screen.getByRole('spinbutton', { name: 'Target base' }) as HTMLInputElement).value).toBe('16')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('-3f2')
    await user.clear(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste('-9007199254740993')
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('-20000000000001')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith('-20000000000001')
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(false)
    expect(window.location.hash).toBe('#number-base')
    expect(window.history.state ?? null).toBeNull()
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('9007199254740993')
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('20000000000001')
  })

  it('clears number-base output and export actions when either base or the input changes', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#number-base')
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '255')
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('ff')
    await user.clear(screen.getByRole('spinbutton', { name: 'Target base' }))
    await user.type(screen.getByRole('spinbutton', { name: 'Target base' }), '2')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('11111111')
    await user.clear(screen.getByRole('spinbutton', { name: 'Source base' }))
    await user.type(screen.getByRole('spinbutton', { name: 'Source base' }), '16')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('255')
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('1001010101')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '0')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('reports invalid number-base digits and blank or out-of-range base fields without a result', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#number-base')
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '102')
    await user.clear(screen.getByRole('spinbutton', { name: 'Source base' }))
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Source base must be a whole number from 2 to 36')
    expect(document.activeElement).toBe(screen.getByRole('alert'))
    await user.type(screen.getByRole('spinbutton', { name: 'Source base' }), '2')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Invalid digit for source base 2')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.clear(screen.getByRole('spinbutton', { name: 'Target base' }))
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Target base must be a whole number from 2 to 36')
    await user.type(screen.getByRole('spinbutton', { name: 'Target base' }), '37')
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Target base must be a whole number from 2 to 36')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('does not download a pending QR export after the payload has changed', async () => {
    const user = userEvent.setup()
    let finish: ((blob: Blob) => void) | undefined
    vi.spyOn(qrTools, 'qrPngBlob').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const original = URL.createObjectURL
    const createUrl = vi.fn(() => 'blob:stale-export')
    URL.createObjectURL = createUrl
    try {
      window.history.replaceState(null, '', '/#qr')
      render(<App />)
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Generate QR code' }))
      await screen.findByRole('img', { name: 'Generated QR code' })
      await user.click(screen.getByRole('button', { name: 'PNG' }))
      await user.type(screen.getByRole('textbox', { name: 'Input' }), 'changed')
      await act(async () => { finish?.(new Blob(['png'], { type: 'image/png' })) })
      expect(createUrl).not.toHaveBeenCalled()
      expect(screen.queryByText('Download requested. Check your browser downloads.')).toBeNull()
      expect(screen.queryByRole('img', { name: 'Generated QR code' })).toBeNull()
    } finally {
      if (original) URL.createObjectURL = original
      else Reflect.deleteProperty(URL, 'createObjectURL')
    }
  })

  it.each([false, true])('guards a pending QR export completed inside a navigation click (prevented: %s)', async (prevented) => {
    const user = userEvent.setup()
    let finish: ((blob: Blob) => void) | undefined
    vi.spyOn(qrTools, 'qrPngBlob').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn(() => 'blob:navigation-qr')
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = vi.fn()
    const nativeClick = HTMLAnchorElement.prototype.click
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      if (!this.download) nativeClick.call(this)
    })
    try {
      window.history.replaceState(null, '', '/#qr')
      render(<App />)
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Generate QR code' }))
      await screen.findByRole('img', { name: 'Generated QR code' })
      await user.click(screen.getByRole('button', { name: 'PNG' }))
      const link = screen.getByRole('link', { name: 'JSON' })
      link.addEventListener('click', () => finish?.(new Blob(['png'], { type: 'image/png' })), { once: true })
      if (prevented) window.addEventListener('click', (event) => event.preventDefault(), { once: true })
      fireEvent.click(link)
      if (prevented) {
        await waitFor(() => expect(createUrl).toHaveBeenCalledOnce())
        expect(screen.getByRole('img', { name: 'Generated QR code' })).toBeTruthy()
        expect(window.location.hash).toBe('#qr')
      } else {
        await screen.findByRole('heading', { name: 'JSON', level: 1 })
        expect(createUrl).not.toHaveBeenCalled()
      }
    } finally {
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('respects input invalidation before the shared result panel rerenders', async () => {
    const user = userEvent.setup()
    let finish: ((blob: Blob) => void) | undefined
    let current = true
    vi.spyOn(qrTools, 'qrPngBlob').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const original = URL.createObjectURL
    const createUrl = vi.fn(() => 'blob:invalidated-export')
    URL.createObjectURL = createUrl
    try {
      render(<ResultPanel
        result={{ text: '', message: 'Generated locally.', qr: qrTools.generateQr('pending result', 256) }}
        busy={false}
        glyph="QR"
        placeholder="Generate a QR code."
        downloadName="jellybox-qr.svg"
        outputKind="qr"
        isCurrentResult={() => current}
      />, { wrapper: WorkspaceNavigationProvider })
      await user.click(screen.getByRole('button', { name: 'PNG' }))
      expect(finish).toBeTypeOf('function')
      current = false
      await act(async () => { finish?.(new Blob(['png'], { type: 'image/png' })) })
      expect(createUrl).not.toHaveBeenCalled()
      expect(screen.queryByText('Download requested. Check your browser downloads.')).toBeNull()
    } finally {
      if (original) URL.createObjectURL = original
      else Reflect.deleteProperty(URL, 'createObjectURL')
    }
  })

  it('releases completed QR download URLs when the shared result panel unmounts', async () => {
    vi.spyOn(qrTools, 'qrPngBlob').mockResolvedValueOnce(new Blob(['png'], { type: 'image/png' }))
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn(() => 'blob:owned-qr-export')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    try {
      const view = render(<ResultPanel
        result={{ text: '', message: 'Generated locally.', qr: qrTools.generateQr('owned download', 256) }}
        busy={false}
        glyph="QR"
        placeholder="Generate a QR code."
        downloadName="jellybox-qr.svg"
        outputKind="qr"
      />, { wrapper: WorkspaceNavigationProvider })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'PNG' })) })
      expect(createUrl).toHaveBeenCalledOnce()
      expect(revokeUrl).not.toHaveBeenCalled()
      view.unmount()
      expect(revokeUrl).toHaveBeenCalledWith('blob:owned-qr-export')
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('labels JWT output unverified, preserves numeric spelling, and keeps token content inert and out of storage/routes', async () => {
    const user = userEvent.setup()
    const base64url = (text: string) => encodeBase64(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    const token = `${base64url('{"alg":"none"}')}.${base64url('{"sub":"caf\u00e9","n":9007199254740993,"picture":"https://example.test/never-fetch","markup":"<img src=x onerror=alert(1)>"}')}.`
    window.history.replaceState(null, '', '/#jwt')
    render(<App />)
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste(token)
    await user.click(screen.getByRole('button', { name: 'Decode JWT' }))
    const output = (await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value
    expect(output).toContain('"unverified": true')
    expect(output).toContain('9007199254740993')
    expect(output).toContain('caf\u00e9')
    expect(JSON.parse(output).claims.markup).toBe('<img src=x onerror=alert(1)>')
    expect(document.querySelector('img, iframe')).toBeNull()
    expect(window.location.hash).toBe('#jwt')
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain(token)
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('never-fetch')
    expect(window.history.state).toBeNull()
    expect(screen.getByText('Unverified content.')).toBeTruthy()
  })

  it('converts YAML in both directions and clears output on direction changes', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#yaml')
    render(<App />)
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste('a: 1\na: 2')
    await user.click(screen.getByRole('button', { name: 'Convert document' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/unique|Duplicate/i)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert document' }))
    expect(JSON.parse((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).project).toBe('Jellybox')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Conversion' }), 'json-to-yaml')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert document' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toContain('project: Jellybox')
  })

  it('recovers explicitly from unavailable or corrupt preference storage', async () => {
    window.localStorage.setItem(PREFERENCES_KEY, 'broken')
    expect(loadPreferences().notice).toContain('could not be read')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Denied', 'SecurityError') })
    expect(savePreferences({ theme: 'light', favorites: [] })).toContain('could not save')
    render(<App />)
    await waitFor(() => expect(screen.getByText(/This browser could not save preferences/)).toBeTruthy())
  })
})
