// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { WorkspaceNavigationProvider } from '../navigation'
import type { FileWorkerRequest } from '../files/protocol'
import { FILE_TASK_TIMEOUT_MS, useFileWorker } from '../files/useFileWorker'
import { PREFERENCES_KEY } from '../preferences'
import { ResultPanel } from './ResultPanel'
import { FileIntake } from './FileIntake'

class TestWorker {
  static instances: TestWorker[] = []
  static failure: 'construct' | 'post' | null = null
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  terminate = vi.fn()
  postMessage = vi.fn<(request: FileWorkerRequest) => void>(() => {
    if (TestWorker.failure === 'post') throw new DOMException('Cannot clone', 'DataCloneError')
  })

  constructor(readonly url: URL, readonly options: WorkerOptions) {
    if (TestWorker.failure === 'construct') throw new DOMException('Worker blocked', 'SecurityError')
    TestWorker.instances.push(this)
  }

  get request() {
    const request = this.postMessage.mock.lastCall?.[0]
    if (!request) throw new Error('No file worker request')
    return request
  }

  send(value: unknown) {
    this.onmessage?.(new MessageEvent('message', { data: value }))
  }

  finish(text = 'local-result') {
    this.send({ id: this.request.id, tool: this.request.tool, kind: 'result', result: { text, message: 'Processed in this browser.' } })
  }
}

function lastWorker() {
  const worker = TestWorker.instances.at(-1)
  if (!worker) throw new Error('No file worker was created')
  return worker
}

function binaryFile(name = 'private-file.bin') {
  return new File([new Uint8Array([0, 255, 128])], name, { type: 'application/octet-stream', lastModified: 0 })
}

function openFileTool(id = 'file-inspector') {
  window.history.replaceState(null, '', `/#${id}`)
  return render(<App />)
}

function toolLink(name: string) {
  screen.getByRole('navigation', { name: 'Tool suites' })
    .querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]').forEach((button) => fireEvent.click(button))
  return screen.getByRole<HTMLAnchorElement>('link', { name })
}

