import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { isNativeCreateResponse, isNativeStatus, NATIVE_API, NATIVE_HEADER } from '../../shared/native-pdf.ts'
import { markerPdf } from './pdf-fixtures.ts'

const origin = `http://127.0.0.1:${process.env.JELLYBOX_HOST_PORT || '8080'}`
const signal = AbortSignal.timeout(35_000)
const token = randomBytes(32).toString('base64url')

async function request(path, status, { method = 'GET', type, body } = {}) {
  const headers = path.startsWith(NATIVE_API)
    ? { [NATIVE_HEADER]: '1', Authorization: `Bearer ${token}` }
    : {}
  if (method !== 'GET') headers.Origin = origin
  if (type) headers['Content-Type'] = type
  const response = await fetch(`${origin}${path}`, { signal, method, headers, body })
  if (response.status !== status) {
    throw new Error(`${method} ${path}: expected ${status}, got ${response.status}: ${await response.text()}`)
  }
  return response
}

assert.equal(await (await request('/healthz', 200)).text(), 'ok\n')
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
const deleted = await (await request(job, 200, { method: 'DELETE' })).json()
assert.equal(deleted.cleanupConfirmed, true)
console.log('Healthy runtime; native PDF extraction, download, and cleanup succeeded.')
