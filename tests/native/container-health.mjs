// Run with node --test inside the production image; see docs/container-footprint.md.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'

test('container probe requires HTTP 200 and exactly three healthy body bytes', async () => {
  let status = 200
  let body = 'ok\n'
  let length = 3
  const server = createServer((request, response) => {
    assert.equal(request.url, '/healthz')
    response.writeHead(status, { 'Content-Length': length }).end(body)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    for (const [code, text, declared, expectedExit] of [
      [200, 'ok\n', 3, 0], [503, 'ok\n', 3, 1], [200, 'no\n', 3, 1],
      [200, 'ok', 3, 1], [200, 'ok\n\0', 3, 1], [200, 'ok\n', 4, 1],
    ]) {
      status = code
      body = text
      length = declared
      const probe = spawn('/bin/bash', ['/app/runtime/healthcheck.sh'], {
        env: { ...process.env, PORT: String(server.address().port) }, timeout: 3000,
      })
      assert.equal((await once(probe, 'close'))[0], expectedExit)
    }
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})
