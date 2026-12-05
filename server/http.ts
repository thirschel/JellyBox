import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createReadStream } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { MCP_PATH, MCP_SETTINGS_PATH } from '../shared/mcp.js'
import {
  NATIVE_API, NATIVE_ERRORS, NATIVE_HEADER, NATIVE_LIMITS, NativePdfError, isOpaqueId,
} from '../shared/native-pdf.js'
import type { NativeErrorCode } from '../shared/native-pdf.js'
import type { NativeJobs } from './jobs.js'
import { createMcpControl, parseMcpConnectionKey } from './mcp.js'
import type { McpHttpHandler } from './mcp.js'
import type { PdfWorker } from './pdf-proxy.js'

export const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
} as const
const MIME: Record<string, string> = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.wasm': 'application/wasm', '.pdf': 'application/pdf',
}
interface Asset { path: string; size: number; modified: number; etag: string; mime: string }

export async function staticAssets(root: string) {
  const assets = new Map<string, Asset>()
  let total = 0
  async function visit(directory: string, prefix: string) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || (!entry.isDirectory() && !entry.isFile())) throw new NativePdfError('native_unavailable')
      const path = join(directory, entry.name)
      const url = `${prefix}/${entry.name}`
      if (entry.isDirectory()) { await visit(path, url); continue }
      const stat = await lstat(path)
      total += stat.size
      if (assets.size >= 512 || total > 64 * 1024 * 1024) throw new NativePdfError('native_unavailable')
      assets.set(url, {
        path, size: stat.size, modified: Math.floor(stat.mtimeMs / 1000) * 1000,
        etag: `"${Math.floor(stat.mtimeMs / 1000).toString(16)}-${stat.size.toString(16)}"`,
        mime: MIME[extname(entry.name).toLowerCase()] ?? 'application/octet-stream',
      })
    }
  }
  await visit(root, '')
  if (!assets.has('/index.html')) throw new NativePdfError('native_unavailable')
  return assets
}

export function singleRange(value: string | undefined, bytes: number): { start: number; end: number } | null {
  if (value === undefined) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match || (!match[1] && !match[2]) || bytes < 1) throw new NativePdfError('range_not_satisfiable')
  const first = match[1] ? Number(match[1]) : null
  const last = match[2] ? Number(match[2]) : null
  if ((first !== null && !Number.isSafeInteger(first)) || (last !== null && !Number.isSafeInteger(last))) {
    throw new NativePdfError('range_not_satisfiable')
  }
  if (first === null) {
    if (last === null || last < 1) throw new NativePdfError('range_not_satisfiable')
    return { start: Math.max(0, bytes - last), end: bytes - 1 }
  }
  if (first >= bytes || (last !== null && last < first)) throw new NativePdfError('range_not_satisfiable')
  return { start: first, end: Math.min(last ?? bytes - 1, bytes - 1) }
}

function headerCount(request: IncomingMessage, name: string) {
  let count = 0
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    if (request.rawHeaders[index]?.toLowerCase() === name) count += 1
  }
  return count
}
export function parsePublicOrigin(input: string | undefined): URL {
  const origin = input ? URL.parse(input) : null
  const defaultPort = origin?.protocol === 'http:' ? '80' : '443'
  if (!origin || !['http:', 'https:'].includes(origin.protocol) || origin.port === '0'
    || (input !== origin.origin && (origin.port || input !== `${origin.origin}:${defaultPort}`))) {
    throw new Error('Set JELLYBOX_PUBLIC_ORIGIN to the exact HTTP or HTTPS browser origin, without a trailing slash.')
  }
  return origin
}

