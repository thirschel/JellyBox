import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { MCP_PATH, MCP_SETTINGS_HEADER } from '../shared/mcp.js'
import type { McpSettings } from '../shared/mcp.js'

export interface McpHttpHandler {
  fetch(request: Request): Promise<Response>
  close(): Promise<void>
}

function reply(response: ServerResponse, status: number, value: McpSettings | { error: string }) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Connection': 'close' })
  response.end(JSON.stringify(value))
}

function originAllowed(request: IncomingMessage, origin: string, required: boolean) {
  const origins = request.headersDistinct.origin ?? []
  return (origins.length === 0 ? !required : origins.length === 1 && origins[0] === origin)
    && request.headers.cookie === undefined
    && (request.headers['sec-fetch-site'] === undefined || request.headers['sec-fetch-site'] === 'same-origin')
}

const MIN_KEY_LENGTH = 16

export function parseMcpConnectionKey(value: string | undefined): string | undefined {
  const key = value?.trim()
  if (!key) return undefined
  // HTTP clients can send only printable ASCII in an Authorization header.
  if (key.length < MIN_KEY_LENGTH || !/^[\x20-\x7e]+$/.test(key)) {
    throw new Error(`JELLYBOX_MCP_TOKEN must be at least ${MIN_KEY_LENGTH} characters of letters, numbers, spaces, or keyboard symbols. Generate one with: openssl rand -hex 32`)
  }
  return key
}

const digest = (value: string) => createHash('sha256').update(value).digest()

export function createMcpControl(factory: () => McpHttpHandler, connectionKey?: string) {
  const activate = (token: string) => ({ token, digest: digest(token), handler: factory() })
  const configured = parseMcpConnectionKey(connectionKey)
  let active: ReturnType<typeof activate> | undefined = configured ? activate(configured) : undefined

  async function disable() {
    const previous = active
    active = undefined
    await previous?.handler.close()
  }

  return {
    disable,
    async settings(request: IncomingMessage, response: ServerResponse, origin: string) {
      const { method, headers } = request
      if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') {
        response.setHeader('Allow', 'GET, POST, DELETE')
        return reply(response, 405, { error: 'Unsupported MCP settings method.' })
      }
      if (!originAllowed(request, origin, method !== 'GET')
        || request.headersDistinct[MCP_SETTINGS_HEADER]?.length !== 1 || headers[MCP_SETTINGS_HEADER] !== '1') {
        return reply(response, 403, { error: 'MCP settings require a same-origin Jellybox request.' })
      }
      if ((headers['content-length'] !== undefined && headers['content-length'] !== '0')
        || headers['transfer-encoding'] !== undefined || headers['content-encoding'] !== undefined) {
        return reply(response, 400, { error: 'MCP settings requests must not have a body.' })
      }
      if (method === 'POST' && !active) active = activate(randomBytes(32).toString('base64url'))
      if (method === 'DELETE') await disable()
      reply(response, 200, active ? { enabled: true, token: active.token } : { enabled: false })
    },
    async handle(request: IncomingMessage, response: ServerResponse, origin: string) {
      if (!originAllowed(request, origin, false)) return reply(response, 403, { error: 'MCP origin not allowed.' })
      const current = active
      if (!current) return reply(response, 404, { error: 'MCP is off. Enable it in Jellybox Settings.' })
      const token = request.headers.authorization?.match(/^Bearer (.+)$/i)?.[1]
      if (!token || request.headersDistinct.authorization?.length !== 1 || !timingSafeEqual(digest(token), current.digest)) {
        response.setHeader('WWW-Authenticate', 'Bearer realm="Jellybox"')
        return reply(response, 401, { error: 'A valid Jellybox MCP connection key is required.' })
      }
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST')
        return reply(response, 405, { error: 'Jellybox MCP does not open a standalone event stream or use sessions.' })
      }
      if (request.headers['content-encoding'] !== undefined) {
        return reply(response, 415, { error: 'Send an uncompressed MCP request.' })
      }
      const headers = new Headers()
      for (const name of ['accept', 'content-type', 'content-length', 'mcp-protocol-version', 'mcp-method', 'mcp-name', 'mcp-session-id']) {
        const value = request.headers[name]
        if (typeof value === 'string') headers.set(name, value)
      }
      const aborted = new AbortController()
      const onClose = () => aborted.abort()
      response.once('close', onClose)
      try {
        const result = await current.handler.fetch(new Request(`${origin}${MCP_PATH}`, {
          method: 'POST', headers, body: Readable.toWeb(request), duplex: 'half', signal: aborted.signal,
        }))
        if (response.destroyed) {
          await result.body?.cancel()
          return
        }
        for (const [name, value] of result.headers) response.setHeader(name, value)
        response.setHeader('Cache-Control', 'no-store')
        response.writeHead(result.status)
        if (result.body) await pipeline(Readable.fromWeb(result.body), response)
        else response.end()
      } catch (error) {
        if (!aborted.signal.aborted) throw error
      } finally {
        response.off('close', onClose)
      }
    },
  }
}
