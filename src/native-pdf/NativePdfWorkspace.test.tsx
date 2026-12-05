// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NATIVE_LIMITS, PDF_POLICY, validateActualPages } from '../../shared/native-pdf'
import type { NativeJobDescriptor, NativeJobStatus, PdfOperation } from '../../shared/native-pdf'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import { WorkspaceNavigationProvider } from '../navigation'
import { NativePdfWorkspace } from './NativePdfWorkspace'
import * as nativeWorkspace from './NativePdfWorkspace'
import type { NativeCleanupNotice } from './useNativePdfJob'
import { NATIVE_PDF_TOOLS } from './catalog'

const nativeFetch = vi.fn<typeof fetch>()
const createUrl = vi.fn<(blob: Blob) => string>()
const revokeUrl = vi.fn()
const pdf = '%PDF-1.7\nsynthetic result\n'
const resultBytes = new TextEncoder().encode(pdf).length
const id = 'a'.repeat(32)
const slot = 'b'.repeat(32)
const reportCleanup = vi.fn()

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
}
function staging(operation: PdfOperation = 'extract', jobId = id): NativeJobStatus {
  return { id: jobId, operation, state: 'staging', stage: 'uploading', deadlineAt: Date.now() + 30_000 }
}
function completed(operation: PdfOperation = 'extract', jobId = id): NativeJobStatus {
  return {
    ...staging(operation, jobId), state: 'complete', stage: 'checking-output', expiresAt: Date.now() + 300_000,
    result: { bytes: resultBytes, pages: 1, inputPages: [1], engineVersion: '12.2.0', policy: PDF_POLICY },
  }
}
function created(operation: PdfOperation = 'extract', bytes = source().size) {
  return json({ job: staging(operation), slots: [{ id: slot, bytes }], limits: NATIVE_LIMITS }, 201)
}
function pdfReply() {
  return new Response(pdf, { headers: {
    'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="jellybox.pdf"', 'Content-Length': String(resultBytes),
  } })
}
function source(name = 'private-source.pdf', content = '%PDF-source', type = 'application/pdf') {
  return new File([content], name, { type })
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((finish) => { resolve = finish })
  return { promise, resolve }
}
function open(operation: PdfOperation = 'extract', app = false) {
  window.history.replaceState(null, '', `/#pdf-${operation}`)
  if (app) return render(<App />)
  const tool = NATIVE_PDF_TOOLS.find((item) => item.operation === operation)!
  return render(<NativePdfWorkspace tool={tool} reportCleanup={reportCleanup} />, { wrapper: WorkspaceNavigationProvider })
}
function choose(files = [source()], merge = false) {
  fireEvent.change(screen.getByLabelText(merge ? 'Open local PDFs for merge' : 'Open local file'), { target: { files } })
}
function pages(text = '1') {
  fireEvent.change(screen.getByRole('textbox', { name: /1-based/ }), { target: { value: text } })
}
function consent() { return screen.getByRole<HTMLInputElement>('checkbox', { name: /I consent to upload/ }) }
function process() {
  fireEvent.click(consent())
  fireEvent.click(screen.getByRole('button', { name: /(?:Merge PDFs|Extract pages|Reorder pages) on server/ }))
}
async function ready() { await screen.findByText(/Ready for an explicit download only/) }
function requests(method: string, suffix?: string) {
  return nativeFetch.mock.calls.filter(([url, init]) => (init?.method ?? 'GET') === method && (!suffix || String(url).endsWith(suffix)))
}

function navigationLink(selector = 'a.tool-link[href="#json"]') {
  screen.getByRole('navigation', { name: 'Tool suites' })
    .querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]').forEach((button) => fireEvent.click(button))
  const link = document.querySelector<HTMLAnchorElement>(selector)
  if (!link) throw new Error(`Missing navigation link: ${selector}`)
  return link
}

const leavingRoutes = [
  { name: 'JSON', selector: 'a.tool-link[href="#json"]', heading: 'JSON' },
  { name: 'Home rail', selector: 'a.rail-item[href="#home"]', heading: 'Browser workbench' },
  { name: 'top-bar Home', selector: 'a.topbar-home', heading: 'Browser workbench' },
] as const

