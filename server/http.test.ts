import { randomBytes } from 'node:crypto'
import { request } from 'node:http'
import type { IncomingHttpHeaders, Server } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NATIVE_API, NATIVE_HEADER, PDF_POLICY, isNativeCreateResponse, isNativeStatus } from '../shared/native-pdf'
import type { NativeCreateResponse } from '../shared/native-pdf'
import { createNativeServer, singleRange } from './http'
import { NativeJobs } from './jobs'
import { PrivateSpool } from './spool'

const PDF = Buffer.from('%PDF-1.7\nsynthetic input\n%%EOF\n')
const RESULT = Buffer.from('%PDF-1.7\nsynthetic output\n%%EOF\n')
const OWNER = randomBytes(32).toString('base64url')
const WRONG = randomBytes(32).toString('base64url')
interface Context { root: string; port: number; host: string; server: Server; jobs: NativeJobs }
interface Reply { status: number; headers: IncomingHttpHeaders; bytes: Buffer; json: () => unknown }
const contexts: Context[] = []
afterEach(async () => {
  for (const context of contexts.splice(0)) {
    await context.jobs.close()
    context.server.closeAllConnections()
    await new Promise<void>((resolve) => context.server.close(() => resolve()))
    await rm(context.root, { recursive: true, force: true })
  }
})
async function setup(): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'jellybox-http-test-'))
  const assets = join(root, 'dist')
  const spool = new PrivateSpool(join(root, 'jobs'))
  await spool.initialize()
  await mkdir(join(assets, 'assets'), { recursive: true })
  await writeFile(join(assets, 'index.html'), '<!doctype html><title>Synthetic Jellybox</title>')
  await writeFile(join(assets, 'assets', 'app.js'), 'export const synthetic = true\n')
  await writeFile(join(assets, 'assets', 'font.woff2'), 'synthetic font bytes')
  await writeFile(join(assets, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
  const jobs = new NativeJobs(spool, async ({ outputPath }) => {
    await writeFile(outputPath, RESULT, { mode: 0o600, flag: 'wx' })
    return { bytes: RESULT.length, pages: 1, inputPages: [1], engineVersion: 'qpdf 12.2.0', policy: PDF_POLICY }
  })
  const server = await createNativeServer({ assetsRoot: assets, jobs })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No fixture listener')
  const context = { root, port: address.port, host: `127.0.0.1:${address.port}`, server, jobs }
  contexts.push(context)
  return context
}
function call(context: Context, method: string, path: string, options: {
  headers?: Record<string, string>; body?: Buffer | string; owner?: string | null; origin?: string | null; length?: number | null
} = {}): Promise<Reply> {
  const body = typeof options.body === 'string' ? Buffer.from(options.body) : options.body
  const owner = options.owner === undefined ? OWNER : options.owner
  const headers: Record<string, string> = { [NATIVE_HEADER]: '1' }
  if (owner !== null) headers.Authorization = `Bearer ${owner}`
  if (options.origin !== null && (options.origin !== undefined || !['GET', 'HEAD'].includes(method))) {
    headers.Origin = options.origin ?? `http://${context.host}`
  }
  if (body) {
    if (options.length === null) headers['Transfer-Encoding'] = 'chunked'
    else headers['Content-Length'] = String(options.length ?? body.length)
  }
  Object.assign(headers, options.headers)
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: context.port, method, path, headers }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () => {
        const bytes = Buffer.concat(chunks)
        resolve({ status: res.statusCode ?? 0, headers: res.headers, bytes, json: () => JSON.parse(bytes.toString()) as unknown })
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}
async function create(context: Context, headers?: Record<string, string>): Promise<NativeCreateResponse> {
  const reply = await call(context, 'POST', `${NATIVE_API}/jobs`, {
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ operation: 'extract', inputs: [{ bytes: PDF.length }], pages: [1] }),
  })
  expect(reply.status).toBe(201)
  const value = reply.json()
  if (!isNativeCreateResponse(value)) throw new Error('Invalid fixture create response')
  return value
}
async function ready(context: Context) {
  const created = await create(context)
  const base = `${NATIVE_API}/jobs/${created.job.id}`
  expect((await call(context, 'PUT', `${base}/inputs/${created.slots[0]?.id}`, {
    headers: { 'Content-Type': 'application/pdf' }, body: PDF,
  })).status).toBe(200)
  expect((await call(context, 'POST', `${base}/run`)).status).toBe(202)
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const reply = await call(context, 'GET', base)
    const status = reply.json()
    if (isNativeStatus(status) && status.state === 'complete') return { base, created }
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
  throw new Error('Fixture HTTP job did not finish')
}

