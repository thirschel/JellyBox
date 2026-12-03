// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { flushSync } from 'react-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import type { ImageResult, ImageSourcePreview } from '../images/core'
import type { ImageWorkerRequest } from '../images/protocol'
import { PREFERENCES_KEY } from '../preferences'
import { ImageSelectionPreview } from './ImageSelectionPreview'
import { ImageResultPanel } from './ImageResultPanel'
import { WorkspaceNavigationProvider } from '../navigation'

class TestWorker {
  static instances: TestWorker[] = []
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror = null
  onmessageerror = null
  terminate = vi.fn()
  postMessage = vi.fn<(request: ImageWorkerRequest) => void>()
  constructor(readonly url: URL, readonly options: WorkerOptions) { TestWorker.instances.push(this) }
  get request() {
    const request = this.postMessage.mock.lastCall?.[0]
    if (!request) throw new Error('No image request')
    return request
  }
  send(body: Record<string, unknown>) {
    this.onmessage?.(new MessageEvent('message', { data: { id: this.request.id, tool: this.request.tool, ...body } }))
  }
  finish(result: ImageResult | ImageSourcePreview = imageResult()) { this.send({ kind: 'result', result }) }
}

function lastWorker() {
  const worker = TestWorker.instances.at(-1)
  if (!worker) throw new Error('No image worker')
  return worker
}

function imageResult(width = 4, height = 2): ImageResult {
  const blob = new Blob(['encoded-output-png'], { type: 'image/png' })
  return {
    source: { format: 'png', width: 4, height: 2, bytes: 3, orientation: 1 },
    output: { format: 'png', width, height, bytes: blob.size },
    blob,
    preview: { blob, width, height },
  }
}

function sourcePreview(): ImageSourcePreview {
  const image = imageResult()
  return { kind: 'source-preview', source: image.source, preview: image.preview }
}

function file(name = 'synthetic-private.png') {
  return new File([new Uint8Array([0, 1, 2])], name, { type: 'image/png' })
}

function open(id = 'image-compress') {
  window.history.replaceState(null, '', `/#${id}`)
  return render(<App />)
}

function toolLink(name: string) {
  screen.getByRole('navigation', { name: 'Tool suites' })
    .querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]').forEach((button) => fireEvent.click(button))
  return screen.getByRole<HTMLAnchorElement>('link', { name })
}

