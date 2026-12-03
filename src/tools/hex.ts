import { assertWellFormed } from './text'

export const HEX_BYTE_LIMIT = 1_000_000
export const HEX_INPUT_LIMIT = HEX_BYTE_LIMIT * 2
const ENCODE_LIMIT_MESSAGE = 'UTF-8 hex encoding accepts at most 1,000,000 UTF-8 bytes (2,000,000 output hex digits). Use less text.'
const HEX_PAIR = /^[0-9a-f]{2}$/i

export function encodeHex(text: string): string {
  if (text.length > HEX_BYTE_LIMIT) throw new Error(ENCODE_LIMIT_MESSAGE)
  assertWellFormed(text)
  const bytes = new TextEncoder().encode(text)
  if (bytes.length > HEX_BYTE_LIMIT) throw new Error(ENCODE_LIMIT_MESSAGE)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function decodeHex(text: string): string {
  if (text.length > HEX_INPUT_LIMIT) {
    throw new Error('Hex decoding accepts at most 2,000,000 UTF-16 code units, including whitespace. Use a smaller input.')
  }
  const bytes = new Uint8Array(Math.floor(text.length / 2))
  let byteCount = 0
  for (let index = 0; index < text.length;) {
    const code = text.charCodeAt(index)
    if (code === 0x20 || (code >= 0x09 && code <= 0x0d)) {
      index += 1
      continue
    }
    const pair = text.slice(index, index + 2)
    if (!HEX_PAIR.test(pair)) {
      throw new Error('Enter complete hex byte pairs (00-ff), optionally separated by ASCII whitespace. Prefixes such as 0x and other separators are not supported.')
    }
    bytes[byteCount] = Number.parseInt(pair, 16)
    byteCount += 1
    index += 2
  }
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  try {
    return decoder.decode(bytes.subarray(0, byteCount))
  } catch {
    throw new Error('The decoded bytes are not valid UTF-8 text. This tool cannot decode binary files.')
  }
}
