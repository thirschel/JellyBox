// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import { LOCAL_TASK_TIMEOUT_MS } from '../workers/useLocalWorker'
import { ArchiveFilesIntake } from './ArchiveFilesIntake'
import type { ArchiveListing, ArchiveResult } from './model'
import { isArchiveWorkerResponse } from './protocol'
import type { ArchiveWorkerRequest } from './protocol'
import { useArchiveWorker } from './useArchiveWorker'

const race = vi.hoisted(() => ({
  replace: false, navigate: '', cancelNavigation: false, replaceOnCancel: false, locationEvent: '',
}))
vi.mock('../components/FileIntake', async (importOriginal) => {
  const original = await importOriginal<typeof import('../components/FileIntake')>()
  const { useLayoutEffect } = await import('react')
  return {
    FileIntake(props: Parameters<typeof original.FileIntake>[0]) {
      useLayoutEffect(() => {
        if (race.replace) {
          race.replace = false
          props.select([new File(['replacement'], 'replacement.zip')])
        }
        if (race.navigate) {
          const selector = race.navigate
          race.navigate = ''
          if (race.cancelNavigation) {
            race.cancelNavigation = false
            window.addEventListener('click', (event) => {
              event.preventDefault()
              if (race.replaceOnCancel) {
                race.replaceOnCancel = false
                props.select([new File(['replacement'], 'replacement.zip')])
              }
            }, { once: true })
          }
          document.querySelector<HTMLAnchorElement>(selector)?.click()
        }
        if (race.locationEvent) {
          const type = race.locationEvent
          race.locationEvent = ''
          window.history.replaceState(null, '', '/#json')
          window.dispatchEvent(new Event(type))
        }
      })
      return <original.FileIntake {...props} />
    },
  }
})

class TestWorker {
  static instances: TestWorker[] = []
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  terminate = vi.fn()
  postMessage = vi.fn<(request: ArchiveWorkerRequest) => void>()

  constructor(readonly url: URL, readonly options: WorkerOptions) { TestWorker.instances.push(this) }
  get request() {
    const request = this.postMessage.mock.lastCall?.[0]
    if (!request) throw new Error('No archive worker request')
    return request
  }
  send(body: unknown) { this.onmessage?.(new MessageEvent('message', { data: body })) }
  finish(result: ArchiveResult) { this.send({ id: this.request.id, tool: this.request.tool, kind: 'result', result }) }
}

function lastWorker() {
  const worker = TestWorker.instances.at(-1)
  if (!worker) throw new Error('No archive worker')
  return worker
}

function listing(): ArchiveListing {
  return {
    page: 0, totalEntries: 4, files: 3, directories: 1, declaredBytes: 16 * 1024 * 1024 + 8,
    entries: [
      { index: 0, name: 'nested/', directory: true, bytes: 0, compressedBytes: 0, method: 0 },
      { index: 1, name: 'nested/private-entry-4739.html', directory: false, bytes: 7, compressedBytes: 9, method: 8 },
      { index: 2, name: 'too-big', directory: false, bytes: 16 * 1024 * 1024 + 1, compressedBytes: 10, method: 8 },
      { index: 3, name: 'empty', directory: false, bytes: 0, compressedBytes: 0, method: 0 },
    ],
  }
}

function created(): ArchiveResult {
  return { kind: 'created', filename: 'jellybox.zip', files: 2, sourceBytes: 3, blob: new Blob(['z'.repeat(30)], { type: 'application/zip' }) }
}
function extracted(entryIndex = 1): ArchiveResult {
  return {
    kind: 'extracted', listing: listing(), entryIndex,
    filename: entryIndex === 3 ? 'empty' : 'private-entry-4739.html',
    blob: new Blob(entryIndex === 3 ? [] : ['<svg />'], { type: 'application/octet-stream' }),
  }
}

function open(id: 'zip-create' | 'zip-extract') {
  window.history.replaceState(null, '', `/#${id}`)
  return render(<App />)
}

function toolLink(name: string) {
  screen.getByRole('navigation', { name: 'Tool suites' })
    .querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]').forEach((button) => fireEvent.click(button))
  return screen.getByRole<HTMLAnchorElement>('link', { name })
}