function authority(request: IncomingMessage, configuredHost?: string): string {
  const host = request.headers.host
  if (typeof host !== 'string' || headerCount(request, 'host') !== 1) throw new NativePdfError('host_denied')
  if (configuredHost !== undefined) {
    if (host.toLowerCase() !== configuredHost) throw new NativePdfError('host_denied')
    return host.toLowerCase()
  }
  const match = /^(localhost|127\.0\.0\.1|\[::1\])(?::([1-9]\d{0,4}))?$/i.exec(host)
  if (!match || (match[2] !== undefined && Number(match[2]) > 65535)) throw new NativePdfError('host_denied')
  return host.toLowerCase()
}
function nativeToken(request: IncomingMessage, expectedOrigin: string): string {
  const origin = request.headers.origin
  const mutation = request.method !== 'GET' && request.method !== 'HEAD'
  if (headerCount(request, 'origin') > 1 || (mutation && origin === undefined)
    || (origin !== undefined && origin !== expectedOrigin)
    || (request.headers['sec-fetch-site'] !== undefined && request.headers['sec-fetch-site'] !== 'same-origin')
    || request.headers[NATIVE_HEADER.toLowerCase()] !== '1' || request.headers.cookie !== undefined) {
    throw new NativePdfError('origin_denied')
  }
  const authorization = request.headers.authorization
  const match = typeof authorization === 'string' && headerCount(request, 'authorization') === 1
    ? /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization) : null
  if (!match?.[1]) throw new NativePdfError('job_unavailable')
  return match[1]
}
function json(response: ServerResponse, status: number, value: unknown) {
  const body = JSON.stringify(value)
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) })
  response.end(response.req.method === 'HEAD' ? undefined : body)
}
function reject(response: ServerResponse, code: NativeErrorCode) {
  if (response.destroyed) return
  if (response.headersSent) { response.destroy(); return }
  const error = NATIVE_ERRORS[code]
  response.setHeader('Connection', 'close')
  json(response, error.status, { error: { code, message: error.message } })
}
function contentLength(request: IncomingMessage): number {
  const value = request.headers['content-length']
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(Number(value))
    || request.headers['transfer-encoding'] !== undefined || request.headers['content-encoding'] !== undefined) {
    throw new NativePdfError('invalid_request')
  }
  return Number(value)
}
async function descriptor(request: IncomingMessage): Promise<unknown> {
  if (request.headers['content-type'] !== 'application/json') throw new NativePdfError('invalid_descriptor')
  const expected = contentLength(request)
  if (expected < 1 || expected > NATIVE_LIMITS.descriptorBytes) throw new NativePdfError('invalid_descriptor')
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of request) {
    if (!Buffer.isBuffer(chunk) || bytes + chunk.byteLength > expected) throw new NativePdfError('invalid_descriptor')
    bytes += chunk.byteLength
    chunks.push(chunk)
  }
  if (bytes !== expected) throw new NativePdfError('invalid_descriptor')
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) as unknown }
  catch { throw new NativePdfError('invalid_descriptor') }
}
function noBody(request: IncomingMessage) {
  if ((request.headers['content-length'] !== undefined && request.headers['content-length'] !== '0')
    || request.headers['transfer-encoding'] !== undefined || request.headers['content-encoding'] !== undefined) {
    throw new NativePdfError('invalid_request')
  }
}

