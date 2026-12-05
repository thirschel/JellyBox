import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { MCP_PATH, MCP_SETTINGS_HEADER, MCP_SETTINGS_PATH } from '../../shared/mcp.ts'
import { isNativeCreateResponse, isNativeStatus, NATIVE_API, NATIVE_HEADER } from '../../shared/native-pdf.ts'
import { markerPdf } from './pdf-fixtures.ts'

const lan = process.env.JELLYBOX_LAN_IP
const origin = process.env.JELLYBOX_PUBLIC_ORIGIN ?? `http://${lan || '127.0.0.1'}:${process.env.JELLYBOX_HOST_PORT || '8080'}`
const signal = AbortSignal.timeout(35_000)
const token = randomBytes(32).toString('base64url')

async function request(path, status, { method = 'GET', type, body, overrides } = {}) {
  const headers = path.startsWith(NATIVE_API)
    ? { [NATIVE_HEADER]: '1', Authorization: `Bearer ${token}` }
    : {}
  if (method !== 'GET') headers.Origin = origin
  if (type) headers['Content-Type'] = type
  const response = await fetch(`${origin}${path}`, { signal, method, headers: { ...headers, ...overrides }, body })
  if (response.status !== status) {
    throw new Error(`${method} ${path}: expected ${status}, got ${response.status}: ${await response.text()}`)
  }
  return response
}

assert.equal(await (await request('/healthz', 200)).text(), 'ok\n')
const page = await request('/', 200)
assert.match(page.headers.get('content-type'), /^text\/html/)
await page.body.cancel()
if (lan) {
  const key = process.env.JELLYBOX_MCP_TOKEN
  await (await request(MCP_PATH, key ? 401 : 404)).text()
  await (await request(MCP_SETTINGS_PATH, 404, { overrides: { [MCP_SETTINGS_HEADER]: '1' } })).text()
  if (key) {
    const headers = {
      Authorization: `Bearer ${key}`, Accept: 'application/json, text/event-stream',
      'Mcp-Protocol-Version': '2025-11-25',
    }
    const response = await request(MCP_PATH, 200, {
      method: 'POST', type: 'application/json', overrides: headers,
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'base32', arguments: { direction: 'decode', text: 'MZXW6===' } },
      }),
    })
    const body = await response.text()
    const message = JSON.parse(/^data: (.+)$/m.exec(body)?.[1] ?? body)
    assert.equal(message.id, 1)
    assert.equal(message.result.content[0].text, 'foo')
  }
  await (await request(`${NATIVE_API}/jobs`, 403, { method: 'POST', overrides: { Origin: 'http://other.invalid' } })).text()
}
const input = markerPdf(['ALPHA', 'BETA'])
const created = await (await request(`${NATIVE_API}/jobs`, 201, {
  method: 'POST',
  type: 'application/json',
  body: JSON.stringify({ operation: 'extract', inputs: [{ bytes: input.length }], pages: [2] }),
})).json()
assert.ok(isNativeCreateResponse(created), 'Invalid job creation response')
const job = `${NATIVE_API}/jobs/${created.job.id}`
await (await request(`${job}/inputs/${created.slots[0].id}`, 200, {
  method: 'PUT', type: 'application/pdf', body: input,
})).json()
await (await request(`${job}/run`, 202, { method: 'POST' })).json()

let state
do {
  state = await (await request(job, 200)).json()
  assert.ok(isNativeStatus(state), 'Invalid job status')
  if (state.state !== 'queued' && state.state !== 'running') break
  await sleep(100, undefined, { signal })
} while (true)
assert.equal(state.state, 'complete', JSON.stringify(state.error))
assert.equal(state.result.pages, 1)
assert.deepEqual(state.result.inputPages, [2])
const result = await request(`${job}/result`, 200)
assert.equal(result.headers.get('content-type'), 'application/pdf')
const pdf = Buffer.from(await result.arrayBuffer())
assert.equal(pdf.length, state.result.bytes)
assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
const part = await request(`${job}/result`, 206, { overrides: { Range: 'bytes=0-4' } })
assert.equal(part.headers.get('content-range'), `bytes 0-4/${pdf.length}`)
assert.equal(await part.text(), '%PDF-')
assert.equal((await request(`${job}/result`, 200, { method: 'HEAD' })).headers.get('content-length'), String(pdf.length))
await (await request(`${job}/result`, 404, {
  overrides: { Authorization: `Bearer ${randomBytes(32).toString('base64url')}` },
})).text()
const deleted = await (await request(job, 200, { method: 'DELETE' })).json()
assert.equal(deleted.cleanupConfirmed, true)
console.log('Healthy runtime; native PDF extraction, download, and cleanup succeeded.')