beforeEach(() => {
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('Worker', TestWorker)
  TestWorker.instances = []
  TestWorker.failure = null
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
  window.sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('dedicated file worker lifecycle', () => {
  it('uses a bundled module worker, reports actual stages, and terminates after success', () => {
    vi.useFakeTimers()
    const { result } = renderHook(useFileWorker)
    const file = binaryFile()
    act(() => result.current.run({ tool: 'file-checksum', file, algorithm: 'SHA-384' }))
    const worker = lastWorker()
    expect(worker.url.pathname).toContain('file.worker.ts')
    expect(worker.options.type).toBe('module')
    expect(worker.request).toMatchObject({ tool: 'file-checksum', file, algorithm: 'SHA-384' })
    expect(result.current.state).toEqual({ status: 'running', stage: 'starting' })
    act(() => worker.send({ id: worker.request.id, tool: 'file-checksum', kind: 'stage', stage: 'hashing' }))
    expect(result.current.state).toEqual({ status: 'running', stage: 'hashing' })
    act(() => worker.finish())
    expect(result.current.state).toMatchObject({ status: 'complete', result: { text: 'local-result' } })
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(worker.onmessage).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels work and ignores queued messages from cancelled and superseded workers', () => {
    const { result } = renderHook(useFileWorker)
    const operation = { tool: 'file-inspector', file: binaryFile() } as const
    act(() => result.current.run(operation))
    const old = lastWorker()
    const queuedMessage = old.onmessage
    act(() => result.current.cancel())
    expect(result.current.state.status).toBe('cancelled')
    expect(old.terminate).toHaveBeenCalledOnce()
    act(() => result.current.run(operation))
    const current = lastWorker()
    act(() => queuedMessage?.(new MessageEvent('message', {
      data: { id: old.request.id, tool: operation.tool, kind: 'result', result: { text: 'stale', message: 'stale' } },
    })))
    expect(result.current.state).toEqual({ status: 'running', stage: 'starting' })
    expect(current.terminate).not.toHaveBeenCalled()
    act(() => current.finish('current'))
    expect(result.current.state).toMatchObject({ status: 'complete', result: { text: 'current' } })
  })

  it('terminates on reset and unmount, clearing timeouts', () => {
    vi.useFakeTimers()
    const { result, unmount } = renderHook(useFileWorker)
    act(() => result.current.run({ tool: 'file-inspector', file: binaryFile() }))
    const old = lastWorker()
    act(() => result.current.reset())
    expect(old.terminate).toHaveBeenCalledOnce()
    expect(result.current.state.status).toBe('idle')
    act(() => result.current.run({ tool: 'file-inspector', file: binaryFile() }))
    const current = lastWorker()
    unmount()
    expect(current.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops a worker at the duration limit with an actionable error', () => {
    vi.useFakeTimers()
    const { result } = renderHook(useFileWorker)
    act(() => result.current.run({ tool: 'file-inspector', file: binaryFile() }))
    act(() => vi.advanceTimersByTime(FILE_TASK_TIMEOUT_MS))
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringContaining('30 seconds') })
    expect(lastWorker().terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['construct', 'post'] as const)('reports %s failures instead of leaving a busy task', (failure) => {
    TestWorker.failure = failure
    const { result } = renderHook(useFileWorker)
    act(() => result.current.run({ tool: 'file-inspector', file: binaryFile() }))
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringMatching(/current browser/) })
    if (failure === 'post') expect(lastWorker().terminate).toHaveBeenCalledOnce()
  })

  it.each(['error', 'messageerror', 'reported'] as const)('surfaces worker %s failures and releases the worker', (kind) => {
    const { result } = renderHook(useFileWorker)
    act(() => result.current.run({ tool: 'file-inspector', file: binaryFile() }))
    const worker = lastWorker()
    const event = new ErrorEvent('error', { cancelable: true, message: 'internal detail' })
    act(() => {
      if (kind === 'error') worker.onerror?.(event)
      else if (kind === 'messageerror') worker.onmessageerror?.()
      else worker.send({ id: worker.request.id, tool: 'file-inspector', kind: 'error', message: 'The file could not be read. Choose it again.' })
    })
    expect(result.current.state.status).toBe('error')
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(JSON.stringify(result.current.state)).not.toContain('internal detail')
    if (kind === 'error') expect(event.defaultPrevented).toBe(true)
  })

  it.each([
    null,
    { kind: 'stage', stage: 'hashing' },
    { kind: 'result', result: { text: 'x'.repeat(8193), message: 'too much output' } },
    { kind: 'result', result: { text: 'text', message: 3 } },
  ])('rejects invalid or oversized worker responses', (body) => {
    const { result } = renderHook(useFileWorker)
    act(() => result.current.run({ tool: 'file-inspector', file: binaryFile() }))
    const worker = lastWorker()
    act(() => worker.send(body && { id: worker.request.id, tool: 'file-inspector', ...body }))
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringContaining('invalid response') })
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
})

describe('file selection, workspace state and privacy', () => {
  it('keeps drag feedback while moving within intake and clears it on leave or drop', () => {
    const select = vi.fn()
    render(<FileIntake file={null} invalid={false} select={select} reject={vi.fn()} />)
    const zone = screen.getByRole('group', { name: 'Local file intake' })
    const transfer = { dropEffect: 'none', items: [], files: [binaryFile()] }
    fireEvent.dragOver(zone, { dataTransfer: transfer })
    expect(zone.classList.contains('drag-over')).toBe(true)
    expect(transfer.dropEffect).toBe('copy')
    expect(select).not.toHaveBeenCalled()
    const internalLeave = new Event('dragleave', { bubbles: true })
    Object.defineProperty(internalLeave, 'relatedTarget', { value: screen.getByRole('button', { name: 'Open file' }) })
    fireEvent(zone, internalLeave)
    expect(zone.classList.contains('drag-over')).toBe(true)
    fireEvent.dragLeave(zone)
    expect(zone.classList.contains('drag-over')).toBe(false)
    fireEvent.dragOver(zone, { dataTransfer: transfer })
    fireEvent.drop(zone, { dataTransfer: transfer })
    expect(zone.classList.contains('drag-over')).toBe(false)
    expect(select).toHaveBeenCalledExactlyOnceWith(transfer.files)
  })

  it('allows a picker filter and type hint without changing the shared file byte limit', () => {
    const select = vi.fn()
    const props = { file: null, invalid: false, select, reject: vi.fn() }
    const { rerender } = render(<FileIntake {...props} />)
    expect(screen.getByLabelText('Open local file').hasAttribute('accept')).toBe(false)
    expect(screen.getByText(/Any file type, no folders/)).toBeTruthy()
    rerender(<FileIntake {...props} accept="image/png,image/jpeg,image/webp" typeHint="Static PNG, JPEG, or WebP only." />)
    expect(screen.getByLabelText('Open local file').getAttribute('accept')).toBe('image/png,image/jpeg,image/webp')
    expect(screen.getByText(/16,777,216 bytes.*Static PNG, JPEG, or WebP only/)).toBeTruthy()
    fireEvent.drop(screen.getByRole('group', { name: 'Local file intake' }), { dataTransfer: { items: [], files: [binaryFile()] } })
    expect(select).toHaveBeenCalledWith([expect.objectContaining({ name: 'private-file.bin' })])
  })

  it('accepts a file, displays its name/size, and permits selecting the same file again', async () => {
    const user = userEvent.setup()
    openFileTool()
    const file = binaryFile()
    const input = screen.getByLabelText<HTMLInputElement>('Open local file')
    expect(screen.getByRole('button', { name: 'Inspect file' }).hasAttribute('disabled')).toBe(true)
    await user.upload(input, file)
    expect(screen.getByText(file.name)).toBeTruthy()
    expect(screen.getByText('3 bytes')).toBeTruthy()
    expect(input.value).toBe('')
    await user.click(screen.getByRole('button', { name: 'Inspect file' }))
    act(() => lastWorker().finish())
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' }).value).toBe('local-result')
    await user.upload(input, file)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByText(file.name)).toBeTruthy()
  })

  it('supports scoped file paste and drop but leaves text paste elsewhere alone', async () => {
    const user = userEvent.setup()
    openFileTool()
    const zone = screen.getByRole('group', { name: 'Local file intake' })
    fireEvent.paste(zone, { clipboardData: { items: [], files: [binaryFile('pasted.bin')] } })
    expect(screen.getByText('pasted.bin')).toBeTruthy()
    await user.click(screen.getByRole('searchbox', { name: 'Find a tool' }))
    await user.paste('ordinary text paste')
    expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('ordinary text paste')
    expect(screen.getByText('pasted.bin')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.drop(zone, { dataTransfer: { items: [], files: [binaryFile('dropped.bin')] } })
    expect(screen.getByText('dropped.bin')).toBeTruthy()
    expect(screen.queryByText('pasted.bin')).toBeNull()
  })

  it('rejects multiple files and folders without keeping the previous selection or enumerating folders', async () => {
    const user = userEvent.setup()
    openFileTool()
    await user.upload(screen.getByLabelText('Open local file'), binaryFile())
    const zone = screen.getByRole('group', { name: 'Local file intake' })
    fireEvent.drop(zone, { dataTransfer: { items: [], files: [binaryFile(), binaryFile('second.bin')] } })
    expect(screen.getByRole('alert').textContent).toMatch(/one local file|single file/i)
    expect(screen.queryByText('private-file.bin')).toBeNull()
    fireEvent.drop(zone, { dataTransfer: { items: [{ kind: 'file', webkitGetAsEntry: () => ({ isDirectory: true }) }], files: [] } })
    expect(screen.getByRole('alert').textContent).toContain('Folders are not supported')
    fireEvent.paste(zone, { clipboardData: {
      items: [{ kind: 'file', webkitGetAsEntry: () => ({ isDirectory: true }) }],
      files: [new File([], 'pasted-folder')],
    } })
    expect(screen.getByRole('alert').textContent).toContain('Folders are not supported')
    expect(screen.queryByText('pasted-folder')).toBeNull()
    expect(screen.getByText(/No file selected/)).toBeTruthy()
  })

  it('clears work when selection changes or the file chooser returns no file', async () => {
    const user = userEvent.setup()
    openFileTool()
    const input = screen.getByLabelText('Open local file')
    await user.upload(input, binaryFile())
    await user.click(screen.getByRole('button', { name: 'Inspect file' }))
    const old = lastWorker()
    await user.upload(input, binaryFile('replacement.bin'))
    expect(old.terminate).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    expect(screen.getByText('replacement.bin')).toBeTruthy()
    fireEvent(input, new Event('cancel', { bubbles: true }))
    expect(screen.getByRole('alert').textContent).toMatch(/select|choose|open/i)
    expect(screen.queryByText('replacement.bin')).toBeNull()
  })

  it('shows stages without fabricated percentages and allows cancellation and algorithm changes', async () => {
    const user = userEvent.setup()
    openFileTool('file-checksum')
    await user.upload(screen.getByLabelText('Open local file'), binaryFile())
    await user.click(screen.getByRole('button', { name: 'Calculate checksum' }))
    const old = lastWorker()
    act(() => old.send({ id: old.request.id, tool: 'file-checksum', kind: 'stage', stage: 'hashing' }))
    expect(screen.getByText('Calculating checksum with Web Crypto...')).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(old.terminate).toHaveBeenCalledOnce()
    expect(screen.getByText(/Cancelled. The worker has stopped/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Calculate checksum' }))
    const current = lastWorker()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Algorithm' }), 'SHA-512')
    expect(current.terminate).toHaveBeenCalledOnce()
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByText('private-file.bin')).toBeTruthy()
  })

  it('keeps file metadata/results out of storage and routes, and discards them on navigation', async () => {
    const user = userEvent.setup()
    openFileTool()
    await user.upload(screen.getByLabelText('Open local file'), binaryFile())
    await user.click(screen.getByRole('button', { name: 'Inspect file' }))
    act(() => lastWorker().finish('private-result-4739'))
    await user.click(screen.getByRole('button', { name: 'Add File inspector to favorites' }))
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}').favorites).toEqual(['file-inspector'])
    expect(window.localStorage.length).toBe(1)
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toMatch(/private-file|private-result|octet-stream/)
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#file-inspector')
    await user.click(toolLink('JSON'))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(toolLink('File inspector'))
    await screen.findByRole('heading', { name: 'File inspector', level: 1 })
    expect(screen.queryByText('private-file.bin')).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByText(/No file selected/)).toBeTruthy()
  })

  it('terminates the active worker when navigating to another tool', async () => {
    const user = userEvent.setup()
    openFileTool()
    await user.upload(screen.getByLabelText('Open local file'), binaryFile())
    await user.click(screen.getByRole('button', { name: 'Inspect file' }))
    const worker = lastWorker()
    await user.click(toolLink('JSON'))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(worker.onmessage).toBeNull()
  })

  it.each(['workers', 'crypto', 'insecure'] as const)('explains unavailable %s capabilities and disables processing', (capability) => {
    if (capability === 'workers') vi.stubGlobal('Worker', undefined)
    if (capability === 'crypto') vi.stubGlobal('crypto', undefined)
    if (capability === 'insecure') vi.stubGlobal('isSecureContext', false)
    openFileTool('file-checksum')
    expect(screen.getByRole('alert').textContent).toMatch(/current browser|HTTPS or localhost/)
    expect(document.activeElement).toBe(screen.getByRole('alert'))
    expect(screen.getByRole('button', { name: 'Calculate checksum' }).hasAttribute('disabled')).toBe(true)
  })
})

