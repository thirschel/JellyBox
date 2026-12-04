import { createRequire } from 'node:module'
import { join } from 'node:path'
import { createNativeServer } from './http.js'
import { NativeJobs } from './jobs.js'
import type { McpHttpHandler } from './mcp.js'
import { assertNativeRuntime, runQpdfJob } from './qpdf.js'
import { PrivateSpool } from './spool.js'
import { NativePdfError } from '../shared/native-pdf.js'

function log(event: string) {
  process.stderr.write(`${JSON.stringify({ event })}\n`)
}

const require = createRequire(import.meta.url)

function createMcpHttpHandler(): McpHttpHandler {
  // Load the bundled SDK only when Settings enables MCP.
  const bundle: { createMcpHttpHandler: () => McpHttpHandler } = require('../mcp/http.js')
  return bundle.createMcpHttpHandler()
}

async function start() {
  process.umask(0o077)
  const portText = process.env.PORT ?? '8080'
  const bind = process.env.JELLYBOX_BIND ?? '127.0.0.1'
  if (!/^[1-9]\d{0,4}$/.test(portText) || Number(portText) > 65535 || !['127.0.0.1', '::1', '0.0.0.0'].includes(bind)) {
    throw new NativePdfError('native_unavailable')
  }
  await assertNativeRuntime()
  const spool = new PrivateSpool(process.env.JELLYBOX_SPOOL ?? '/var/lib/jellybox/jobs')
  await spool.initialize()
  const jobs = new NativeJobs(spool, runQpdfJob, log)
  const server = await createNativeServer({ assetsRoot: join(process.cwd(), 'dist'), jobs, createMcpHandler: createMcpHttpHandler, log })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(Number(portText), bind, () => { server.removeListener('error', reject); resolve() })
  })
  log('native_ready')
  let closing = false
  const stop = () => {
    if (closing) return
    closing = true
    const stopped = new Promise<void>((resolve) => server.close(() => resolve()))
    void (async () => {
      try { await jobs.close() } catch { log('native_cleanup_failed'); process.exitCode = 1 }
      server.closeAllConnections()
      await stopped
      log('native_stopped')
    })()
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}

void start().catch(() => {
  log('native_startup_failed')
  process.exitCode = 1
})
