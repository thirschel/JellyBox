export type JsonMode = 'format' | 'minify' | 'validate'
export type JsonIndent = '2' | '4' | 'tab'
export type Direction = 'encode' | 'decode'
export type Base64Variant = 'standard' | 'url'
export type CaseMode = 'lower' | 'upper' | 'title' | 'camel' | 'snake' | 'kebab' | 'constant' | 'dot' | 'pascal' | 'path'
export type LineSort = 'none' | 'ascending' | 'descending'

export interface CleanupOptions {
  trimLines: boolean
  collapseSpaces: boolean
  removeBlankLines: boolean
  deduplicate: boolean
  sort: LineSort
}

export const DEFAULT_CLEANUP_OPTIONS: CleanupOptions = {
  trimLines: true, collapseSpaces: false, removeBlankLines: false, deduplicate: false, sort: 'none',
}

export function assertWellFormed(text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        throw new Error('The input contains an unpaired Unicode surrogate. Replace it with valid Unicode text.')
      }
      index += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new Error('The input contains an unpaired Unicode surrogate. Replace it with valid Unicode text.')
    }
  }
}

export function transformJson(text: string, mode: JsonMode, indent: JsonIndent = '2'): string {
  if (!text.trim()) throw new Error('Enter a JSON value, object, or array.')
  try {
    JSON.parse(text)
  } catch (error) {
    throw new Error(`Invalid JSON: ${error instanceof Error ? error.message : 'Check the JSON syntax.'}`)
  }
  if (mode === 'validate') return text

  // Format the validated tokens rather than reserializing numbers or duplicate keys.
  const tokens = text.match(/"(?:\\.|[^"\\])*"|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}[\],:]/g)
  if (!tokens) throw new Error('No JSON tokens were found.')
  if (mode === 'minify') return tokens.join('')

  const unit = indent === 'tab' ? '\t' : ' '.repeat(Number(indent))
  const parts: string[] = []
  let outputLength = 0
  function reserve(length: number) {
    if (outputLength + length > 8_000_000) {
      throw new Error('Formatted JSON would exceed 8 million code units. Use minify or validate, or reduce the input.')
    }
    outputLength += length
  }
  function append(value: string) {
    reserve(value.length)
    parts.push(value)
  }
  let depth = 0
  function newline() {
    reserve(1 + unit.length * depth)
    parts.push('\n', unit.repeat(depth))
  }
  tokens.forEach((token, index) => {
    const previous = tokens[index - 1]
    const next = tokens[index + 1]
    if (token === '{' || token === '[') {
      append(token)
      depth += 1
      if (next !== '}' && next !== ']') newline()
    } else if (token === '}' || token === ']') {
      depth -= 1
      if (previous !== '{' && previous !== '[') newline()
      append(token)
    } else if (token === ',') {
      append(',')
      newline()
    } else if (token === ':') {
      append(': ')
    } else {
      append(token)
    }
  })
  return parts.join('')
}

export function encodeBase64(text: string): string {
  assertWellFormed(text)
  const bytes = new TextEncoder().encode(text)
  const chunks: string[] = []
  for (let index = 0; index < bytes.length; index += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(index, index + 8192)))
  }
  return btoa(chunks.join(''))
}

export function decodeBase64(text: string): string {
  const normalized = text.replace(/[ \t\r\n]/g, '')
  if (normalized.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    throw new Error('Enter standard Base64 with correct "=" padding. URL-safe "-" and "_" are not supported.')
  }
  const binary = atob(normalized)
  if (btoa(binary) !== normalized) {
    throw new Error('The Base64 contains non-zero padding bits. Check the encoded value.')
  }
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new Error('The decoded bytes are not valid UTF-8 text. This tool cannot decode binary files.')
  }
}

export function encodeBase64Url(text: string): string {
  return encodeBase64(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function decodeBase64Url(text: string): string {
  const normalized = text.replace(/[ \t\r\n]/g, '')
  const remainder = normalized.length % 4
  if (remainder === 1 || !/^[A-Za-z0-9_-]*={0,2}$/.test(normalized)
    || (normalized.includes('=') && remainder !== 0)) {
    throw new Error('Enter Base64URL using "-" and "_" with no padding or correct "=" padding. Standard "+" and "/" are not supported.')
  }
  const standard = normalized.replaceAll('-', '+').replaceAll('_', '/')
  return decodeBase64(standard + '='.repeat((4 - remainder) % 4))
}

export function transformUrl(text: string, direction: Direction): string {
  assertWellFormed(text)
  try {
    return direction === 'encode' ? encodeURIComponent(text) : decodeURIComponent(text)
  } catch {
    throw new Error('Invalid URL component. Check percent escapes and UTF-8 bytes; "+" does not mean a space here.')
  }
}

export function countText(text: string) {
  assertWellFormed(text)
  return {
    words: text.match(/\S+/gu)?.length ?? 0,
    characters: Array.from(text).length,
    bytes: new TextEncoder().encode(text).length,
    lines: text.length === 0 ? 0 : text.split(/\r\n|\r|\n/).length,
  }
}

function capitalize(word: string): string {
  const [first, ...rest] = Array.from(word)
  return first ? first.toUpperCase() + rest.join('') : ''
}

export function convertCase(text: string, mode: CaseMode): string {
  if (mode === 'lower') return text.toLowerCase()
  if (mode === 'upper') return text.toUpperCase()
  if (mode === 'title') {
    return text.toLowerCase().replace(/\p{L}[\p{L}\p{M}\p{N}'\u2019]*/gu, capitalize)
  }
  const words = text
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu)
    ?.map((word) => word.toLowerCase()) ?? []

  if (mode === 'snake') return words.join('_')
  if (mode === 'kebab') return words.join('-')
  if (mode === 'constant') return words.join('_').toUpperCase()
  if (mode === 'dot') return words.join('.')
  if (mode === 'pascal') return words.map(capitalize).join('')
  if (mode === 'path') return words.join('/')
  return words.map((word, index) => index === 0 ? word : capitalize(word)).join('')
}

export function cleanupText(text: string, options: CleanupOptions): string {
  let lines = text.split(/\r\n|\r|\n/)
  if (options.trimLines) lines = lines.map((line) => line.trim())
  if (options.collapseSpaces) lines = lines.map((line) => line.replace(/[ \t]+/g, ' '))
  if (options.removeBlankLines) lines = lines.filter((line) => line.trim().length > 0)
  if (options.deduplicate) lines = [...new Set(lines)]
  if (options.sort !== 'none') {
    const direction = options.sort === 'ascending' ? 1 : -1
    lines.sort((left, right) => left < right ? -direction : left > right ? direction : 0)
  }
  return lines.join('\n')
}
