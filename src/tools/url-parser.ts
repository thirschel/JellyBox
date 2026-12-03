import { assertWellFormed } from './text'

export const URL_PARSER_INPUT_LIMIT = 65_536
export const URL_PARSER_OUTPUT_LIMIT = 500_000

export function parseHttpUrl(input: string): URL {
  assertWellFormed(input)
  if (input !== input.trim() || /[\u0000-\u001f\u007f\\]/.test(input)) {
    throw new Error('Remove surrounding whitespace and control characters. Use "/" for separators or "%5C" for a literal backslash.')
  }
  if (!/^https?:\/\/[^/?#]/i.test(input)) {
    throw new Error('Enter an absolute http:// or https:// URL with a hostname. Relative URLs and other schemes are unsupported.')
  }
  if (/%(?![0-9a-f]{2})/i.test(input)) {
    throw new Error('Invalid percent escape. Use "%" followed by two hexadecimal digits, or "%25" for a literal percent sign.')
  }

  try {
    return new URL(input)
  } catch {
    throw new Error('Invalid HTTP(S) URL. Check the hostname, IPv6 brackets, and port (0-65535).')
  }
}

export function parseUrl(input: string): string {
  if (input.length > URL_PARSER_INPUT_LIMIT) {
    throw new Error('URL parsing accepts at most 65,536 UTF-16 code units. Use a shorter URL.')
  }
  const url = parseHttpUrl(input)

  const queryStart = input.indexOf('?')
  const fragmentStart = input.indexOf('#')
  const rawQuery = queryStart !== -1 && (fragmentStart === -1 || queryStart < fragmentStart)
    ? input.slice(queryStart + 1, fragmentStart === -1 ? undefined : fragmentStart)
    : null
  const output = JSON.stringify({
    href: url.href,
    protocol: url.protocol,
    origin: url.origin,
    username: url.username,
    password: url.password,
    host: url.host,
    hostname: url.hostname,
    port: url.port,
    pathname: url.pathname,
    search: url.search,
    rawQuery,
    hash: url.hash,
    queryEntries: Array.from(url.searchParams, ([name, value]) => ({ name, value })),
  }, null, 2)
  if (output.length > URL_PARSER_OUTPUT_LIMIT) {
    throw new Error('Parsed URL JSON would exceed 500,000 UTF-16 code units. Use a shorter URL or fewer query entries.')
  }
  return output
}