function installServer(operation: PdfOperation = 'extract', { cleanupFailures = 0, queued = false } = {}) {
  const descriptors: NativeJobDescriptor[] = []
  const jobs = new Map<string, { descriptor: NativeJobDescriptor; status: NativeJobStatus }>()
  nativeFetch.mockImplementation(async (url, init) => {
    const path = String(url)
    const method = init?.method ?? 'GET'
    if (path === '/api/native/v1/jobs' && method === 'POST') {
      const descriptor = JSON.parse(String(init?.body)) as NativeJobDescriptor
      descriptors.push(descriptor)
      const jobId = descriptors.length.toString(16).padStart(32, '0')
      const status = staging(descriptor.operation, jobId)
      jobs.set(jobId, { descriptor, status })
      return json({ job: status, slots: descriptor.inputs.map((input, index) => ({ id: (index + 10).toString(16).padStart(32, '0'), bytes: input.bytes })), limits: NATIVE_LIMITS }, 201)
    }
    const match = /\/jobs\/([a-f0-9]{32})(.*)$/.exec(path)
    if (!match) throw new Error('Unexpected non-native request in test')
    const jobId = match[1]!
    const job = jobs.get(jobId)
    if (method === 'DELETE') {
      if (cleanupFailures-- > 0) return json({ error: { code: 'cleanup_failed', message: 'Cleanup failed.' } }, 503)
      return json({ ...staging(job?.descriptor.operation ?? operation, jobId), state: 'cancelled', error: { code: 'cancelled', message: 'Cancelled' }, cleanupConfirmed: true })
    }
    if (!job) throw new Error('Unknown test job')
    if (method === 'PUT') return json(job.status)
    if (path.endsWith('/result')) return pdfReply()
    const inputPages = job.descriptor.operation === 'merge'
      ? job.descriptor.inputs.map(() => 1) : [Math.max(...job.descriptor.pages!)]
    let outputPages: number
    try { outputPages = validateActualPages(job.descriptor, inputPages) }
    catch { return json({ error: { code: 'invalid_pages', message: 'Invalid pages.' } }, 422) }
    const complete: NativeJobStatus = {
      ...job.status, state: 'complete', stage: 'checking-output', expiresAt: Date.now() + 300_000,
      result: { bytes: resultBytes, pages: outputPages, inputPages, engineVersion: '12.2.0', policy: PDF_POLICY },
    }
    if (method === 'POST' && path.endsWith('/run')) return json(queued ? { ...job.status, state: 'queued', stage: 'queued' } : complete, 202)
    return json(complete)
  })
  return descriptors
}

