import {
  NATIVE_API, NATIVE_ERRORS, NATIVE_HEADER, NATIVE_LIMITS, NativePdfError,
  isNativeCreateResponse, isNativeProblem, isNativeStatus, isOpaqueId, isRecord,
  validateActualPages, validateDescriptor,
} from '../../shared/native-pdf'
import type { NativeCreateResponse, NativeErrorCode, NativeJobDescriptor, NativeJobStatus } from '../../shared/native-pdf'

type ClientErrorCode = NativeErrorCode | 'connection' | 'invalid_response' | 'download_timeout' | 'download_failed' | 'browser_unavailable'

const CLIENT_MESSAGES = {
  connection: 'The connection to native PDF processing was lost. Cleanup may be unconfirmed. Check the server and use fresh consent to try again.',
  invalid_response: 'The server returned an invalid or oversized PDF response. No download was accepted. Check the server before trying again.',
  timeout: 'The 30-second PDF deadline was reached. This tab stopped its requests and requested server cleanup. Wait for cleanup confirmation; use fresh consent to try again.',
  expired: 'The PDF job expired. This tab no longer offers the result. Expiry alone is not confirmation of server deletion; check cleanup status and use fresh consent to start again.',
  download_timeout: 'The PDF download timed out. No download was accepted. Try Download PDF again while the result is available.',
  download_failed: 'The browser could not request the local PDF download. Allow local downloads in a current browser, then try Download PDF again.',
  browser_unavailable: 'Native PDF actions need Web Crypto, fetch, and readable byte streams in a current browser on localhost.',
} as const

export class PdfClientError extends Error {
  creationRejected = false
  constructor(readonly code: ClientErrorCode, message?: string) {
    super(message ?? (code in CLIENT_MESSAGES ? CLIENT_MESSAGES[code as keyof typeof CLIENT_MESSAGES] : NATIVE_ERRORS[code as NativeErrorCode].message))
    this.name = 'PdfClientError'
  }
}

export function pdfClientFailure(failure: unknown): PdfClientError {
  if (failure instanceof PdfClientError) return failure
  if (failure instanceof NativePdfError) return new PdfClientError(failure.code)
  if (failure instanceof DOMException && failure.name === 'AbortError') return new PdfClientError('cancelled')
  return new PdfClientError('connection')
}

export function nativeBrowserError(): string {
  return typeof globalThis.crypto?.getRandomValues !== 'function' || typeof fetch !== 'function'
    || typeof ReadableStream !== 'function' || typeof TextDecoder !== 'function'
    ? CLIENT_MESSAGES.browser_unavailable : ''
}

export function freshCapability(): string {
  if (nativeBrowserError()) throw new PdfClientError('browser_unavailable')
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

function aborted(signal: AbortSignal) {
  if (signal.aborted) throw signal.reason instanceof PdfClientError ? signal.reason : new PdfClientError('cancelled')
}

function invalid(): never { throw new PdfClientError('invalid_response') }

function discardBody(response: Response) {
  if (response.body && !response.body.locked) void response.body.cancel().catch(() => {})
}

async function bytes(response: Response, limit: number, signal: AbortSignal, exact?: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.body || typeof response.body.getReader !== 'function') invalid()
  const reader = response.body.getReader()
  const buffer = new Uint8Array(exact ?? limit)
  let length = 0
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    aborted(signal)
    while (true) {
      const { done, value } = await reader.read()
      aborted(signal)
      if (done) break
      if (!ArrayBuffer.isView(value) || Object.prototype.toString.call(value) !== '[object Uint8Array]' || length + value.byteLength > limit
        || (exact !== undefined && length + value.byteLength > exact)) invalid()
      buffer.set(value, length)
      length += value.byteLength
    }
    if (exact !== undefined && length !== exact) invalid()
    return length === buffer.length ? buffer : buffer.slice(0, length)
  } catch (failure) {
    cancel()
    if (failure instanceof PdfClientError) throw failure
    aborted(signal)
    throw new PdfClientError('connection')
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

async function json(response: Response, signal: AbortSignal): Promise<unknown> {
  const contentType = response.headers.get('Content-Type') ?? ''
  const length = response.headers.get('Content-Length')
  if (response.redirected || !/^application\/json(?:\s*;[^\r\n]*)?$/i.test(contentType)
    || (length !== null && (!/^[1-9]\d{0,8}$/.test(length) || Number(length) > NATIVE_LIMITS.descriptorBytes))) {
    discardBody(response)
    invalid()
  }
  const body = await bytes(response, NATIVE_LIMITS.descriptorBytes, signal, length === null ? undefined : Number(length))
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) as unknown }
  catch { return invalid() }
}

async function request(path: string, method: string, token: string, signal: AbortSignal, body?: BodyInit, contentType?: string): Promise<Response> {
  aborted(signal)
  try {
    return await fetch(`${NATIVE_API}${path}`, {
      method, signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
      ...(method === 'DELETE' ? { keepalive: true } : {}),
      headers: {
        Authorization: `Bearer ${token}`,
        [NATIVE_HEADER]: '1',
        Accept: path.endsWith('/result') ? 'application/pdf' : 'application/json',
        ...(contentType ? { 'Content-Type': contentType } : {}),
      },
      ...(body === undefined ? {} : { body }),
    })
  } catch {
    aborted(signal)
    throw new PdfClientError('connection')
  }
}

function success(response: Response, value: unknown, status: number) {
  if (response.status === status) return
  if (!response.ok && isRecord(value) && isNativeProblem(value.error)) throw new PdfClientError(value.error.code)
  invalid()
}