describe('shared local result actions', () => {
  it('releases download URLs when the result changes or the panel unmounts', async () => {
    const user = userEvent.setup()
    const create = vi.fn().mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second')
    const revoke = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = create
      static revokeObjectURL = revoke
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const props = { busy: false, glyph: '#f', placeholder: 'Choose a file', downloadName: 'jellybox-file-checksum.txt' }
    const { rerender, unmount } = render(<ResultPanel {...props} result={{ text: 'local-result', message: 'Done' }} />, { wrapper: WorkspaceNavigationProvider })
    await user.click(screen.getByRole('button', { name: 'Download' }))
    expect(create).toHaveBeenCalledOnce()
    expect(revoke).not.toHaveBeenCalled()
    rerender(<ResultPanel {...props} result={null} />)
    expect(revoke).toHaveBeenCalledWith('blob:first')
    expect(screen.queryByText(/Download requested/)).toBeNull()
    rerender(<ResultPanel {...props} result={{ text: 'another result', message: 'Done' }} />)
    await user.click(screen.getByRole('button', { name: 'Download' }))
    unmount()
    expect(revoke).toHaveBeenCalledWith('blob:second')
  })

  it('ignores a clipboard completion for a cleared result', async () => {
    const user = userEvent.setup()
    let finish: (() => void) | undefined
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    const props = { busy: false, glyph: '#f', placeholder: 'Choose a file', downloadName: 'jellybox-file-checksum.txt' }
    const { rerender } = render(<ResultPanel {...props} result={{ text: 'old result', message: 'Done' }} />, { wrapper: WorkspaceNavigationProvider })
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    rerender(<ResultPanel {...props} result={null} />)
    await act(async () => finish?.())
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
  })
})