beforeEach(() => {
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('fetch', nativeFetch)
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createUrl
    static revokeObjectURL = revokeUrl
  })
  nativeFetch.mockReset()
  createUrl.mockReset().mockImplementation(() => `blob:native-result-${createUrl.mock.calls.length}`)
  revokeUrl.mockClear()
  reportCleanup.mockReset()
  const originalClick = HTMLAnchorElement.prototype.click
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    if (!this.download) originalClick.call(this)
  })
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})
afterEach(async () => {
  await act(async () => { cleanup() })
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('consented native PDF workspaces', () => {
  it.each([
    ['http://192.168.1.125:5174', true],
    ['https://jellybox.home.arpa', false],
    ['http://localhost:8080', false],
  ] as const)('discloses unencrypted network uploads at %s only when applicable', (address, warn) => {
    vi.stubGlobal('location', new URL(address))
    open()
    const warning = screen.queryByText('This connection is not encrypted.')
    expect(Boolean(warning)).toBe(warn)
    expect(consent().getAttribute('aria-describedby')).toBe(warn ? 'native-http-warning' : null)
    expect(nativeFetch).not.toHaveBeenCalled()
  })

  it('does not contact the server on mount, selection, page edits, or checking consent', () => {
    installServer()
    open('extract', true)
    choose([source('not-a-filename-hint.bin', 'not validated until server processing', 'application/octet-stream')])
    pages('5,1-3')
    expect(consent().checked).toBe(false)
    fireEvent.click(consent())
    expect(consent().checked).toBe(true)
    expect(nativeFetch).not.toHaveBeenCalled()
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText(/document-level Info\/XMP/)).toBeTruthy()
    expect(screen.getByText(/This is not sanitization/)).toBeTruthy()
    expect(screen.getByText(/Deletion is not secure erasure/)).toBeTruthy()
    pages('2,1')
    expect(consent().checked).toBe(false)
    fireEvent.click(consent())
    choose([source('replacement.pdf')])
    expect(consent().checked).toBe(false)
    expect(nativeFetch).not.toHaveBeenCalled()
    expect(window.sessionStorage.length).toBe(0)
    expect(Object.keys(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY)!))).toEqual(['theme', 'favorites', 'recentTools', 'explicitRunButton'])
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY)!).recentTools).toEqual([{ id: 'pdf-extract', lastUsed: expect.any(Number) }])
  })

  it('merges the visible accessible order, resetting consent on moves, removals, and replacement', async () => {
    const descriptors = installServer('merge')
    open('merge')
    const first = source('first.pdf', '%PDF-first')
    const second = source('second.pdf', '%PDF-second-source')
    const third = source('third.pdf', '%PDF-third-source-long')
    choose([first, second, third], true)
    fireEvent.click(consent())
    fireEvent.click(screen.getByRole('button', { name: 'Move PDF 3 up' }))
    expect(consent().checked).toBe(false)
    expect(within(screen.getByRole('list', { name: 'PDF merge order' })).getAllByRole('listitem').map((item) => item.querySelector('bdi')?.textContent)).toEqual(['first.pdf', 'third.pdf', 'second.pdf'])
    fireEvent.click(consent())
    fireEvent.click(screen.getByRole('button', { name: 'Remove PDF 1' }))
    expect(consent().checked).toBe(false)
    expect(nativeFetch).not.toHaveBeenCalled()
    process()
    await ready()
    expect(screen.queryByText(/not uploaded/i)).toBeNull()
    expect(descriptors).toEqual([{ operation: 'merge', inputs: [{ bytes: third.size }, { bytes: second.size }] }])
    expect(requests('PUT').map(([, init]) => init?.body)).toEqual([third, second])
    expect(requests('GET', '/result')).toHaveLength(0)
    expect(consent().checked).toBe(false)
    fireEvent.click(consent())
    choose([second, first], true)
    expect(consent().checked).toBe(false)
    expect(screen.queryByText(/Ready for an explicit download only/)).toBeNull()
    await waitFor(() => expect(requests('DELETE')).toHaveLength(1))
  })

  it('sends ordered extraction ranges as one immutable job, never sending filenames or manually setting Content-Length', async () => {
    const descriptors = installServer()
    open()
    const file = source('secret-name-that-must-stay-local.pdf')
    choose([file])
    pages('5,1-3')
    process()
    await ready()
    expect(descriptors).toEqual([{ operation: 'extract', inputs: [{ bytes: file.size }], pages: [5, 1, 2, 3] }])
    expect(requests('PUT')[0]?.[1]).toMatchObject({ body: file, credentials: 'omit', cache: 'no-store', redirect: 'error' })
    for (const [url, init] of nativeFetch.mock.calls) {
      expect(String(url)).not.toContain(file.name)
      expect(JSON.stringify(init?.headers)).not.toContain(file.name)
      expect(init?.headers).not.toHaveProperty('Content-Length')
      expect(init?.headers).toHaveProperty('X-Jellybox-Native', '1')
      if (typeof init?.body === 'string') expect(init.body).not.toContain(file.name)
    }
    expect(requests('POST', '/run')[0]?.[1]?.body).toBeUndefined()
    expect(createUrl).not.toHaveBeenCalled()
  })

  it.each([
    ['extract', '1-3,3'],
    ['extract', '4-2'],
    ['extract', '0,1'],
    ['reorder', '1-3'],
    ['reorder', '2,1,2'],
  ] as const)('rejects invalid %s plan %s locally and consumes consent without any upload', (operation, text) => {
    installServer(operation)
    open(operation)
    choose()
    pages(text)
    process()
    expect(screen.getByRole('alert').textContent).toContain('1-based')
    expect(consent().checked).toBe(false)
    expect(nativeFetch).not.toHaveBeenCalled()
  })

  it('submits an explicit page permutation and leaves actual source-count admission to the server', async () => {
    const descriptors = installServer('reorder')
    open('reorder')
    choose()
    pages('3,1,2')
    process()
    await ready()
    expect(descriptors[0]?.pages).toEqual([3, 1, 2])
    pages('3,1')
    process()
    await waitFor(() => expect(screen.getByRole('alert').getAttribute('data-error-code')).toBe('invalid_pages'))
    expect(descriptors[1]?.pages).toEqual([3, 1])
    expect(consent().checked).toBe(false)
    expect(screen.queryByText(/Ready for an explicit download only/)).toBeNull()
    expect(createUrl).not.toHaveBeenCalled()
  })

  it('requires fresh consent and a new memory-only capability for every processing attempt', async () => {
    installServer()
    open('extract', true)
    choose()
    pages()
    process()
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Extract pages on server' }))
    expect(requests('POST', '/jobs')).toHaveLength(1)
    process()
    await ready()
    const creates = requests('POST', '/jobs')
    expect(creates).toHaveLength(2)
    const tokens = creates.map(([, init]) => new Headers(init?.headers).get('Authorization')!)
    expect(tokens.every((value) => /^Bearer [A-Za-z0-9_-]{43}$/.test(value))).toBe(true)
    expect(tokens[0] === tokens[1]).toBe(false)
    expect(nativeFetch.mock.calls.every(([url]) => !tokens.some((value) => String(url).includes(value.slice(7))))).toBe(true)
    expect(tokens.some((value) => JSON.stringify(window.localStorage).includes(value.slice(7)))).toBe(false)
    expect(window.sessionStorage.length).toBe(0)
    expect(requests('DELETE')).toHaveLength(1)
    expect(consent().checked).toBe(false)
  })

  it.each(['options', 'clear', 'cancel', 'unmount'] as const)('aborts pending creation synchronously on %s and cleans a late orphan without uploading it', async (action) => {
    installServer()
    const pending = deferred<Response>()
    nativeFetch.mockImplementationOnce(() => pending.promise)
    const view = open()
    choose()
    pages()
    process()
    await waitFor(() => expect(requests('POST', '/jobs')).toHaveLength(1))
    const originalSignal = requests('POST', '/jobs')[0]![1]!.signal!
    if (action === 'options') pages('2')
    else if (action === 'clear') fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    else if (action === 'cancel') fireEvent.click(screen.getByRole('button', { name: 'Cancel job' }))
    else view.unmount()
    expect(originalSignal.aborted).toBe(true)
    expect(reportCleanup).toHaveBeenCalledWith(expect.objectContaining({ state: 'unconfirmed' }))
    await act(async () => pending.resolve(created()))
    await waitFor(() => expect(requests('DELETE')).toHaveLength(1))
    expect(reportCleanup).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'confirmed' }))
    expect(requests('PUT')).toHaveLength(0)
    expect(requests('POST', '/run')).toHaveLength(0)
    expect(createUrl).not.toHaveBeenCalled()
  })

  it('discards a late poll after input invalidation and names the actual queue stage', async () => {
    installServer('extract', { queued: true })
    const pending = deferred<Response>()
    const handler = nativeFetch.getMockImplementation()!
    nativeFetch.mockImplementation((url, init) => {
      if ((init?.method ?? 'GET') === 'GET') return pending.promise
      return handler(url, init)
    })
    open()
    choose()
    pages()
    process()
    await screen.findByText('Queued for the native PDF process…')
    await waitFor(() => expect(requests('GET')).toHaveLength(1))
    const pollSignal = requests('GET')[0]![1]!.signal!
    pages('2')
    expect(pollSignal.aborted).toBe(true)
    await act(async () => pending.resolve(json(completed('extract', '1'.padStart(32, '0')))))
    expect(screen.queryByText(/Ready for an explicit download only/)).toBeNull()
    expect(screen.getByText('No server PDF yet')).toBeTruthy()
    expect(createUrl).not.toHaveBeenCalled()
  })

  it.each(leavingRoutes.flatMap((route) => [false, true].map((prevented) => ({ ...route, prevented }))))('guards a result fetched inside a $name navigation click (prevented: $prevented)', async ({ selector, heading, prevented }) => {
    const user = userEvent.setup()
    installServer()
    const pending = deferred<Response>()
    const handler = nativeFetch.getMockImplementation()!
    nativeFetch.mockImplementation((url, init) => String(url).endsWith('/result') ? pending.promise : handler(url, init))
    open('extract', true)
    choose()
    pages()
    process()
    await ready()
    await user.click(screen.getByRole('button', { name: 'Download PDF' }))
    expect(createUrl).not.toHaveBeenCalled()
    const link = navigationLink(selector)
    link.addEventListener('click', () => pending.resolve(pdfReply()), { once: true })
    if (prevented) window.addEventListener('click', (event) => event.preventDefault(), { once: true })
    fireEvent.click(link)
    if (prevented) {
      await waitFor(() => expect(createUrl).toHaveBeenCalledOnce())
      expect(screen.getByRole('heading', { name: 'PDF extract', level: 1 })).toBeTruthy()
      expect((createUrl.mock.calls[0]![0] as unknown as NodeBlob).size).toBe(resultBytes)
      fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
      expect(revokeUrl).toHaveBeenCalledWith('blob:native-result-1')
    } else {
      await screen.findByRole('heading', { name: heading, level: 1 })
      expect(createUrl).not.toHaveBeenCalled()
      expect(requests('GET', '/result')[0]![1]!.signal!.aborted).toBe(true)
      await waitFor(() => expect(requests('DELETE')).toHaveLength(1))
    }
  })

  it('does not retry a queued download publication for changed options after navigation is prevented', async () => {
    installServer()
    const pending = deferred<Response>()
    const handler = nativeFetch.getMockImplementation()!
    nativeFetch.mockImplementation((url, init) => String(url).endsWith('/result') ? pending.promise : handler(url, init))
    open('extract', true)
    choose()
    pages()
    process()
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
    const link = navigationLink()
    link.addEventListener('click', () => { pending.resolve(pdfReply()); pages('2') }, { once: true })
    window.addEventListener('click', (event) => event.preventDefault(), { once: true })
    fireEvent.click(link)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'PDF extract', level: 1 })).toBeTruthy()
    expect(screen.queryByText(/Ready for an explicit download only/)).toBeNull()
    expect(consent().checked).toBe(false)
  })

  it.each(leavingRoutes)('keeps cleanup failures visible after leaving via $name and permits an authenticated retry', async ({ selector, heading }) => {
    const user = userEvent.setup()
    installServer('extract', { cleanupFailures: 1 })
    open('extract', true)
    choose()
    pages()
    process()
    await ready()
    await user.click(navigationLink(selector))
    await screen.findByRole('heading', { name: heading, level: 1 })
    const notice = await screen.findByRole('alert', { name: 'Native PDF cleanup' })
    expect(notice.textContent).toContain('unconfirmed')
    expect(notice.textContent).not.toContain('private-source.pdf')
    const token = new Headers(requests('POST', '/jobs')[0]![1]!.headers).get('Authorization')!
    expect(notice.textContent?.includes(token.slice(7))).toBe(false)
    await user.click(within(notice).getByRole('button', { name: 'Retry cleanup' }))
    await waitFor(() => expect(screen.queryByRole('alert', { name: 'Native PDF cleanup' })).toBeNull())
    expect(requests('DELETE')).toHaveLength(2)
    expect(requests('DELETE').every(([, init]) => new Headers(init?.headers).get('Authorization') === token)).toBe(true)
    expect(requests('DELETE').every(([, init]) => init?.signal !== requests('POST', '/jobs')[0]?.[1]?.signal)).toBe(true)
  })

  it('keeps an invalid PDF download inert and allows an explicit retry of the same consented job', async () => {
    installServer()
    const handler = nativeFetch.getMockImplementation()!
    let downloads = 0
    nativeFetch.mockImplementation((url, init) => {
      if (String(url).endsWith('/result') && downloads++ === 0) {
        return Promise.resolve(new Response('x'.repeat(resultBytes), { headers: {
          'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment', 'Content-Length': String(resultBytes),
        } }))
      }
      return handler(url, init)
    })
    open()
    choose()
    pages()
    process()
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(screen.getByRole('alert').getAttribute('data-error-code')).toBe('invalid_response'))
    expect(createUrl).not.toHaveBeenCalled()
    expect(consent().checked).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(createUrl).toHaveBeenCalledOnce())
    expect(requests('POST', '/jobs')).toHaveLength(1)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('discards an expired result without claiming deletion, and bounds a cleanup request that never answers', async () => {
    vi.useFakeTimers()
    installServer()
    const handler = nativeFetch.getMockImplementation()!
    nativeFetch.mockImplementation((url, init) => init?.method === 'DELETE' ? new Promise(() => {}) : handler(url, init))
    open()
    choose()
    pages()
    process()
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText(/Ready for an explicit download only/)).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(300_001) })
    const error = screen.getByRole('alert')
    expect(error.getAttribute('data-error-code')).toBe('expired')
    expect(error.textContent).not.toContain('were removed')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download PDF' }).disabled).toBe(true)
    expect(reportCleanup).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'pending' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(5001) })
    expect(requests('DELETE')[0]![1]!.signal!.aborted).toBe(true)
    expect(reportCleanup).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'unconfirmed', retry: expect.any(Function) }))
    expect(requests('GET', '/result')).toHaveLength(0)
  })

  it('shows malformed replies as recoverable failures, cleans known IDs, and never fetches a result automatically', async () => {
    installServer()
    nativeFetch.mockResolvedValueOnce(json({ job: staging(), slots: [{ id: slot, bytes: 1 }], limits: NATIVE_LIMITS }, 201))
    open()
    choose()
    pages()
    process()
    await waitFor(() => expect(screen.getByRole('alert').getAttribute('data-error-code')).toBe('invalid_response'))
    expect(document.activeElement).toBe(screen.getByRole('alert'))
    expect(consent().checked).toBe(false)
    expect(requests('PUT')).toHaveLength(0)
    expect(requests('GET', '/result')).toHaveLength(0)
    await waitFor(() => expect(requests('DELETE')).toHaveLength(1))
  })

  it.each([false, true])('keeps failed-create cleanup uncertainty visible after leaving (late rejection: %s)', async (late) => {
    const user = userEvent.setup()
    installServer()
    const response = deferred<Response>()
    nativeFetch.mockImplementationOnce(() => response.promise)
    open('extract', true)
    choose()
    pages()
    process()
    await waitFor(() => expect(requests('POST', '/jobs')).toHaveLength(1))
    if (late) {
      await user.click(within(screen.getByRole('navigation', { name: 'Tool suites' })).getByRole('button', { name: 'Data & formats' }))
      await user.click(screen.getByRole('link', { name: 'JSON' }))
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
    }
    await act(async () => {
      response.resolve(json({ error: { code: 'cleanup_failed', message: 'Synthetic unconfirmed rollback.' } }, 503))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    if (!late) {
      await waitFor(() => expect(screen.getByRole('alert', { name: 'Native PDF cleanup' })).toBeTruthy())
      await user.click(within(screen.getByRole('navigation', { name: 'Tool suites' })).getByRole('button', { name: 'Data & formats' }))
      await user.click(screen.getByRole('link', { name: 'JSON' }))
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
    }
    expect(screen.getByRole('alert', { name: 'Native PDF cleanup' }).textContent).toMatch(/unconfirmed/i)
    expect(requests('PUT')).toHaveLength(0)
    expect(requests('DELETE')).toHaveLength(0)
  })

  it('does not submit another processing attempt while a consented result download is pending', async () => {
    installServer()
    const fallback = nativeFetch.getMockImplementation()!
    const response = deferred<Response>()
    nativeFetch.mockImplementation((url, init) => String(url).endsWith('/result') ? response.promise : fallback(url, init))
    open()
    choose()
    pages()
    process()
    await ready()
    fireEvent.click(consent())
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(requests('GET', '/result')).toHaveLength(1))
    const downloading = requests('GET', '/result')[0]![1]!.signal!
    try {
      fireEvent.submit(screen.getByRole('button', { name: 'Extract pages on server' }).closest('form')!)
      expect(downloading.aborted).toBe(false)
      expect(requests('POST', '/jobs')).toHaveLength(1)
    } finally { await act(async () => response.resolve(pdfReply())) }
  })

  it.each(['pending', 'unconfirmed'] as const)('keeps bounded %s cleanup notices distinct when old entries are displaced', async (state) => {
    let report!: (notice: NativeCleanupNotice) => void
    vi.spyOn(nativeWorkspace, 'NativePdfWorkspace').mockImplementation((props) => {
      report = props.reportCleanup
      return <></>
    })
    open('merge', true)
    await act(async () => {
      for (let index = 0; index < 9; index += 1) report({ key: `overflow-${index}`, state })
      for (let index = state === 'pending' ? 0 : 1; index < 9; index += 1) {
        report({ key: `overflow-${index}`, state: 'confirmed' })
      }
    })
    if (state === 'pending') expect(screen.queryByRole('alert', { name: 'Native PDF cleanup' })).toBeNull()
    else expect(screen.getByRole('alert', { name: 'Native PDF cleanup' }).textContent).toMatch(/unconfirmed/i)
  })

  it('enforces the absolute local deadline even when creation has not answered', async () => {
    vi.useFakeTimers()
    installServer()
    nativeFetch.mockImplementationOnce(() => new Promise(() => {}))
    open()
    choose()
    pages()
    process()
    await act(async () => { await vi.advanceTimersByTimeAsync(30_001) })
    expect(requests('POST', '/jobs')[0]![1]!.signal!.aborted).toBe(true)
    expect(screen.getByRole('alert').getAttribute('data-error-code')).toBe('timeout')
    expect(consent().checked).toBe(false)
    expect(reportCleanup).toHaveBeenCalledWith(expect.objectContaining({ state: 'unconfirmed' }))
    expect(requests('PUT')).toHaveLength(0)
  })
})