function jobPath(id: string) {
  if (!isOpaqueId(id)) invalid()
  return `/jobs/${id}`
}

function status(value: unknown, descriptor: NativeJobDescriptor, id: string): NativeJobStatus {
  if (!isNativeStatus(value) || value.id !== id || value.operation !== descriptor.operation) invalid()
  if ((value.state === 'failed' || value.state === 'cancelled' || value.state === 'expired') && !value.error) invalid()
  if (['staging', 'queued', 'running', 'complete'].includes(value.state) && value.cleanupConfirmed === true) invalid()
  if ((value.state === 'staging' && value.stage !== 'uploading') || (value.state === 'queued' && value.stage !== 'queued')
    || (value.state === 'running' && !['checking-inputs', 'assembling', 'checking-output'].includes(value.stage))) invalid()
  if (value.state === 'complete') {
    if (!value.result || !value.expiresAt || value.result.inputPages.length !== descriptor.inputs.length) invalid()
    try { if (validateActualPages(descriptor, value.result.inputPages) !== value.result.pages) invalid() }
    catch { invalid() }
  }
  return value
}

export async function createPdfJob(
  descriptor: NativeJobDescriptor, token: string, signal: AbortSignal, onKnownId: (id: string) => void,
): Promise<NativeCreateResponse> {
  const response = await request('/jobs', 'POST', token, signal, JSON.stringify(validateDescriptor(descriptor)), 'application/json')
  // A late creation reply may still reveal an orphan ID after its transport was aborted.
  // Bound this last chance to identify and delete it independently of the abandoned action.
  const salvage = new AbortController()
  const timer = setTimeout(() => salvage.abort(new PdfClientError('invalid_response')), 5000)
  try {
    let value: unknown
    try { value = await json(response, salvage.signal) }
    catch (failure) {
      aborted(signal)
      throw failure
    }
    if (isRecord(value) && isRecord(value.job) && isOpaqueId(value.job.id)) onKnownId(value.job.id)
    if (!response.ok && isRecord(value) && isNativeProblem(value.error)) {
      const failure = new PdfClientError(value.error.code)
      failure.creationRejected = value.error.code !== 'cleanup_failed' && (response.status < 500 || value.error.code === 'capacity')
      throw failure
    }
    success(response, value, 201)
    if (!isNativeCreateResponse(value) || value.job.operation !== descriptor.operation || value.job.stage !== 'uploading'
      || value.job.cleanupConfirmed === true
      || value.slots.length !== descriptor.inputs.length
      || value.slots.some((slot, index) => slot.bytes !== descriptor.inputs[index]?.bytes)) invalid()
    aborted(signal)
    return value
  } finally { clearTimeout(timer) }
}

async function jobRequest(
  id: string, descriptor: NativeJobDescriptor, token: string, signal: AbortSignal,
  method: string, suffix = '', body?: BodyInit, contentType?: string, expected = 200,
): Promise<NativeJobStatus> {
  const response = await request(`${jobPath(id)}${suffix}`, method, token, signal, body, contentType)
  const value = await json(response, signal)
  success(response, value, expected)
  return status(value, descriptor, id)
}

export function uploadPdfInput(id: string, slot: string, file: File, descriptor: NativeJobDescriptor, token: string, signal: AbortSignal) {
  if (!isOpaqueId(slot)) invalid()
  return jobRequest(id, descriptor, token, signal, 'PUT', `/inputs/${slot}`, file, 'application/pdf')
}

export function runPdfJob(id: string, descriptor: NativeJobDescriptor, token: string, signal: AbortSignal) {
  return jobRequest(id, descriptor, token, signal, 'POST', '/run', undefined, undefined, 202)
}

export function pollPdfJob(id: string, descriptor: NativeJobDescriptor, token: string, signal: AbortSignal) {
  return jobRequest(id, descriptor, token, signal, 'GET')
}

export async function deletePdfJob(id: string, descriptor: NativeJobDescriptor, token: string, signal: AbortSignal) {
  const job = await jobRequest(id, descriptor, token, signal, 'DELETE')
  if (job.cleanupConfirmed !== true || job.state === 'complete' || job.state === 'running' || job.state === 'staging' || job.state === 'queued') {
    throw new PdfClientError('cleanup_failed')
  }
}

export async function fetchPdfResult(id: string, expectedBytes: number, token: string, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 1 || expectedBytes > NATIVE_LIMITS.outputBytes) invalid()
  const response = await request(`${jobPath(id)}/result`, 'GET', token, signal)
  if (!response.ok) {
    const value = await json(response, signal)
    success(response, value, 200)
  }
  const length = response.headers.get('Content-Length') ?? ''
  const contentType = response.headers.get('Content-Type') ?? ''
  const disposition = response.headers.get('Content-Disposition') ?? ''
  const encoding = response.headers.get('Content-Encoding')
  if (response.status !== 200 || response.redirected || !/^[1-9]\d{0,8}$/.test(length)
    || Number(length) !== expectedBytes || Number(length) > NATIVE_LIMITS.outputBytes
    || !/^application\/pdf(?:\s*;[^\r\n]*)?$/i.test(contentType)
    || disposition.length > 512 || !/^attachment(?:\s*;[^\r\n]*)?$/i.test(disposition)
    || response.headers.has('Content-Range') || (encoding !== null && encoding !== 'identity')) {
    discardBody(response)
    invalid()
  }
  const result = await bytes(response, NATIVE_LIMITS.outputBytes, signal, expectedBytes)
  if (![0x25, 0x50, 0x44, 0x46, 0x2d].every((byte, index) => result[index] === byte)) invalid()
  return result
}