describe('same-origin native HTTP boundary', () => {
  it('preserves real static MIME, cache, health, HEAD, conditional response and unknown-path behavior', async () => {
    const context = await setup()
    const page = await call(context, 'GET', '/')
    expect(page.status).toBe(200)
    expect(page.headers['content-type']).toBe('text/html')
    expect(page.headers['cache-control']).toBe('no-cache')
    expect(page.headers['content-security-policy']).toContain("connect-src 'self'")
    expect(page.headers['content-security-policy']).toContain("worker-src 'self'")
    expect(page.headers['content-security-policy']).toContain("font-src 'self'")
    expect(page.headers['content-security-policy']).toContain("style-src 'self'")
    expect(page.headers['content-security-policy']).not.toMatch(/unsafe-|https:|blob:.*worker-src/)
    expect(page.headers['x-content-type-options']).toBe('nosniff')
    expect(page.headers['referrer-policy']).toBe('no-referrer')
    expect(page.headers['x-frame-options']).toBe('DENY')
    expect((await call(context, 'HEAD', '/')).bytes.length).toBe(0)
    const asset = await call(context, 'GET', '/assets/app.js')
    expect(asset.headers['content-type']).toBe('application/javascript')
    expect(asset.headers['cache-control']).toBe('max-age=31536000')
    expect((await call(context, 'GET', '/assets/app.js', { headers: { 'If-None-Match': String(asset.headers.etag) } })).status).toBe(304)
    expect((await call(context, 'GET', '/favicon.svg')).headers['content-type']).toBe('image/svg+xml')
    const font = await call(context, 'GET', '/assets/font.woff2')
    expect(font.status).toBe(200)
    expect(font.headers['content-type']).toBe('font/woff2')
    expect(font.headers['cache-control']).toBe('max-age=31536000')
    expect(font.bytes.toString()).toBe('synthetic font bytes')
    expect((await call(context, 'GET', '/healthz')).bytes.toString()).toBe('ok\n')
    for (const path of ['/unknown', '/api/jobs', '/api/files', '/assets/missing.js', '/%2e%2e/package.json', '/api/native/v1/jobs?token=forbidden']) {
      expect((await call(context, 'GET', path)).status).toBe(404)
    }
  })

  it('accepts a validated external loopback authority regardless of the internal listening port', async () => {
    const context = await setup()
    const created = await create(context, { Host: 'localhost:54321', Origin: 'http://localhost:54321' })
    expect(created.job.state).toBe('staging')
    expect((await call(context, 'GET', '/', { headers: { Host: '[::1]:54322' } })).status).toBe(200)
  })

  it('rejects rebinding hosts and foreign/missing/null origins, cookies, simple mutations and forwarded-header bypasses', async () => {
    const context = await setup()
    const path = `${NATIVE_API}/jobs`
    const body = JSON.stringify({ operation: 'extract', inputs: [{ bytes: PDF.length }], pages: [1] })
    for (const host of ['attacker.test', '127.0.0.1.attacker.test', 'localhost.', 'localhost:65536', 'localhost:0']) {
      expect((await call(context, 'POST', path, {
        headers: { Host: host, 'X-Forwarded-Host': context.host, 'Content-Type': 'application/json' }, body,
      })).status).toBe(421)
    }
    for (const origin of [null, 'null', 'http://localhost:1', 'https://attacker.test']) {
      expect((await call(context, 'POST', path, { origin, headers: { 'Content-Type': 'application/json' }, body })).status).toBe(403)
    }
    for (const headers of [
      { [NATIVE_HEADER]: '', 'Content-Type': 'application/json' },
      { Cookie: 'unrelated-localhost-cookie=yes', 'Content-Type': 'application/json' },
      { 'Sec-Fetch-Site': 'same-site', 'Content-Type': 'application/json' },
      { Origin: 'http://attacker.test', 'X-Forwarded-Proto': 'http', 'X-Forwarded-Host': context.host, 'Content-Type': 'application/json' },
    ]) expect((await call(context, 'POST', path, { headers, body })).status).toBe(403)
    expect(context.jobs.accounting.slots).toBe(0)
  })

  it('authorizes status, upload, run, cancel, result, HEAD and ranges before exposing another owner bytes or lengths', async () => {
    const context = await setup()
    const { base, created } = await ready(context)
    const attempts: [string, string, { headers?: Record<string, string>; body?: Buffer }][] = [
      ['GET', base, {}], ['DELETE', base, {}], ['POST', `${base}/run`, {}],
      ['PUT', `${base}/inputs/${created.slots[0]?.id}`, { headers: { 'Content-Type': 'application/pdf' }, body: PDF }],
      ['GET', `${base}/result`, {}], ['HEAD', `${base}/result`, {}],
      ['GET', `${base}/result`, { headers: { Range: 'bytes=9999-' } }],
    ]
    for (const [method, path, options] of attempts) {
      const reply = await call(context, method, path, { ...options, owner: WRONG })
      expect(reply.status).toBe(404)
      expect(reply.headers['content-range']).toBeUndefined()
      expect(reply.headers['content-disposition']).toBeUndefined()
      expect(reply.bytes.toString()).not.toContain('synthetic output')
    }
    expect((await call(context, 'GET', base, { origin: 'http://attacker.test' })).status).toBe(403)
    expect((await call(context, 'GET', `${NATIVE_API}/jobs/${'f'.repeat(32)}`, { owner: WRONG })).json()).toEqual(
      (await call(context, 'GET', base, { owner: WRONG })).json(),
    )
  })

  it('serves authenticated attachment downloads and exact single-range/HEAD semantics without token URLs', async () => {
    const context = await setup()
    const { base } = await ready(context)
    const whole = await call(context, 'GET', `${base}/result`)
    expect(whole.status).toBe(200)
    expect(whole.bytes).toEqual(RESULT)
    expect(whole.headers['content-type']).toBe('application/pdf')
    expect(whole.headers['content-disposition']).toBe('attachment; filename="jellybox-extracted.pdf"')
    expect(whole.headers['cache-control']).toBe('no-store')
    for (const [range, start, end] of [
      ['bytes=0-4', 0, 4], ['bytes=5-', 5, RESULT.length - 1], ['bytes=-5', RESULT.length - 5, RESULT.length - 1],
      ['bytes=0-99999', 0, RESULT.length - 1],
    ] as const) {
      const reply = await call(context, 'GET', `${base}/result`, { headers: { Range: range } })
      expect(reply.status).toBe(206)
      expect(reply.bytes).toEqual(RESULT.subarray(start, end + 1))
      expect(reply.headers['content-range']).toBe(`bytes ${start}-${end}/${RESULT.length}`)
      expect(reply.headers['content-length']).toBe(String(end - start + 1))
    }
    for (const range of ['bytes=99999-', 'bytes=1-0', 'bytes=-0', 'bytes=0-1,4-5', 'items=0-1', 'bytes=9007199254740992-']) {
      const reply = await call(context, 'GET', `${base}/result`, { headers: { Range: range } })
      expect(reply.status).toBe(416)
      expect(reply.headers['content-range']).toBe(`bytes */${RESULT.length}`)
    }
    const head = await call(context, 'HEAD', `${base}/result`, { headers: { Range: 'bytes=0-4' } })
    expect(head.status).toBe(200)
    expect(head.bytes.length).toBe(0)
    expect(head.headers['content-length']).toBe(String(RESULT.length))
    expect((await call(context, 'GET', `${base}/result`, { headers: { Range: 'bytes=0-4', 'If-Range': '"unknown"' } })).status).toBe(200)
  })

  it('fails and cleans inconsistent uploads and rejects descriptor expansion before admission', async () => {
    const context = await setup()
    const created = await create(context)
    const base = `${NATIVE_API}/jobs/${created.job.id}`
    const invalid = await call(context, 'PUT', `${base}/inputs/${created.slots[0]?.id}`, {
      body: PDF, headers: { 'Content-Type': 'application/pdf' }, length: null,
    })
    expect(invalid.status).toBe(400)
    const state = (await call(context, 'GET', base)).json()
    expect(state).toMatchObject({ state: 'failed', cleanupConfirmed: true })
    expect(context.jobs.accounting.slots).toBe(0)
    const oversized = await call(context, 'POST', `${NATIVE_API}/jobs`, {
      headers: { 'Content-Type': 'application/json' }, body: ' '.repeat(16 * 1024 + 1),
    })
    expect(oversized.status).toBe(400)
    expect(context.jobs.accounting.slots).toBe(0)
    const injected = await call(context, 'POST', `${NATIVE_API}/jobs`, {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'extract', inputs: [{ bytes: PDF.length, filename: '../../private.pdf' }], pages: [1] }),
    })
    expect(injected.status).toBe(400)
  })

  it('cleans an actually disconnected HTTP upload without waiting for the wall deadline', async () => {
    const context = await setup()
    const created = await create(context)
    const base = `${NATIVE_API}/jobs/${created.job.id}`
    const upload = request({
      host: '127.0.0.1', port: context.port, method: 'PUT', path: `${base}/inputs/${created.slots[0]?.id}`,
      headers: {
        Authorization: `Bearer ${OWNER}`, [NATIVE_HEADER]: '1', Origin: `http://${context.host}`,
        'Content-Type': 'application/pdf', 'Content-Length': PDF.length,
      },
    })
    const closed = new Promise<void>((resolve) => {
      upload.once('error', () => resolve())
      upload.once('close', () => resolve())
    })
    upload.write(PDF.subarray(0, 5))
    await new Promise((resolve) => setTimeout(resolve, 20))
    upload.destroy()
    await closed
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const state = (await call(context, 'GET', base)).json()
      if (isNativeStatus(state) && state.cleanupConfirmed) {
        expect(state).toMatchObject({ state: 'failed', error: { code: 'upload_incomplete' } })
        expect(context.jobs.accounting.reservedBytes).toBe(0)
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 2))
    }
    throw new Error('Disconnected upload did not clean up')
  })
})

describe('range bounds', () => {
  it('clips an overlong suffix but refuses empty-file ranges and unsafe integers', () => {
    expect(singleRange('bytes=-100', 5)).toEqual({ start: 0, end: 4 })
    expect(() => singleRange('bytes=0-', 0)).toThrow()
    expect(() => singleRange('bytes=1-9007199254740992', 10)).toThrow()
  })
})
