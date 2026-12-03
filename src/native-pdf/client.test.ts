import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NATIVE_LIMITS, PDF_POLICY } from '../../shared/native-pdf'
import type { NativeJobDescriptor, NativeJobStatus } from '../../shared/native-pdf'
import { PdfClientError, createPdfJob, deletePdfJob, fetchPdfResult, pollPdfJob } from './client'

const id = 'a'.repeat(32)
const slot = 'b'.repeat(32)
const token = 'synthetic-capability-for-client-tests'
const descriptor: NativeJobDescriptor = { operation: 'reorder', inputs: [{ bytes: 16 }], pages: [3, 1, 2] }
const nativeFetch = vi.fn<typeof fetch>()
const signal = () => new AbortController().signal
const pdf = new TextEncoder().encode('%PDF-1.7\nsynthetic\n')

function job(overrides: Partial<NativeJobStatus> = {}): NativeJobStatus {
  return { id, operation: 'reorder', state: 'staging', stage: 'uploading', deadlineAt: Date.now() + 30_000, ...overrides }
}
function complete(overrides: Partial<NativeJobStatus> = {}): NativeJobStatus {
  return job({
    state: 'complete', stage: 'checking-output', expiresAt: Date.now() + 300_000,
    result: { bytes: pdf.length, pages: 3, inputPages: [3], engineVersion: '12.2.0', policy: PDF_POLICY },
    ...overrides,
  })
}
function json(value: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}
function result(headers: Record<string, string> = {}, body: BodyInit = pdf, status = 200) {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="jellybox.pdf"', 'Content-Length': String(pdf.length), ...headers },
  })
}

beforeEach(() => {
  nativeFetch.mockReset()
  vi.stubGlobal('fetch', nativeFetch)
})
afterEach(() => vi.unstubAllGlobals())

