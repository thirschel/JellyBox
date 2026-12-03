export type ReferenceMode = 'mime' | 'extension' | 'status' | 'method'

const MEDIA_TYPES = [
  { mimeType: 'application/octet-stream', extensions: ['bin'] },
  { mimeType: 'application/gzip', extensions: ['gz'] },
  { mimeType: 'application/json', extensions: ['json'] },
  { mimeType: 'application/ld+json', extensions: ['jsonld'] },
  { mimeType: 'application/pdf', extensions: ['pdf'] },
  { mimeType: 'application/zip', extensions: ['zip'] },
  { mimeType: 'application/wasm', extensions: ['wasm'] },
  { mimeType: 'application/xml', extensions: ['xml'] },
  { mimeType: 'application/x-www-form-urlencoded', extensions: [] },
  { mimeType: 'multipart/form-data', extensions: [] },
  { mimeType: 'text/plain', extensions: ['txt'] },
  { mimeType: 'text/html', extensions: ['html', 'htm'] },
  { mimeType: 'text/css', extensions: ['css'] },
  { mimeType: 'text/csv', extensions: ['csv'] },
  { mimeType: 'text/javascript', extensions: ['js', 'mjs'] },
  { mimeType: 'text/markdown', extensions: ['md', 'markdown'] },
  { mimeType: 'text/xml', extensions: ['xml'] },
  { mimeType: 'image/avif', extensions: ['avif'] },
  { mimeType: 'image/gif', extensions: ['gif'] },
  { mimeType: 'image/jpeg', extensions: ['jpg', 'jpeg'] },
  { mimeType: 'image/png', extensions: ['png'] },
  { mimeType: 'image/svg+xml', extensions: ['svg'] },
  { mimeType: 'image/webp', extensions: ['webp'] },
  { mimeType: 'audio/mpeg', extensions: ['mp3'] },
  { mimeType: 'audio/ogg', extensions: ['oga', 'ogg'] },
  { mimeType: 'video/mp4', extensions: ['mp4'] },
  { mimeType: 'video/webm', extensions: ['webm'] },
] as const

const STATUS_CODES = ([
  [100, 'Continue'], [101, 'Switching Protocols'], [103, 'Early Hints'],
  [200, 'OK'], [201, 'Created'], [202, 'Accepted'], [204, 'No Content'], [206, 'Partial Content'],
  [301, 'Moved Permanently'], [302, 'Found'], [303, 'See Other'], [304, 'Not Modified'],
  [307, 'Temporary Redirect'], [308, 'Permanent Redirect'],
  [400, 'Bad Request'], [401, 'Unauthorized'], [403, 'Forbidden'], [404, 'Not Found'],
  [405, 'Method Not Allowed'], [408, 'Request Timeout'], [409, 'Conflict'], [410, 'Gone'],
  [412, 'Precondition Failed'], [413, 'Content Too Large'], [414, 'URI Too Long'],
  [415, 'Unsupported Media Type'], [422, 'Unprocessable Content'], [425, 'Too Early'],
  [429, 'Too Many Requests'], [431, 'Request Header Fields Too Large'], [451, 'Unavailable For Legal Reasons'],
  [500, 'Internal Server Error'], [501, 'Not Implemented'], [502, 'Bad Gateway'],
  [503, 'Service Unavailable'], [504, 'Gateway Timeout'], [505, 'HTTP Version Not Supported'],
] as const).map(([code, phrase]) => ({ code, phrase }))

const METHODS = [
  { method: 'GET', safe: true, idempotent: true },
  { method: 'HEAD', safe: true, idempotent: true },
  { method: 'POST', safe: false, idempotent: false },
  { method: 'PUT', safe: false, idempotent: true },
  { method: 'DELETE', safe: false, idempotent: true },
  { method: 'CONNECT', safe: false, idempotent: false },
  { method: 'OPTIONS', safe: true, idempotent: true },
  { method: 'TRACE', safe: true, idempotent: true },
  { method: 'PATCH', safe: false, idempotent: false },
] as const

export function mimeHttpReference(input: string, mode: ReferenceMode): string {
  if (input.length > 256) {
    throw new Error('MIME/HTTP lookup accepts at most 256 input UTF-16 code units, including surrounding whitespace.')
  }
  const query = input.replace(/^[\x09-\x0d\x20]+|[\x09-\x0d\x20]+$/g, '')
  let normalized = query
  let matches: readonly object[]
  switch (mode) {
    case 'mime':
      if (query && !/^[A-Za-z0-9!#$%&'+.^_`|~-]+\/[A-Za-z0-9!#$%&'+.^_`|~-]+$/.test(query)) {
        throw new Error('Enter one ASCII MIME type/subtype without parameters or wildcards, or leave empty for the bundled MIME table.')
      }
      normalized = query.toLowerCase()
      matches = MEDIA_TYPES.filter((entry) => !query || entry.mimeType === normalized)
      break
    case 'extension':
      if (query && !/^\.?[A-Za-z0-9][A-Za-z0-9+-]*$/.test(query)) {
        throw new Error('Enter one ASCII extension with an optional leading dot, not a filename or path, or leave empty for the bundled MIME table.')
      }
      normalized = query.replace(/^\./, '').toLowerCase()
      matches = MEDIA_TYPES.filter((entry) => !query || entry.extensions.some((extension) => extension === normalized))
      break
    case 'status':
      if (query && !/^[1-5][0-9]{2}$/.test(query)) {
        throw new Error('Enter one three-digit HTTP status code from 100 to 599, or leave empty for the bundled status table.')
      }
      matches = STATUS_CODES.filter((entry) => !query || entry.code === Number(query))
      break
    case 'method':
      if (query && !/^[A-Za-z]+$/.test(query)) {
        throw new Error('Enter one ASCII HTTP method name, or leave empty for the bundled method table.')
      }
      normalized = query.toUpperCase()
      matches = METHODS.filter((entry) => !query || entry.method === normalized)
      break
    default:
      throw new Error('Choose MIME type, file extension, HTTP status, or HTTP method lookup.')
  }
  if (!matches.length) {
    throw new Error('No matching entry in this curated MIME/HTTP reference. It is not a complete registry.')
  }
  const output = JSON.stringify({
    reference: mode,
    datasetDate: '2026-12-03',
    coverage: 'Curated common entries only; not a complete registry.',
    query: normalized || null,
    matches,
  }, null, 2)
  if (output.length > 32_768) {
    throw new Error('The complete MIME/HTTP reference exceeds 32,768 output UTF-16 code units. Nothing was truncated.')
  }
  return output
}