async function showListing(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(screen.getByLabelText('Open local file'), new File(['zip'], 'private-archive-4739.zip'))
  await user.click(screen.getByRole('button', { name: 'Inspect ZIP' }))
  act(() => lastWorker().finish({ kind: 'listing', listing: listing() }))
}

const createUrl = vi.fn<(blob: Blob) => string>(() => 'blob:archive-owned')
const revokeUrl = vi.fn()
const anchorClick = vi.fn()
beforeEach(() => {
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('Worker', TestWorker)
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createUrl
    static revokeObjectURL = revokeUrl
  })
  TestWorker.instances = []
  race.replace = false
  race.navigate = ''
  race.cancelNavigation = false
  race.replaceOnCancel = false
  race.locationEvent = ''
  createUrl.mockClear()
  revokeUrl.mockClear()
  anchorClick.mockClear()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    if (this.download) anchorClick(this.download)
    else fireEvent.click(this)
  })
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('archive worker contracts', () => {
  it('uses the shared module-worker lifecycle and does not extend its deadline on progress', () => {
    vi.useFakeTimers()
    const { result } = renderHook(useArchiveWorker)
    act(() => result.current.run({ tool: 'zip-create', files: [new File(['a'], 'a')] }))
    const worker = lastWorker()
    expect(worker.url.pathname).toContain('archive.worker.ts')
    expect(worker.options).toEqual({ type: 'module', name: 'jellybox-zip' })
    act(() => vi.advanceTimersByTime(LOCAL_TASK_TIMEOUT_MS - 1))
    act(() => worker.send({ id: worker.request.id, tool: 'zip-create', kind: 'stage', stage: 'compressing' }))
    expect(result.current.state.status).toBe('running')
    act(() => vi.advanceTimersByTime(1))
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringContaining('30 seconds') })
  })

  it('rejects invalid response shape, unsafe entry paths, mismatched sizes and wrong output MIME', () => {
    const response = (result: unknown) => ({ id: 1, tool: 'zip-extract', kind: 'result', result })
    expect(isArchiveWorkerResponse(response({ kind: 'listing', listing: listing() }))).toBe(true)
    const unsafe = listing()
    unsafe.entries[1]!.name = '../unsafe'
    expect(isArchiveWorkerResponse(response({ kind: 'listing', listing: unsafe }))).toBe(false)
    expect(isArchiveWorkerResponse(response({ ...extracted(), filename: 'other' }))).toBe(false)
    expect(isArchiveWorkerResponse(response({ ...extracted(), blob: new Blob(['1234567'], { type: 'text/html' }) }))).toBe(false)
    expect(isArchiveWorkerResponse(response({ ...extracted(), blob: new Blob(['wrong'], { type: 'application/octet-stream' }) }))).toBe(false)
    expect(isArchiveWorkerResponse({ id: 1, tool: 'zip-extract', kind: 'stage', stage: {} })).toBe(false)
  })

  it('rejects listing summaries that disagree with page counts or declared bytes', () => {
    const response = (value: ArchiveListing) => ({ id: 1, tool: 'zip-extract', kind: 'result', result: { kind: 'listing', listing: value } })
    expect(isArchiveWorkerResponse(response({ ...listing(), files: 2, directories: 2 }))).toBe(false)
    expect(isArchiveWorkerResponse(response({ ...listing(), files: 4, directories: 0 }))).toBe(false)
    expect(isArchiveWorkerResponse(response({ ...listing(), declaredBytes: listing().declaredBytes - 1 }))).toBe(false)
    expect(isArchiveWorkerResponse(response({ ...listing(), declaredBytes: listing().declaredBytes + 1 }))).toBe(false)
  })
})