describe('bounded authenticated native PDF client', () => {
  it('identifies a late creation for cleanup even when its reply is malformed or the original action was aborted', async () => {
    const known = vi.fn()
    let finish!: (response: Response) => void
    nativeFetch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const controller = new AbortController()
    const created = createPdfJob(descriptor, token, controller.signal, known)
    controller.abort()
    finish(json({ job: job(), slots: [{ id: slot, bytes: 15 }], limits: NATIVE_LIMITS }, 201))
    await expect(created).rejects.toMatchObject({ code: 'invalid_response' })
    expect(known).toHaveBeenCalledWith(id)
    const [url, init] = nativeFetch.mock.calls[0]!
    expect(url).toBe('/api/native/v1/jobs')
    expect(init).toMatchObject({ credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal })
    expect(init?.headers).toMatchObject({ Authorization: `Bearer ${token}`, 'X-Jellybox-Native': '1', 'Content-Type': 'application/json' })
    expect(JSON.parse(String(init?.body))).toEqual(descriptor)
  })

  it.each([
    ['cleanup_failed', 503, false],
    ['native_unavailable', 503, false],
    ['capacity', 503, true],
    ['invalid_descriptor', 400, true],
  ] as const)('does not equate an ambiguous %s create failure with confirmed cleanup', async (code, responseStatus, rejected) => {
    nativeFetch.mockResolvedValueOnce(json({ error: { code, message: 'Synthetic rejection.' } }, responseStatus))
    await expect(createPdfJob(descriptor, token, signal(), vi.fn())).rejects.toMatchObject({ code, creationRejected: rejected })
  })

  it('salvages a valid late ID but does not resolve an already-aborted creation', async () => {
    let finish!: (response: Response) => void
    const known = vi.fn()
    nativeFetch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const controller = new AbortController()
    const creating = createPdfJob(descriptor, token, controller.signal, known)
    const rejected = expect(creating).rejects.toMatchObject({ code: 'cancelled' })
    controller.abort()
    finish(json({ job: job(), slots: [{ id: slot, bytes: 16 }], limits: NATIVE_LIMITS }, 201))
    await rejected
    expect(known).toHaveBeenCalledWith(id)
  })

  it.each([
    ['wrong job', () => complete({ id: 'c'.repeat(32) })],
    ['wrong operation', () => complete({ operation: 'extract' })],
    ['wrong source count', () => complete({ result: { ...complete().result!, inputPages: [2, 1] } })],
    ['partial reorder', () => complete({ result: { ...complete().result!, pages: 3, inputPages: [4] } })],
    ['wrong output count', () => complete({ result: { ...complete().result!, pages: 2 } })],
    ['missing expiry', () => complete({ expiresAt: undefined })],
    ['oversized result', () => complete({ result: { ...complete().result!, bytes: NATIVE_LIMITS.outputBytes + 1 } })],
    ['already-deleted result', () => complete({ cleanupConfirmed: true })],
    ['untyped failure', () => job({ state: 'failed' })],
  ])('rejects a %s status instead of exposing a result', async (_name, value) => {
    nativeFetch.mockResolvedValueOnce(json(value()))
    await expect(pollPdfJob(id, descriptor, token, signal())).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('uses the typed error code, not server-supplied diagnostic content', async () => {
    nativeFetch.mockResolvedValueOnce(json({ error: { code: 'input_warning', message: 'untrusted filename or raw engine diagnostic' } }, 422))
    await expect(pollPdfJob(id, descriptor, token, signal())).rejects.toMatchObject({
      code: 'input_warning', message: expect.stringContaining('warnings or repairs'),
    })
  })

  it.each([false, true])('bounds JSON with or without a declared length (declared: %s)', async (declared) => {
    const cancel = vi.fn()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(NATIVE_LIMITS.descriptorBytes + 1)) },
      cancel,
    })
    nativeFetch.mockResolvedValueOnce(new Response(stream, {
      headers: { 'Content-Type': 'application/json', ...(declared ? { 'Content-Length': String(NATIVE_LIMITS.descriptorBytes + 1) } : {}) },
    }))
    await expect(pollPdfJob(id, descriptor, token, signal())).rejects.toMatchObject({ code: 'invalid_response' })
    expect(cancel).toHaveBeenCalled()
  })

  it.each<{ name: string; headers: Record<string, string>; status?: number }>([
    { name: 'HTML type', headers: { 'Content-Type': 'text/html' } },
    { name: 'inline disposition', headers: { 'Content-Disposition': 'inline; filename="jellybox.pdf"' } },
    { name: 'missing disposition', headers: { 'Content-Disposition': '' } },
    { name: 'zero length', headers: { 'Content-Length': '0' } },
    { name: 'missing length', headers: { 'Content-Length': '' } },
    { name: 'oversized length', headers: { 'Content-Length': String(NATIVE_LIMITS.outputBytes + 1) } },
    { name: 'different length', headers: { 'Content-Length': String(pdf.length + 1) } },
    { name: 'range body', headers: { 'Content-Range': `bytes 0-${pdf.length - 1}/${pdf.length}` }, status: 206 },
    { name: 'encoded body', headers: { 'Content-Encoding': 'gzip' } },
  ])('rejects $name before consuming the download stream', async ({ headers, status: responseStatus }) => {
    const cancel = vi.fn()
    nativeFetch.mockResolvedValueOnce(result(headers, new ReadableStream({ cancel }), responseStatus))
    await expect(fetchPdfResult(id, pdf.length, token, signal())).rejects.toMatchObject({ code: 'invalid_response' })
    expect(cancel).toHaveBeenCalledOnce()
  })

  it.each([
    ['short', pdf.slice(0, -1)],
    ['long', new Uint8Array([...pdf, 0])],
    ['not PDF', new TextEncoder().encode('not a PDF'.padEnd(pdf.length, ' '))],
  ])('rejects an actually %s body despite plausible PDF headers', async (_name, body) => {
    nativeFetch.mockResolvedValueOnce(result({}, body))
    await expect(fetchPdfResult(id, pdf.length, token, signal())).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('authenticates and verifies exact streamed bytes, including a split PDF signature', async () => {
    nativeFetch.mockResolvedValueOnce(result({}, new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(pdf.slice(0, 2))
        controller.enqueue(pdf.slice(2))
        controller.close()
      },
    })))
    expect(await fetchPdfResult(id, pdf.length, token, signal())).toEqual(pdf)
    const [url, init] = nativeFetch.mock.calls[0]!
    expect(url).toBe(`/api/native/v1/jobs/${id}/result`)
    expect(String(url)).not.toContain(token)
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error' })
    expect(init?.headers).toMatchObject({ Authorization: `Bearer ${token}`, 'X-Jellybox-Native': '1' })
  })

  it('cancels a pending streamed read when its action is invalidated', async () => {
    const cancel = vi.fn()
    nativeFetch.mockResolvedValueOnce(result({}, new ReadableStream<Uint8Array>({ cancel })))
    const controller = new AbortController()
    const reading = fetchPdfResult(id, pdf.length, token, controller.signal)
    await vi.waitFor(() => expect(nativeFetch).toHaveBeenCalled())
    controller.abort()
    await expect(reading).rejects.toMatchObject({ code: 'cancelled' })
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('preserves the original abort reason when the native response stream errors first', async () => {
    const controller = new AbortController()
    let body!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({ start(value) { body = value } })
    controller.signal.addEventListener('abort', () => body.error(new DOMException('Synthetic stream abort', 'AbortError')), { once: true })
    nativeFetch.mockResolvedValueOnce(result({}, stream))
    const reading = fetchPdfResult(id, pdf.length, token, controller.signal)
    const rejected = expect(reading).rejects.toMatchObject({ code: 'download_timeout' })
    await vi.waitFor(() => expect(stream.locked).toBe(true))
    controller.abort(new PdfClientError('download_timeout'))
    await rejected
  })

  it('normalizes a connection loss after headers rather than leaking an untyped stream error', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { controller.error(new TypeError('Synthetic connection loss')) },
    })
    nativeFetch.mockResolvedValueOnce(result({}, stream))
    await expect(fetchPdfResult(id, pdf.length, token, signal())).rejects.toMatchObject({ code: 'connection' })
  })

  it.each([
    ['no confirmation', () => job({ state: 'cancelled', error: { code: 'cancelled', message: 'Cancelled' } }), 200, 'cleanup_failed'],
    ['wrong owner/job', () => job({ id: 'c'.repeat(32), state: 'cancelled', error: { code: 'cancelled', message: 'Cancelled' }, cleanupConfirmed: true }), 200, 'invalid_response'],
    ['unavailable', () => ({ error: { code: 'job_unavailable', message: 'Unavailable' } }), 404, 'job_unavailable'],
  ] as const)('does not report deletion for %s', async (_name, reply, statusCode, code) => {
    nativeFetch.mockResolvedValueOnce(json(reply(), statusCode))
    await expect(deletePdfJob(id, descriptor, token, signal())).rejects.toMatchObject({ code })
  })
})
