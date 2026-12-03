import { assertWellFormed } from './text'

export const BINARY_TEXT_LIMIT = 100_000
export const BINARY_BYTE_LIMIT = 100_000
export const BINARY_INPUT_LIMIT = 1_000_000
const BINARY_BYTE = /^[01]{8}$/

export function encodeBinary(text: string): string {
  if (text.length > BINARY_TEXT_LIMIT) {
    throw new Error('UTF-8 binary encoding accepts at most 100,000 UTF-16 code units of text. Use less text.')
  }
  assertWellFormed(text)
  const bytes = new TextEncoder().encode(text)
  if (bytes.length > BINARY_BYTE_LIMIT) {
    throw new Error('UTF-8 binary encoding accepts at most 100,000 UTF-8 bytes (899,999 output characters including spaces). Use less text.')
  }
  return Array.from(bytes, (byte) => byte.toString(2).padStart(8, '0')).join(' ')
}

export function decodeBinary(text: string): string {
  if (text.length > BINARY_INPUT_LIMIT) {
    throw new Error('Binary decoding accepts at most 1,000,000 UTF-16 code units, including whitespace. Use a smaller input.')
  }
  const bytes = new Uint8Array(Math.min(BINARY_BYTE_LIMIT, Math.floor(text.length / 8)))
  let byteCount = 0
  for (let index = 0; index < text.length;) {
    const code = text.charCodeAt(index)
    if (code === 0x20 || (code >= 0x09 && code <= 0x0d)) {
      index += 1
      continue
    }
    const group = text.slice(index, index + 8)
    if (!BINARY_BYTE.test(group)) {
      throw new Error('Enter complete eight-bit byte groups (00000000-11111111), adjacent or separated by ASCII whitespace. Whitespace cannot split a byte; prefixes and other separators are not supported.')
    }
    if (byteCount === BINARY_BYTE_LIMIT) {
      throw new Error('Binary decoding accepts at most 100,000 UTF-8 bytes. Use fewer byte groups.')
    }
    bytes[byteCount] = Number.parseInt(group, 2)
    byteCount += 1
    index += 8
  }
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  try {
    return decoder.decode(bytes.subarray(0, byteCount))
  } catch {
    throw new Error('The decoded bytes are not valid UTF-8 text. This tool cannot decode binary files.')
  }
}