describe('ZIP creator workspace', () => {
  it('clears drag feedback on leave and rejected drops without selecting partial files', () => {
    const select = vi.fn()
    const reject = vi.fn()
    render(<ArchiveFilesIntake files={[]} invalid={false} select={select} reject={reject} />)
    const zone = screen.getByRole('group', { name: 'Local ZIP source files' })
    const transfer = { dropEffect: 'none', files: [new File([], 'unidentified')], items: [] }
    fireEvent.dragOver(zone, { dataTransfer: transfer })
    expect(zone.classList.contains('drag-over')).toBe(true)
    expect(select).not.toHaveBeenCalled()
    fireEvent.dragLeave(zone)
    expect(zone.classList.contains('drag-over')).toBe(false)
    fireEvent.dragOver(zone, { dataTransfer: transfer })
    fireEvent.drop(zone, { dataTransfer: transfer })
    expect(zone.classList.contains('drag-over')).toBe(false)
    expect(reject).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('not folders'))
    expect(select).not.toHaveBeenCalled()
  })

  it('retains the 20 incumbent IDs and adds both archive routes without weakening single-file intake', async () => {
    const user = userEvent.setup()
    open('zip-create')
    const links = screen.getAllByRole('link', { hidden: true }).map((link) => link.getAttribute('href'))
    expect(links).toEqual(expect.arrayContaining([
      '#json', '#base64', '#url', '#counts', '#case', '#cleanup', '#uuid', '#password', '#hash',
      '#timestamp', '#qr', '#units', '#jwt', '#yaml', '#csv', '#file-inspector', '#file-checksum',
      '#image-resize', '#image-convert', '#image-compress', '#zip-create', '#zip-extract',
    ]))
    expect(screen.getByLabelText<HTMLInputElement>('Open local ZIP source files').multiple).toBe(true)
    await user.click(toolLink('ZIP extractor'))
    await screen.findByRole('heading', { name: 'ZIP extractor', level: 1 })
    expect(screen.getByLabelText<HTMLInputElement>('Open local file').multiple).toBe(false)
  })

  it('selects multiple exact files without reading bytes on the main thread; downloads only on explicit action and revokes on change', async () => {
    const user = userEvent.setup()
    const files = [new File(['abc'], 'private-4739.bin'), new File([], '\u732b.empty')]
    const reads = files.map((file) => vi.spyOn(file, 'slice'))
    open('zip-create')
    await user.upload(screen.getByLabelText('Open local ZIP source files'), files)
    expect(screen.getByText('2 selected files')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Create ZIP' }))
    const worker = lastWorker()
    expect(worker.request).toMatchObject({ tool: 'zip-create', files })
    act(() => worker.finish(created()))
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.getByText(/All selected files are included/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Download ZIP' }))
    expect(createUrl).toHaveBeenCalledOnce()
    expect(anchorClick).toHaveBeenCalledWith('jellybox.zip')
    expect(reads.every((read) => read.mock.calls.length === 0)).toBe(true)
    await user.upload(screen.getByLabelText('Open local ZIP source files'), files)
    expect(revokeUrl).toHaveBeenCalledWith('blob:archive-owned')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download ZIP' }).disabled).toBe(true)
  })

  it('rejects unsafe/duplicate selections and folder drops without keeping a partial selection', async () => {
    const user = userEvent.setup()
    open('zip-create')
    await user.upload(screen.getByLabelText('Open local ZIP source files'), [new File([], 'a'), new File([], 'A')])
    expect(screen.getByRole('alert').textContent).toContain('colliding')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Create ZIP' }).disabled).toBe(true)
    fireEvent.drop(screen.getByRole('group', { name: 'Local ZIP source files' }), {
      dataTransfer: { files: [], items: [{ kind: 'file', webkitGetAsEntry: () => ({ isDirectory: true, isFile: false }) }] },
    })
    expect(screen.getByRole('alert').textContent).toContain('not folders')
    expect(TestWorker.instances).toHaveLength(0)
    expect(document.activeElement).toBe(screen.getByRole('alert'))
  })

  it('supports explicit file drops, clears cancelled choosers, and cancels in-flight creation', async () => {
    const user = userEvent.setup()
    open('zip-create')
    const file = new File([], 'empty')
    fireEvent.drop(screen.getByRole('group', { name: 'Local ZIP source files' }), {
      dataTransfer: { files: [file], items: [{ kind: 'file', webkitGetAsEntry: () => ({ isFile: true }) }] },
    })
    await user.click(screen.getByRole('button', { name: 'Create ZIP' }))
    const worker = lastWorker()
    const queued = worker.onmessage
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(screen.getByText(/Cancelled. The worker stopped/)).toBeTruthy()
    act(() => queued?.(new MessageEvent('message', { data: { id: worker.request.id, tool: 'zip-create', kind: 'result', result: created() } })))
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download ZIP' }).disabled).toBe(true)
    fireEvent(screen.getByLabelText('Open local ZIP source files'), new Event('cancel', { bubbles: true }))
    expect(screen.queryByText('1 selected file')).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('1 and 50')
  })

  it('rejects ambiguous drops when item metadata cannot identify every listed file', () => {
    open('zip-create')
    fireEvent.drop(screen.getByRole('group', { name: 'Local ZIP source files' }), {
      dataTransfer: { files: [new File([], 'unidentified')], items: [] },
    })
    expect(screen.getByRole('alert').textContent).toContain('not folders')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Create ZIP' }).disabled).toBe(true)
    expect(TestWorker.instances).toHaveLength(0)
  })

  it('preserves a completed ZIP for modified, nonprimary, and new-tab tool clicks', async () => {
    const user = userEvent.setup()
    open('zip-create')
    await user.upload(screen.getByLabelText('Open local ZIP source files'), [new File(['abc'], 'a'), new File([], 'empty')])
    await user.click(screen.getByRole('button', { name: 'Create ZIP' }))
    act(() => lastWorker().finish(created()))
    const otherTool = toolLink('JSON')
    for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      otherTool.addEventListener('click', (event) => event.preventDefault(), { once: true })
      fireEvent.click(otherTool, modifiers)
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download ZIP' }).disabled).toBe(false)
      expect(window.location.hash).toBe('#zip-create')
    }
    otherTool.target = '_blank'
    otherTool.addEventListener('click', (event) => event.preventDefault(), { once: true })
    fireEvent.click(otherTool)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download ZIP' }).disabled).toBe(false)
    expect(window.location.hash).toBe('#zip-create')
  })
})