export async function createNativeServer(options: ({
  jobs: NativeJobs
  worker?: never
  publicOrigin?: URL
} | {
  jobs?: never
  worker: PdfWorker
  publicOrigin: URL
}) & {
  assetsRoot?: string
  createMcpHandler?: () => McpHttpHandler
  mcpConnectionKey?: string
  log?: (event: string) => void
}) {
  const assets = options.assetsRoot ? await staticAssets(options.assetsRoot) : undefined
  const { jobs, worker, publicOrigin } = options
  const mcpConnectionKey = parseMcpConnectionKey(options.mcpConnectionKey)
  const mcp = options.createMcpHandler && (!publicOrigin || mcpConnectionKey)
    ? createMcpControl(options.createMcpHandler, mcpConnectionKey) : undefined
  const server = createServer({ maxHeaderSize: 16 * 1024 }, (request, response) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value)
    void route(request, response).catch((error: unknown) => {
      if (!(error instanceof NativePdfError)) options.log?.('native_request_failed')
      reject(response, error instanceof NativePdfError ? error.code : 'native_unavailable')
    })
  })
  server.maxConnections = 32
  server.headersTimeout = 5000
  server.requestTimeout = NATIVE_LIMITS.deadlineMs
  server.keepAliveTimeout = 5000
  server.maxRequestsPerSocket = 100
  server.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    else socket.destroy()
  })
  server.once('close', () => { void mcp?.disable().catch(() => options.log?.('mcp_shutdown_failed')) })

  async function route(request: IncomingMessage, response: ServerResponse) {
    const raw = request.url ?? ''
    const localHealthProbe = raw === '/healthz' && request.socket.remoteAddress === '127.0.0.1'
    const host = authority(request, localHealthProbe ? undefined : publicOrigin?.host)
    if (!raw.startsWith('/') || raw.startsWith('//') || /[\\\u0000-\u0020]/.test(raw)) throw new NativePdfError('not_found')
    const rawPath = raw.split('?')[0] ?? ''
    if (/%(?:2f|5c|00)/i.test(rawPath)) throw new NativePdfError('not_found')
    let path: string
    try { path = decodeURIComponent(rawPath) } catch { throw new NativePdfError('not_found') }
    if (path === MCP_PATH || path === MCP_SETTINGS_PATH) {
      if (!mcp || raw !== path || (publicOrigin && path === MCP_SETTINGS_PATH)) throw new NativePdfError('not_found')
      if (path === MCP_PATH) await mcp.handle(request, response, publicOrigin?.origin ?? `http://${host}`)
      else await mcp.settings(request, response, `http://${host}`)
      return
    }
    if (path === '/healthz') {
      if (request.method !== 'GET' && request.method !== 'HEAD') throw new NativePdfError('method_not_allowed')
      const healthy = worker ? await worker.healthy() : jobs.healthy
      const body = healthy ? 'ok\n' : 'unavailable\n'
      response.writeHead(healthy ? 200 : 503, { 'Content-Type': 'text/plain', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' })
      response.end(request.method === 'HEAD' ? undefined : body)
      return
    }
    if (path === NATIVE_API || path.startsWith(`${NATIVE_API}/`)) {
      if (raw.includes('?') || path !== rawPath) throw new NativePdfError('not_found')
      const token = nativeToken(request, publicOrigin?.origin ?? `http://${host}`)
      if (worker) { await worker.relay(request, response, path); return }
      if (path === `${NATIVE_API}/jobs`) {
        if (request.method !== 'POST') throw new NativePdfError('method_not_allowed')
        json(response, 201, await jobs.create(await descriptor(request), token))
        return
      }
      const match = new RegExp(`^${NATIVE_API}/jobs/([a-f0-9]{32})(?:/(run|result|inputs/([a-f0-9]{32})))?$`).exec(path)
      const id = match?.[1]
      if (!id || !isOpaqueId(id)) throw new NativePdfError('not_found')
      const action = match[2]
      if (action?.startsWith('inputs/')) {
        if (request.method !== 'PUT') throw new NativePdfError('method_not_allowed')
        await jobs.status(id, token)
        let length: number
        try {
          if (request.headers['content-type'] !== 'application/pdf') throw new NativePdfError('invalid_request')
          length = contentLength(request)
        } catch (error) {
          await jobs.rejectUpload(id, token)
          throw error
        }
        json(response, 200, await jobs.upload(id, token, match[3] ?? '', request, length))
      } else if (action === 'run') {
        if (request.method !== 'POST') throw new NativePdfError('method_not_allowed')
        noBody(request)
        json(response, 202, await jobs.run(id, token))
      } else if (action === 'result') {
        if (request.method !== 'GET' && request.method !== 'HEAD') throw new NativePdfError('method_not_allowed')
        noBody(request)
        const job = await jobs.status(id, token)
        const result = job.result
        if (job.state !== 'complete' || !result) throw new NativePdfError(job.state === 'expired' ? 'expired' : 'not_ready')
        let range: ReturnType<typeof singleRange>
        try { range = singleRange(request.method === 'GET' && request.headers['if-range'] === undefined ? request.headers.range : undefined, result.bytes) }
        catch (error) {
          response.setHeader('Content-Range', `bytes */${result.bytes}`)
          throw error
        }
        const start = range?.start ?? 0
        const end = range?.end ?? result.bytes - 1
        const stream = await jobs.result(id, token, start, end)
        const filename = job.operation === 'merge' ? 'jellybox-merged.pdf' : job.operation === 'extract' ? 'jellybox-extracted.pdf' : 'jellybox-reordered.pdf'
        response.writeHead(range ? 206 : 200, {
          'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
          ...(range ? { 'Content-Range': `bytes ${start}-${end}/${result.bytes}` } : {}),
        })
        if (request.method === 'HEAD') { stream.destroy(); response.end() }
        else await pipeline(stream, response)
      } else if (request.method === 'GET') {
        noBody(request)
        json(response, 200, await jobs.status(id, token))
      } else if (request.method === 'DELETE') {
        noBody(request)
        json(response, 200, await jobs.delete(id, token))
      } else throw new NativePdfError('method_not_allowed')
      return
    }
    if (!assets || path.startsWith('/api/')) throw new NativePdfError('not_found')
    if (request.method !== 'GET' && request.method !== 'HEAD') throw new NativePdfError('method_not_allowed')
    const asset = assets.get(path === '/' ? '/index.html' : path)
    if (!asset) throw new NativePdfError('not_found')
    const immutable = path.startsWith('/assets/')
    response.setHeader('Cache-Control', immutable ? 'max-age=31536000' : 'no-cache')
    response.setHeader('Expires', new Date(Date.now() + (immutable ? 31536000 : -1) * 1000).toUTCString())
    response.setHeader('ETag', asset.etag)
    response.setHeader('Last-Modified', new Date(asset.modified).toUTCString())
    const etags = request.headers['if-none-match']?.split(',').map((value) => value.trim().replace(/^W\//, ''))
    const modified = request.headers['if-modified-since']
    if (etags?.some((etag) => etag === asset.etag || etag === '*')
      || (!etags && modified && Number.isFinite(Date.parse(modified)) && Date.parse(modified) >= asset.modified)) {
      response.writeHead(304)
      response.end()
      return
    }
    let range: ReturnType<typeof singleRange>
    const ifRange = request.headers['if-range']
    try {
      const rangeAllowed = !ifRange || (typeof ifRange === 'string' && (ifRange === asset.etag || Date.parse(ifRange) >= asset.modified))
      range = singleRange(request.method === 'GET' && rangeAllowed ? request.headers.range : undefined, asset.size)
    } catch (error) {
      response.setHeader('Content-Range', `bytes */${asset.size}`)
      throw error
    }
    response.writeHead(range ? 206 : 200, {
      'Content-Type': asset.mime, 'Content-Length': range ? range.end - range.start + 1 : asset.size, 'Accept-Ranges': 'bytes',
      ...(range ? { 'Content-Range': `bytes ${range.start}-${range.end}/${asset.size}` } : {}),
    })
    if (request.method === 'HEAD' || asset.size === 0) response.end()
    else await pipeline(createReadStream(asset.path, range ?? {}), response)
  }
  return server
}
