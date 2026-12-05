import { lstat, unlink } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import { createNativeServer, parsePublicOrigin } from './http.js'
import { NativeJobs } from './jobs.js'
import type { McpHttpHandler } from './mcp.js'
import { PdfWorker } from './pdf-proxy.js'
import { assertNativeRuntime, runQpdfJob } from './qpdf.js'
import { PrivateSpool } from './spool.js'
import { NativePdfError } from '../shared/native-pdf.js'

function log(event: string) {
  process.stderr.write(`${JSON.stringify({ event })}\n`)
}

const require = createRequire(import.meta.url)
const PDF_SOCKET = '/run/jellybox-worker/pdf.sock'

function createMcpHttpHandler(): McpHttpHandler {
  const bundle: { createMcpHttpHandler: () => McpHttpHandler } = require('../mcp/http.js')
  return bundle.createMcpHttpHandler()
}

function hasCode(error: unknown, code: string) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code
}

async function clearStaleSocket() {
  try {
    if (!(await lstat(PDF_SOCKET)).isSocket()) throw new Error('The PDF worker path is not a socket.')
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return
    throw error
  }
  await new Promise<void>((resolve, reject) => {
    const probe = createConnection(PDF_SOCKET, () => {
      probe.destroy()
      reject(new Error('A PDF worker is already listening.'))
    })
    probe.setTimeout(1500, () => probe.destroy(new Error('Timed out checking the existing PDF worker socket.')))
    probe.on('error', (error) => { if (hasCode(error, 'ECONNREFUSED')) resolve(); else reject(error) })
  })
  await unlink(PDF_SOCKET)
}

async function start() {
  process.umask(0o077)
  const mode = process.env.JELLYBOX_MODE ?? 'local'
  if (mode !== 'local' && mode !== 'lan' && mode !== 'pdf-worker') throw new Error('Invalid JELLYBOX_MODE.')
  const portText = process.env.PORT ?? '8080'
  const bind = process.env.JELLYBOX_BIND ?? '127.0.0.1'
  if (!/^[1-9]\d{0,4}$/.test(portText) || Number(portText) > 65535 || !['127.0.0.1', '::1', '0.0.0.0'].includes(bind)) {
    throw new NativePdfError('native_unavailable')
  }
  const assetsRoot = join(process.cwd(), 'dist')
  let jobs: NativeJobs | undefined
  let server: Awaited<ReturnType<typeof createNativeServer>>
  if (mode === 'lan') {
    const publicOrigin = parsePublicOrigin(process.env.JELLYBOX_PUBLIC_ORIGIN)
    server = await createNativeServer({
      assetsRoot, publicOrigin, worker: new PdfWorker(PDF_SOCKET, publicOrigin),
      createMcpHandler: createMcpHttpHandler, mcpConnectionKey: process.env.JELLYBOX_MCP_TOKEN || undefined, log,
    })
  } else {
    const publicOrigin = mode === 'pdf-worker' ? parsePublicOrigin(process.env.JELLYBOX_PUBLIC_ORIGIN) : undefined
    await assertNativeRuntime()
    const spool = new PrivateSpool(process.env.JELLYBOX_SPOOL ?? '/var/lib/jellybox/jobs')
    await spool.initialize()
    jobs = new NativeJobs(spool, runQpdfJob, log)
    server = mode === 'pdf-worker'
      ? await createNativeServer({ jobs, publicOrigin, log })
      : await createNativeServer({ assetsRoot, jobs, createMcpHandler: createMcpHttpHandler, log })
  }
  if (mode === 'pdf-worker') await clearStaleSocket()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    const ready = () => { server.removeListener('error', reject); resolve() }
    if (mode === 'pdf-worker') server.listen(PDF_SOCKET, ready)
    else server.listen(Number(portText), bind, ready)
  })
  log('native_ready')
  let closing = false
  const stop = () => {
    if (closing) return
    closing = true
    const stopped = new Promise<void>((resolve) => server.close(() => resolve()))
    void (async () => {
      try { await jobs?.close() } catch { log('native_cleanup_failed'); process.exitCode = 1 }
      server.closeAllConnections()
      await stopped
      log('native_stopped')
    })()
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}

void start().catch((error: unknown) => {
  log('native_startup_failed')
  if (error instanceof Error && !(error instanceof NativePdfError)) process.stderr.write(`${error.message}\n`)
  process.exitCode = 1
})