describe('selective ZIP extraction and stale-export guards', () => {
  it('inspects without downloading or rendering entry content and disables directories/oversized entries', async () => {
    const user = userEvent.setup()
    open('zip-extract')
    await showListing(user)
    expect(screen.getByText(/Showing 1-4 of 4 entries/)).toBeTruthy()
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'nested/' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'too-big' }).disabled).toBe(true)
    expect(screen.getByRole('table').querySelector('script, img, a, svg')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Extract and download' }).disabled).toBe(true)
    await user.click(screen.getByRole('radio', { name: 'nested/private-entry-4739.html' }))
    expect(TestWorker.instances).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Extract and download' }))
    expect(lastWorker().request).toMatchObject({ tool: 'zip-extract', action: 'extract', page: 0, entryIndex: 1 })
    act(() => lastWorker().finish(extracted()))
    expect(createUrl).toHaveBeenCalledOnce()
    expect(createUrl.mock.lastCall?.[0].type).toBe('application/octet-stream')
    expect(anchorClick).toHaveBeenCalledWith('private-entry-4739.html')
    expect(screen.getByText(/Size and CRC-32 verified/)).toBeTruthy()
    expect(screen.getByRole('table').querySelector('script, img, a, svg')).toBeNull()
  })

  it('supports empty-file downloads and releases completed URLs on navigation', async () => {
    const user = userEvent.setup()
    open('zip-extract')
    await showListing(user)
    await user.click(screen.getByRole('radio', { name: 'empty' }))
    await user.click(screen.getByRole('button', { name: 'Extract and download' }))
    act(() => lastWorker().finish(extracted(3)))
    expect(createUrl.mock.lastCall?.[0].size).toBe(0)
    await user.click(toolLink('JSON'))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect(revokeUrl).toHaveBeenCalledWith('blob:archive-owned')
  })

  it('cancels extraction immediately on entry change and ignores queued replies', async () => {
    const user = userEvent.setup()
    open('zip-extract')
    await showListing(user)
    await user.click(screen.getByRole('radio', { name: 'nested/private-entry-4739.html' }))
    await user.click(screen.getByRole('button', { name: 'Extract and download' }))
    const old = lastWorker()
    const queued = old.onmessage
    await user.click(screen.getByRole('radio', { name: 'empty' }))
    expect(old.terminate).toHaveBeenCalledOnce()
    act(() => queued?.(new MessageEvent('message', { data: { id: old.request.id, tool: 'zip-extract', kind: 'result', result: extracted() } })))
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'empty' }).checked).toBe(true)
  })

  it.each([
    ['replace', ''],
    ['navigate', 'a.tool-link[href="#json"]'],
    ['navigate', 'a.rail-item[href="#home"]'],
    ['navigate', 'a.topbar-home'],
  ] as const)('blocks completed extraction before its queued effect when a layout effect triggers %s %s', async (kind, selector) => {
    const user = userEvent.setup()
    open('zip-extract')
    await showListing(user)
    await user.click(screen.getByRole('radio', { name: 'nested/private-entry-4739.html' }))
    await user.click(screen.getByRole('button', { name: 'Extract and download' }))
    if (kind === 'replace') race.replace = true
    else race.navigate = selector
    act(() => lastWorker().finish(extracted()))
    expect(createUrl).not.toHaveBeenCalled()
    expect(anchorClick).not.toHaveBeenCalled()
    expect(screen.queryByText(/Size and CRC-32 verified/)).toBeNull()
    if (kind === 'replace') expect(screen.getByText('replacement.zip')).toBeTruthy()
    else await screen.findByRole('heading', { name: selector.includes('#json') ? 'JSON' : 'Browser workbench', level: 1 })
  })

  it.each([false, true])('retries a queued extraction after late preventDefault without reviving changed inputs (replacement: %s)', async (replace) => {
    const user = userEvent.setup()
    open('zip-extract')
    await showListing(user)
    await user.click(screen.getByRole('radio', { name: 'nested/private-entry-4739.html' }))
    await user.click(screen.getByRole('button', { name: 'Extract and download' }))
    race.navigate = 'a.tool-link[href="#json"]'
    race.cancelNavigation = true
    race.replaceOnCancel = replace
    act(() => lastWorker().finish(extracted()))
    expect(createUrl).not.toHaveBeenCalled()
    if (replace) {
      expect(screen.getByText('replacement.zip')).toBeTruthy()
      await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 0)) })
      expect(createUrl).not.toHaveBeenCalled()
      expect(screen.queryByRole('table')).toBeNull()
    } else {
      await waitFor(() => expect(createUrl).toHaveBeenCalledOnce())
      expect(anchorClick).toHaveBeenCalledExactlyOnceWith('private-entry-4739.html')
      expect(screen.getByText('private-archive-4739.zip')).toBeTruthy()
      expect(screen.getByText(/Size and CRC-32 verified/)).toBeTruthy()
      expect(screen.getByRole('table')).toBeTruthy()
    }
    expect(window.location.hash).toBe('#zip-extract')
    expect(screen.getByRole('heading', { name: 'ZIP extractor', level: 1 })).toBeTruthy()
  })

  it.each(['hashchange', 'popstate'])('blocks a queued extraction when %s changes the route in a layout effect', async (type) => {
    const user = userEvent.setup()
    open('zip-extract')
    await showListing(user)
    await user.click(screen.getByRole('radio', { name: 'empty' }))
    await user.click(screen.getByRole('button', { name: 'Extract and download' }))
    race.locationEvent = type
    act(() => lastWorker().finish(extracted(3)))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect(createUrl).not.toHaveBeenCalled()
    expect(anchorClick).not.toHaveBeenCalled()
  })

  it('shows worker failures, keeps stored entries selectable without a native decoder, and never downloads a mismatched action', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('DecompressionStream', undefined)
    open('zip-extract')
    await showListing(user)
    await user.click(screen.getByRole('radio', { name: 'empty' }))
    await user.click(screen.getByRole('button', { name: 'Extract and download' }))
    act(() => lastWorker().finish({ kind: 'listing', listing: listing() }))
    expect(screen.getByRole('alert').textContent).toContain('wrong action or entry')
    expect(createUrl).not.toHaveBeenCalled()
    await showListing(user)
    await user.click(screen.getByRole('radio', { name: 'empty' }))
    await user.click(screen.getByRole('button', { name: 'Extract and download' }))
    act(() => lastWorker().send({ id: lastWorker().request.id, tool: 'zip-extract', kind: 'error', message: 'ZIP CRC-32 verification failed. Choose an undamaged archive.' }))
    expect(screen.getByRole('alert').textContent).toContain('CRC-32')
    expect(createUrl).not.toHaveBeenCalled()
  })

  it.each(['path', 'size'] as const)('rejects an extraction whose %s changes at the same selected index and clears stale metadata', async (change) => {
    const user = userEvent.setup()
    open('zip-extract')
    await showListing(user)
    await user.click(screen.getByRole('radio', { name: 'nested/private-entry-4739.html' }))
    await user.click(screen.getByRole('button', { name: 'Extract and download' }))
    const reply = extracted()
    if (reply.kind !== 'extracted') throw new Error('Expected extraction fixture')
    if (change === 'path') {
      reply.listing.entries[1]!.name = 'nested/different.html'
      reply.filename = 'different.html'
    } else {
      reply.listing.entries[1]!.bytes = 8
      reply.listing.declaredBytes += 1
      reply.blob = new Blob(['12345678'], { type: 'application/octet-stream' })
    }
    expect(isArchiveWorkerResponse({ id: 1, tool: 'zip-extract', kind: 'result', result: reply })).toBe(true)
    act(() => lastWorker().finish(reply))
    expect(screen.getByRole('alert').textContent).toContain('wrong action or entry')
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('re-inspects pages and clears stale selection when showing entries 101-200', async () => {
    const user = userEvent.setup()
    open('zip-extract')
    await user.upload(screen.getByLabelText('Open local file'), new File(['zip'], 'a.zip'))
    await user.click(screen.getByRole('button', { name: 'Inspect ZIP' }))
    const page = (number: number): ArchiveListing => ({
      page: number, totalEntries: 200, files: 200, directories: 0, declaredBytes: 0,
      entries: Array.from({ length: 100 }, (_, i) => ({ index: number * 100 + i, name: `file-${number * 100 + i}`, directory: false, bytes: 0, compressedBytes: 0, method: 0 })),
    })
    act(() => lastWorker().finish({ kind: 'listing', listing: page(0) }))
    await user.click(screen.getByRole('radio', { name: 'file-0' }))
    await user.click(screen.getByRole('button', { name: 'Next entries' }))
    expect(lastWorker().request).toMatchObject({ action: 'inspect', page: 1 })
    act(() => lastWorker().finish({ kind: 'listing', listing: page(1) }))
    expect(screen.getByText(/Showing 101-200 of 200 entries/)).toBeTruthy()
    expect(screen.queryByRole('radio', { name: 'file-0' })).toBeNull()
    expect(screen.getByRole('radio', { name: 'file-199' })).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Extract and download' }).disabled).toBe(true)
  })

  it('keeps archive filenames, paths, selections and bytes out of storage/URLs and clears them after leaving', async () => {
    const user = userEvent.setup()
    open('zip-extract')
    await showListing(user)
    await user.click(screen.getByRole('radio', { name: 'nested/private-entry-4739.html' }))
    await user.click(screen.getByRole('button', { name: 'Add ZIP extractor to favorites' }))
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    expect(saved).not.toMatch(/private|nested|html|4739/)
    expect(JSON.parse(saved ?? '{}').favorites).toEqual(['zip-extract'])
    expect(window.localStorage.length).toBe(1)
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#zip-extract')
    await user.click(toolLink('JSON'))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(toolLink('ZIP extractor'))
    await screen.findByRole('heading', { name: 'ZIP extractor', level: 1 })
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText('private-archive-4739.zip')).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
  })
})
