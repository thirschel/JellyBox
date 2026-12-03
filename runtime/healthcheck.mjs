import { get } from 'node:http'

const port = Number(process.env.PORT ?? '8080')
if (!Number.isInteger(port) || port < 1 || port > 65535) process.exit(1)

const request = get({
  hostname: '127.0.0.1',
  port,
  path: '/healthz',
  timeout: 2_000,
}, (response) => {
  let body = ''
  response.setEncoding('utf8')
  response.on('data', (chunk) => {
    body += chunk
    if (body.length > 3) request.destroy(new Error('Unexpected health response'))
  })
  response.on('end', () => {
    process.exitCode = response.statusCode === 200 && body === 'ok\n' ? 0 : 1
  })
  response.on('error', () => { process.exitCode = 1 })
})
request.on('timeout', () => request.destroy(new Error('Health check timed out')))
request.on('error', () => { process.exitCode = 1 })
