// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import type { ImageResult } from '../images/core'
import type { ImageWorkerRequest } from '../images/protocol'
import { PREFERENCES_KEY } from '../preferences'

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
  finish(result = imageResult()) { this.send({ kind: 'result', result }) }
}

function lastWorker() {
  const worker = TestWorker.instances.at(-1)
  if (!worker) throw new Error('No image worker')
  return worker
}

function imageResult(): ImageResult {
  const blob = new Blob(['encoded-output-png'], { type: 'image/png' })
  return {
    source: { format: 'png', width: 4, height: 2, bytes: 3, orientation: 1 },
    output: { format: 'png', width: 4, height: 2, bytes: blob.size },
    blob,
    preview: { blob, width: 4, height: 2 },
  }
}

function file(name = 'synthetic-private.png') {
  return new File([new Uint8Array([0, 1, 2])], name, { type: 'image/png' })
}

function open(id = 'image-compress') {
  window.history.replaceState(null, '', `/#${id}`)
  return render(<App />)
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
  vi.unstubAllGlobals()
})

describe('image workspaces and local results', () => {
  it.each([
    ['image-resize', 'Image resize', 'Resize image'],
    ['image-convert', 'Image convert', 'Convert image'],
    ['image-compress', 'Image compress', 'Re-encode image'],
  ])('routes %s separately from text tools and never previews a raw selected file', async (id, name, action) => {
    const user = userEvent.setup()
    open(id)
    expect(screen.getByRole('heading', { name, level: 1 })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Images', level: 2 })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'JSON' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'File inspector' })).toBeTruthy()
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
      await user.click(screen.getByRole('link', { name: 'JSON' }))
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
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'Image compress' }))
    await screen.findByRole('heading', { name: 'Image compress', level: 1 })
    expect(screen.queryByText('synthetic-private.png')).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
    fireEvent(screen.getByLabelText('Open local file'), new Event('cancel', { bubbles: true }))
    expect(screen.getByRole('alert').textContent).toMatch(/Select one local file/)
  })
})
