import { request as httpRequest } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { NATIVE_ERRORS, NATIVE_HEADER, NATIVE_LIMITS, NativePdfError } from '../shared/native-pdf.js'

export const PDF_SOCKET = '/run/jellybox-worker/pdf.sock'

const requestHeaders = [
  'authorization', 'origin', 'sec-fetch-site', NATIVE_HEADER.toLowerCase(),
  'content-type', 'content-length', 'range', 'if-range',
]
const responseStatuses = new Set([200, 201, 202, 206, ...Object.values(NATIVE_ERRORS).map(({ status }) => status)])

export class PdfWorker {
  constructor(private readonly socketPath: string, private readonly origin: URL) {}

  healthy(): Promise<boolean> {
    return new Promise((resolve) => {
      const check = httpRequest({
        socketPath: this.socketPath, path: '/healthz', method: 'HEAD',
        headers: { Host: this.origin.host }, agent: false, signal: AbortSignal.timeout(1500),
      }, (response) => {
        response.resume()
        resolve(response.statusCode === 200)
      })
      check.on('error', () => resolve(false))
      check.end()
    })
  }

  async relay(request: IncomingMessage, response: ServerResponse, path: string) {
    const headers: Record<string, string> = { Host: this.origin.host }
    for (const name of requestHeaders) {
      const value = request.headers[name]
      if (typeof value === 'string') headers[name] = value
    }
    const size = headers['content-length']
    if (request.headers['transfer-encoding'] !== undefined || request.headers['content-encoding'] !== undefined
      || (size !== undefined && (!/^(?:0|[1-9]\d*)$/.test(size) || Number(size) > NATIVE_LIMITS.fileBytes))) {
      throw new NativePdfError('invalid_request')
    }
    const upstream = httpRequest({
      socketPath: this.socketPath, path, headers, method: request.method,
      agent: false, signal: AbortSignal.timeout(NATIVE_LIMITS.deadlineMs + 5000),
    })
    const abort = () => upstream.destroy()
    request.once('aborted', abort)
    response.once('close', abort)
    try {
      const reply = await new Promise<IncomingMessage>((resolve, reject) => {
        upstream.once('response', resolve)
        upstream.on('error', reject)
        request.pipe(upstream)
        if (request.aborted || response.destroyed) abort()
      })
      const status = reply.statusCode ?? 0
      const type = reply.headers['content-type']
      const length = reply.headers['content-length']
      const pdf = path.endsWith('/result') && (status === 200 || status === 206)
      const filename = reply.headers['content-disposition']
      if (!responseStatuses.has(status) || type !== (pdf ? 'application/pdf' : 'application/json')
        || typeof length !== 'string' || !/^[1-9]\d*$/.test(length)
        || Number(length) > (pdf ? NATIVE_LIMITS.outputBytes : NATIVE_LIMITS.descriptorBytes)
        || reply.headers['transfer-encoding'] !== undefined || reply.headers['content-encoding'] !== undefined
        || (pdf && (typeof filename !== 'string' || !/^attachment; filename="jellybox-(?:merged|extracted|reordered)\.pdf"$/.test(filename)))) {
        throw new NativePdfError('native_unavailable')
      }
      response.setHeader('Cache-Control', 'no-store')
      response.setHeader('Content-Type', type)
      response.setHeader('Content-Length', length)
      if (pdf && filename) {
        response.setHeader('Content-Disposition', filename)
        response.setHeader('Accept-Ranges', 'bytes')
      }
      if ((pdf || status === 416) && typeof reply.headers['content-range'] === 'string') {
        response.setHeader('Content-Range', reply.headers['content-range'])
      }
      response.writeHead(status)
      await pipeline(reply, response)
    } catch {
      throw new NativePdfError('native_unavailable')
    } finally {
      request.unpipe(upstream)
      request.off('aborted', abort)
      response.off('close', abort)
      upstream.destroy()
    }
  }
}
