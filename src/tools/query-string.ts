import { assertWellFormed } from './text'

export type QueryStringMode = 'parse' | 'build'
export const QUERY_INPUT_LIMIT = 100_000
export const QUERY_OUTPUT_LIMIT = 500_000
export const QUERY_PAIR_LIMIT = 1_000

function decodePart(input: string, pair: number): string {
  try {
    return decodeURIComponent(input.replace(/\+/g, ' '))
  } catch {
    throw new Error(`Query pair ${pair} has invalid percent escapes or UTF-8. Check each %HH escape and encoded UTF-8 sequence.`)
  }
}

function parseQuery(input: string): string {
  const query = input.startsWith('?') ? input.slice(1) : input
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(query.trimStart())) {
    throw new Error('Enter query text, not a full URL. Copy only the query after "?"; percent-encode a URL-like leading key if it is intentional.')
  }
  const pairs: [string, string][] = []
  for (const segment of query.split('&')) {
    if (!segment) continue
    if (pairs.length === QUERY_PAIR_LIMIT) {
      throw new Error('Query strings accept at most 1,000 key/value pairs. Use fewer pairs.')
    }
    const equals = segment.indexOf('=')
    const key = equals === -1 ? segment : segment.slice(0, equals)
    const value = equals === -1 ? '' : segment.slice(equals + 1)
    pairs.push([decodePart(key, pairs.length + 1), decodePart(value, pairs.length + 1)])
  }
  return JSON.stringify(pairs, null, 2)
}

function checkJsonDepth(input: string): void {
  let depth = 0
  let inString = false
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index]
    if (inString) {
      if (character === '\\') index += 1
      else if (character === '"') inString = false
    } else if (character === '"') {
      inString = true
    } else if (character === '[' || character === '{') {
      depth += 1
      if (depth > 2) {
        throw new Error('Builder JSON accepts at most 2 container levels: an array of [key, value] string pairs.')
      }
    } else if (character === ']' || character === '}') {
      depth -= 1
    }
  }
}

function buildQuery(input: string): string {
  checkJsonDepth(input)
  let pairs: unknown
  try {
    pairs = JSON.parse(input)
  } catch {
    throw new Error('Invalid JSON. Enter an array of two-string [key, value] pairs.')
  }
  if (!Array.isArray(pairs)) {
    throw new Error('Enter a JSON array of two-string [key, value] pairs, not an object or scalar.')
  }
  if (pairs.length > QUERY_PAIR_LIMIT) {
    throw new Error('Query strings accept at most 1,000 key/value pairs. Use fewer pairs.')
  }
  const parameters = new URLSearchParams()
  for (let index = 0; index < pairs.length; index += 1) {
    const pair: unknown = pairs[index]
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') {
      throw new Error(`Query pair ${index + 1} must be an array of exactly two strings: [key, value]. Values are not coerced.`)
    }
    assertWellFormed(pair[0])
    assertWellFormed(pair[1])
    parameters.append(pair[0], pair[1])
  }
  return parameters.toString()
}

export function convertQueryString(input: string, mode: QueryStringMode): string {
  if (input.length > QUERY_INPUT_LIMIT) {
    throw new Error('Query strings accept at most 100,000 UTF-16 code units of input. Use a smaller input.')
  }
  assertWellFormed(input)
  const output = mode === 'parse' ? parseQuery(input) : buildQuery(input)
  if (output.length > QUERY_OUTPUT_LIMIT) {
    throw new Error('Converted query output would exceed 500,000 UTF-16 code units. Use a smaller input.')
  }
  return output
}