const createUrl = vi.fn<(blob: Blob) => string>()
const revokeUrl = vi.fn()
beforeEach(() => {
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('Worker', TestWorker)
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createUrl
    static revokeObjectURL = revokeUrl
  })
  TestWorker.instances = []
  createUrl.mockReset().mockImplementation(() => `blob:generated-${createUrl.mock.calls.length}`)
  revokeUrl.mockClear()
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('owned oriented source preview', () => {
  const immediately = (publish: () => void) => { publish(); return () => {} }

  it('maps source coordinates to the whole scaled thumbnail and keeps its URL while the selection changes', () => {
    vi.useFakeTimers()
    const image = {
      kind: 'source-preview' as const,
      source: { format: 'png' as const, width: 2048, height: 1024, orientation: 1, bytes: 100 },
      preview: { width: 1024, height: 512, blob: new Blob(['validated-thumbnail'], { type: 'image/png' }) },
    }
    const view = render(<ImageSelectionPreview image={image} rectangle={{ x: 1024, y: 256, width: 512, height: 512 }} isCurrentSource={() => true} publishWhenCurrent={immediately} />)
    const selection = view.container.querySelector('.image-crop-selection')
    expect(selection?.getAttribute('viewBox')).toBe('0 0 2048 1024')
    expect(['x', 'y', 'width', 'height'].map((name) => selection?.querySelector('rect')?.getAttribute(name))).toEqual(['1024', '256', '512', '512'])
    expect(view.container.querySelector('[style]')).toBeNull()
    expect(screen.getByRole('img').getAttribute('width')).toBe('640')
    expect(screen.getByRole('img').getAttribute('height')).toBe('320')
    expect(screen.getByText(/Oriented source: 2,048 x 1,024 px/)).toBeTruthy()
    expect(createUrl.mock.calls.map(([blob]) => blob)).toEqual([image.preview.blob])
    act(() => vi.advanceTimersByTime(2000))
    view.rerender(<ImageSelectionPreview image={image} rectangle={{ x: 0, y: 0, width: 1, height: 1 }} isCurrentSource={() => true} publishWhenCurrent={immediately} />)
    expect(createUrl).toHaveBeenCalledOnce()
    expect(revokeUrl).not.toHaveBeenCalled()
    expect(screen.getByRole('img').getAttribute('src')).toBe('blob:generated-1')
    view.unmount()
    expect(revokeUrl.mock.calls).toEqual([['blob:generated-1']])
  })

  describe('owned image result publication', () => {
    it('discards a partially allocated URL if the original result revision changes during export', () => {
      let current = true
      createUrl.mockImplementation(() => { current = false; return 'blob:invalidated-output' })
      render(<WorkspaceNavigationProvider><ImageResultPanel result={imageResult()} busy={false} status="" glyph="px" action="Crop image" toolId="image-crop" isCurrentResult={() => current} /></WorkspaceNavigationProvider>)
      expect(createUrl).toHaveBeenCalledOnce()
      expect(revokeUrl.mock.calls).toEqual([['blob:invalidated-output']])
      expect(screen.queryByRole('img')).toBeNull()
      expect(screen.queryByRole('link', { name: 'Download PNG' })).toBeNull()
    })

    it('rechecks the original result revision after a late-prevented navigation settles', () => {
      vi.useFakeTimers()
      let current = true
      const panel = (result: ImageResult | null) => <WorkspaceNavigationProvider>
        <a className="tool-link" href="#image-rotate">Other image tool</a>
        <ImageResultPanel result={result} busy={false} status="" glyph="px" action="Crop image" toolId="image-crop" isCurrentResult={() => current} />
      </WorkspaceNavigationProvider>
      const view = render(panel(null))
      screen.getByRole('link', { name: 'Other image tool' }).addEventListener('click', (event) => {
        view.rerender(panel(imageResult()))
        event.preventDefault()
      })
      fireEvent.click(screen.getByRole('link', { name: 'Other image tool' }))
      expect(createUrl).not.toHaveBeenCalled()
      current = false
      act(() => vi.runOnlyPendingTimers())
      expect(createUrl).not.toHaveBeenCalled()
      expect(screen.queryByRole('img')).toBeNull()
    })
  })

  it('does not publish an invalidated preview even if invalidation happens during URL creation', () => {
    let current = true
    createUrl.mockImplementation(() => { current = false; return 'blob:invalidated-source' })
    const original = imageResult()
    render(<ImageSelectionPreview image={{ kind: 'source-preview', source: original.source, preview: original.preview }} rectangle={null} isCurrentSource={() => current} publishWhenCurrent={immediately} />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(revokeUrl.mock.calls).toEqual([['blob:invalidated-source']])
  })
})

describe('image workspaces and local results', () => {
  it.each([
    [80, 'Reduced by 20 bytes (20.0%).', true],
    [100, 'Same byte size. No size reduction.', false],
    [120, 'Output is 20 bytes larger (20.0%). No size reduction.', false],
  ] as const)('emphasizes only an actual size reduction for a %s-byte output', (bytes, message, reduced) => {
    const result = imageResult()
    result.source.bytes = 100
    result.output.bytes = bytes
    render(<WorkspaceNavigationProvider><ImageResultPanel result={result} busy={false} status="" glyph="px" action="Crop image" toolId="image-crop" /></WorkspaceNavigationProvider>)
    const status = screen.getByRole('status')
    expect(status.textContent).toBe(message)
    expect(status.classList.contains('is-reduction')).toBe(reduced)
  })

  it.each([
    ['image-resize', 'Image resize', 'Resize image'],
    ['image-convert', 'Image convert', 'Convert image'],
    ['image-compress', 'Image compress', 'Re-encode image'],
  ])('routes %s separately from text tools and never previews a raw selected file', async (id, name, action) => {
    const user = userEvent.setup()
    open(id)
    expect(screen.getByRole('heading', { name, level: 1 })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Images', expanded: true })).toBeTruthy()
    expect(toolLink('JSON')).toBeTruthy()
    expect(toolLink('File inspector')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Input' })).toBeNull()
    const input = screen.getByLabelText<HTMLInputElement>('Open local file')
    expect(input.accept).toContain('image/webp')
    await user.upload(input, file())
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.queryByRole('img')).toBeNull()
    await user.click(screen.getByRole('button', { name: action }))
    const worker = lastWorker()
    expect(worker.url.pathname).toContain('image.worker.ts')
    expect(worker.options.type).toBe('module')
    expect(worker.request).toMatchObject({ tool: id, file: expect.any(File) })
    expect(createUrl).not.toHaveBeenCalled()
  })

  it('resizes with explicit maxima and no enlargement by default, rejecting blank options', async () => {
    const user = userEvent.setup()
    open('image-resize')
    await user.upload(screen.getByLabelText('Open local file'), file())
    await user.clear(screen.getByRole('spinbutton', { name: 'Maximum width (px)' }))
    await user.click(screen.getByRole('button', { name: 'Resize image' }))
    expect(screen.getByRole('alert').textContent).toContain('whole number')
    expect(TestWorker.instances).toHaveLength(0)
    await user.type(screen.getByRole('spinbutton', { name: 'Maximum width (px)' }), '120')
    await user.click(screen.getByRole('button', { name: 'Resize image' }))
    expect(lastWorker().request).toMatchObject({ maxWidth: 120, maxHeight: 1600, allowEnlargement: false, format: 'source' })
    const old = lastWorker()
    await user.click(screen.getByRole('checkbox', { name: 'Allow enlargement' }))
    expect(old.terminate).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Resize image' }))
    expect(lastWorker().request).toMatchObject({ allowEnlargement: true })
  })

  it('shows truthful larger-output sizes and PNG semantics, with URLs only for the processed result', async () => {
    const user = userEvent.setup()
    open()
    await user.upload(screen.getByLabelText('Open local file'), file())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Output format' }), 'png')
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'JPEG / WebP quality' }).disabled).toBe(true)
    expect(screen.getByText(/PNG is a re-encode, not quality-based compression/)).toBeTruthy()
    expect(screen.getByRole('option', { name: 'JPEG (white background)' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Re-encode image' }))
    act(() => lastWorker().send({ kind: 'stage', stage: 'encoding' }))
    expect(screen.getByText('Encoding and verifying the chosen format...')).toBeTruthy()
    expect(lastWorker().terminate).not.toHaveBeenCalled()
    const result = imageResult()
    act(() => lastWorker().finish(result))
    expect(screen.getByText(/Output is .* bytes larger.*No size reduction/)).toBeTruthy()
    expect(screen.getByText(/PNG \/ 4 x 2 px \/ 3 bytes/)).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Processed PNG thumbnail' }).getAttribute('src')).toBe('blob:generated-1')
    expect(createUrl.mock.calls.map(([blob]) => blob)).toEqual([result.preview.blob, result.blob])
    const download = screen.getByRole<HTMLAnchorElement>('link', { name: 'Download PNG' })
    expect(download.download).toBe('jellybox-image-compress.png')
    expect(download.href).toBe('blob:generated-2')
    expect(lastWorker().terminate).toHaveBeenCalledOnce()
  })

  it('allows explicit PNG-to-WebP conversion and clears progress/results on option changes', async () => {
    const user = userEvent.setup()
    open('image-convert')
    await user.upload(screen.getByLabelText('Open local file'), file())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Output format' }), 'webp')
    await user.clear(screen.getByRole('spinbutton', { name: 'JPEG / WebP quality' }))
    await user.type(screen.getByRole('spinbutton', { name: 'JPEG / WebP quality' }), '67')
    await user.click(screen.getByRole('button', { name: 'Convert image' }))
    const worker = lastWorker()
    expect(worker.request).toMatchObject({ format: 'webp', quality: 67 })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Output format' }), 'jpeg')
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  })

  it('cancels the worker and rejects queued results from cancelled or superseded jobs', async () => {
    const user = userEvent.setup()
    open()
    await user.upload(screen.getByLabelText('Open local file'), file())
    await user.click(screen.getByRole('button', { name: 'Re-encode image' }))
    const old = lastWorker()
    const queued = old.onmessage
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(old.terminate).toHaveBeenCalledOnce()
    expect(screen.getByText(/Cancelled. The image worker has stopped/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Re-encode image' }))
    const current = lastWorker()
    act(() => queued?.(new MessageEvent('message', { data: {
      id: old.request.id, tool: old.request.tool, kind: 'result', result: imageResult(),
    } })))
    expect(current.terminate).not.toHaveBeenCalled()
    expect(createUrl).not.toHaveBeenCalled()
    await user.upload(screen.getByLabelText('Open local file'), file('replacement.png'))
    expect(current.terminate).toHaveBeenCalledOnce()
    expect(screen.getByText('replacement.png')).toBeTruthy()
  })

  it.each(['options', 'selection', 'navigation', 'unmount'] as const)('releases preview and download URLs on %s', async (change) => {
    const user = userEvent.setup()
    const view = open()
    await user.upload(screen.getByLabelText('Open local file'), file())
    await user.click(screen.getByRole('button', { name: 'Re-encode image' }))
    act(() => lastWorker().finish())
    expect(createUrl).toHaveBeenCalledTimes(2)
    if (change === 'options') await user.selectOptions(screen.getByRole('combobox', { name: 'Output format' }), 'webp')
    if (change === 'selection') await user.upload(screen.getByLabelText('Open local file'), file('replacement.png'))
    if (change === 'navigation') {
      await user.click(toolLink('JSON'))
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
    }
    if (change === 'unmount') view.unmount()
    expect(revokeUrl.mock.calls).toEqual([['blob:generated-1'], ['blob:generated-2']])
    expect(screen.queryByRole('img', { name: 'Processed PNG thumbnail' })).toBeNull()
  })

  it('surfaces invalid worker output instead of creating a preview URL', async () => {
    const user = userEvent.setup()
    open()
    await user.upload(screen.getByLabelText('Open local file'), file())
    await user.click(screen.getByRole('button', { name: 'Re-encode image' }))
    const result = imageResult()
    act(() => lastWorker().finish({ ...result, blob: new Blob(['not an image'], { type: 'text/plain' }) }))
    expect(screen.getByRole('alert').textContent).toContain('invalid response')
    expect(document.activeElement).toBe(screen.getByRole('alert'))
    expect(createUrl).not.toHaveBeenCalled()
  })

  it('keeps filenames, bytes, results, and image options out of routes and persistence', async () => {
    const user = userEvent.setup()
    open()
    await user.upload(screen.getByLabelText('Open local file'), file())
    await user.click(screen.getByRole('button', { name: 'Re-encode image' }))
    act(() => lastWorker().finish())
    await user.click(screen.getByRole('button', { name: 'Add Image compress to favorites' }))
    const stored = window.localStorage.getItem(PREFERENCES_KEY)
    expect(JSON.parse(stored ?? '{}').favorites).toEqual(['image-compress'])
    expect(stored).not.toMatch(/synthetic-private|encoded-output|image\/png|quality|width|height/)
    expect(window.localStorage.length).toBe(1)
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#image-compress')
    await user.click(toolLink('JSON'))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(toolLink('Image compress'))
    await screen.findByRole('heading', { name: 'Image compress', level: 1 })
    expect(screen.queryByText('synthetic-private.png')).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
    fireEvent(screen.getByLabelText('Open local file'), new Event('cancel', { bubbles: true }))
    expect(screen.getByRole('alert').textContent).toMatch(/Select one local file/)
  })
})

describe('crop and rotate workspaces', () => {
  async function loadPreview(user: ReturnType<typeof userEvent.setup>, id = 'image-crop') {
    open(id)
    await user.upload(screen.getByLabelText('Open local file'), file())
    expect(createUrl).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Load image preview' }))
    const worker = lastWorker()
    expect(worker.request).toMatchObject({ tool: 'image-preview', file: expect.any(File) })
    act(() => worker.finish(sourcePreview()))
    expect(screen.getByRole('img', { name: 'Validated oriented source thumbnail' })).toBeTruthy()
    return worker
  }

  it('initializes an explicit full-frame rectangle only after the validated preview, then crops without resizing', async () => {
    const user = userEvent.setup()
    await loadPreview(user)
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Crop width (px)' }).value).toBe('4')
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Crop height (px)' }).value).toBe('2')
    expect(screen.getByText(/top-left \(0, 0\)/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Download PNG/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Crop image' }))
    expect(lastWorker().request).toMatchObject({
      tool: 'image-crop', rectangle: { x: 0, y: 0, width: 4, height: 2 }, format: 'source',
    })
    expect(createUrl).toHaveBeenCalledOnce()
    act(() => lastWorker().finish())
    expect(screen.getByRole('link', { name: 'Download PNG' }).getAttribute('download')).toBe('jellybox-image-crop.png')
    expect(createUrl).toHaveBeenCalledTimes(3)
  })

  it('maps an edge one-pixel selection and sends the exact source rectangle', async () => {
    const user = userEvent.setup()
    await loadPreview(user)
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Crop X (px)' }), { target: { value: '3' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Crop Y (px)' }), { target: { value: '1' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Crop width (px)' }), { target: { value: '1' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Crop height (px)' }), { target: { value: '1' } })
    expect(screen.getByText('Crop: 1 x 1 px at (3, 1).')).toBeTruthy()
    const selection = document.querySelector('.image-crop-selection')
    expect(selection?.getAttribute('viewBox')).toBe('0 0 4 2')
    expect(['x', 'y', 'width', 'height'].map((name) => selection?.querySelector('rect')?.getAttribute(name))).toEqual(['3', '1', '1', '1'])
    await user.click(screen.getByRole('button', { name: 'Crop image' }))
    expect(lastWorker().request).toMatchObject({ rectangle: { x: 3, y: 1, width: 1, height: 1 } })
    act(() => lastWorker().finish(imageResult(1, 1)))
    expect(screen.getByRole('img', { name: 'Processed PNG thumbnail' }).getAttribute('width')).toBe('1')
  })

  it.each([
    ['Crop width (px)', '0'],
    ['Crop width (px)', '5'],
    ['Crop X (px)', '4'],
    ['Crop Y (px)', '-1'],
    ['Crop height (px)', '1.5'],
    ['Crop width (px)', ''],
  ])('rejects invalid %s=%s without clamping, output, or a second worker', async (label, value) => {
    const user = userEvent.setup()
    await loadPreview(user)
    fireEvent.change(screen.getByRole('spinbutton', { name: label }), { target: { value } })
    expect(document.querySelector('.image-crop-selection')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Crop image' }))
    expect(screen.getByRole('alert').textContent).toMatch(/whole|positive|entirely/)
    expect(document.activeElement).toBe(screen.getByRole('alert'))
    expect(TestWorker.instances).toHaveLength(1)
    expect(createUrl).toHaveBeenCalledOnce()
    expect(screen.queryByRole('link', { name: /Download PNG/ })).toBeNull()
  })

  it.each([[90, 2, 4], [180, 4, 2], [270, 2, 4]])('shows and requests %s degrees clockwise at the actual non-square dimensions', async (degrees, width, height) => {
    const user = userEvent.setup()
    await loadPreview(user, 'image-rotate')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Clockwise rotation' }), String(degrees))
    expect(screen.getByText(`Rotated output: ${width} x ${height} px.`)).toBeTruthy()
    expect(screen.getAllByRole('option').some((option) => /flip|arbitrary/i.test(option.textContent ?? ''))).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Rotate image' }))
    expect(lastWorker().request).toMatchObject({ tool: 'image-rotate', degrees })
    act(() => lastWorker().finish(imageResult(width, height)))
    expect(screen.getByRole('link', { name: 'Download PNG' }).getAttribute('download')).toBe('jellybox-image-rotate.png')
  })

  it('cancels preview work and ignores queued preview replies after options or quick reselection', async () => {
    const user = userEvent.setup()
    open('image-crop')
    await user.upload(screen.getByLabelText('Open local file'), file())
    await user.click(screen.getByRole('button', { name: 'Load image preview' }))
    const old = lastWorker()
    const queued = old.onmessage
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(old.terminate).toHaveBeenCalledOnce()
    act(() => queued?.(new MessageEvent('message', { data: {
      id: old.request.id, tool: 'image-preview', kind: 'result', result: sourcePreview(),
    } })))
    expect(createUrl).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Load image preview' }))
    const options = lastWorker()
    act(() => {
      options.finish(sourcePreview())
      fireEvent.change(screen.getByRole('combobox', { name: 'Output format' }), { target: { value: 'webp' } })
    })
    expect(createUrl).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Load image preview' }))
    const selection = lastWorker()
    const late = selection.onmessage
    await user.upload(screen.getByLabelText('Open local file'), file('new-image.png'))
    act(() => late?.(new MessageEvent('message', { data: {
      id: selection.request.id, tool: 'image-preview', kind: 'result', result: sourcePreview(),
    } })))
    expect(selection.terminate).toHaveBeenCalledOnce()
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Crop image' }).disabled).toBe(true)
  })

  it('preserves the owned source on option changes while releasing only stale output URLs', async () => {
    const user = userEvent.setup()
    await loadPreview(user)
    await user.click(screen.getByRole('button', { name: 'Crop image' }))
    act(() => lastWorker().finish())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Output format' }), 'webp')
    expect(revokeUrl.mock.calls).toEqual([['blob:generated-2'], ['blob:generated-3']])
    expect(screen.queryByRole('img', { name: 'Processed PNG thumbnail' })).toBeNull()
    expect(screen.getByRole('img', { name: 'Validated oriented source thumbnail' })).toBeTruthy()
    await user.upload(screen.getByLabelText('Open local file'), file('next.png'))
    expect(revokeUrl.mock.calls).toEqual([['blob:generated-2'], ['blob:generated-3'], ['blob:generated-1']])
    expect(screen.queryByRole('img')).toBeNull()
  })

  it.each([
    ['JSON', 'a.tool-link[href="#json"]'],
    ['Browser workbench', 'a.rail-item[href="#home"]'],
    ['Browser workbench', 'a.topbar-home'],
  ])('does not publish a queued source preview when leaving for %s via %s in the same event', async (heading, selector) => {
    const user = userEvent.setup()
    open('image-rotate')
    await user.upload(screen.getByLabelText('Open local file'), file())
    await user.click(screen.getByRole('button', { name: 'Load image preview' }))
    toolLink('JSON')
    act(() => {
      lastWorker().finish(sourcePreview())
      fireEvent.click(document.querySelector<HTMLAnchorElement>(selector)!)
    })
    await screen.findByRole('heading', { name: heading, level: 1 })
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.queryByRole('img')).toBeNull()
  })

  it.each(['a.rail-item[href="#home"]', 'a.topbar-home'])('releases source and result URLs when leaving via %s', async (selector) => {
    const user = userEvent.setup()
    await loadPreview(user)
    await user.click(screen.getByRole('button', { name: 'Crop image' }))
    act(() => lastWorker().finish())
    expect(createUrl).toHaveBeenCalledTimes(3)
    await user.click(document.querySelector<HTMLAnchorElement>(selector)!)
    await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
    expect(revokeUrl.mock.calls.map(([url]) => url).sort()).toEqual(['blob:generated-1', 'blob:generated-2', 'blob:generated-3'])
    expect(screen.queryByRole('img')).toBeNull()
    await user.click(toolLink('Image crop'))
    await screen.findByRole('heading', { name: 'Image crop', level: 1 })
    expect(screen.queryByText('synthetic-private.png')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Crop image' }).disabled).toBe(true)
  })

  it.each([false, true])('retries a late-prevented preview publication only for its original input revision (changed=%s)', (changeOptions) => {
    vi.useFakeTimers()
    open('image-crop')
    fireEvent.change(screen.getByLabelText('Open local file'), { target: { files: [file()] } })
    fireEvent.click(screen.getByRole('button', { name: 'Load image preview' }))
    toolLink('JSON').addEventListener('click', () => {
      flushSync(() => lastWorker().finish(sourcePreview()))
      expect(createUrl).not.toHaveBeenCalled()
    }, { once: true })
    window.addEventListener('click', (event) => event.preventDefault(), { once: true })
    fireEvent.click(toolLink('JSON'))
    expect(createUrl).not.toHaveBeenCalled()
    if (changeOptions) fireEvent.change(screen.getByRole('combobox', { name: 'Output format' }), { target: { value: 'webp' } })
    act(() => vi.runOnlyPendingTimers())
    expect(window.location.hash).toBe('#image-crop')
    if (changeOptions) {
      expect(createUrl).not.toHaveBeenCalled()
      expect(screen.queryByRole('img')).toBeNull()
    } else {
      expect(createUrl).toHaveBeenCalledOnce()
      expect(screen.getByRole('img', { name: 'Validated oriented source thumbnail' })).toBeTruthy()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Crop image' }).disabled).toBe(false)
    }
  })

  it('surfaces a worker preview error without displaying or downloading raw file bytes', async () => {
    const user = userEvent.setup()
    open('image-crop')
    await user.upload(screen.getByLabelText('Open local file'), file())
    await user.click(screen.getByRole('button', { name: 'Load image preview' }))
    act(() => lastWorker().send({ kind: 'error', message: 'Animated PNG is not supported. Choose a static image.' }))
    expect(screen.getByRole('alert').textContent).toContain('Animated PNG')
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Crop image' }).disabled).toBe(true)
  })
})
