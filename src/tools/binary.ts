import { assertByteInputLength, decodeUtf8Bytes, encodeUtf8Bytes, isAsciiWhitespace, UTF8_BYTE_LIMIT } from './utf8-bytes'

export { UTF8_TEXT_LIMIT as BINARY_TEXT_LIMIT, UTF8_BYTE_LIMIT as BINARY_BYTE_LIMIT, UTF8_BYTE_INPUT_LIMIT as BINARY_INPUT_LIMIT } from './utf8-bytes'
const BINARY_BYTE = /^[01]{8}$/

export function encodeBinary(text: string): string {
  return Array.from(encodeUtf8Bytes(text), (byte) => byte.toString(2).padStart(8, '0')).join(' ')
}

export function decodeBinary(text: string): string {
  assertByteInputLength(text)
  const bytes = new Uint8Array(Math.min(UTF8_BYTE_LIMIT, Math.floor(text.length / 8)))
  let byteCount = 0
  for (let index = 0; index < text.length;) {
    if (isAsciiWhitespace(text.charCodeAt(index))) {
      index += 1
      continue
    }
    const group = text.slice(index, index + 8)
    if (!BINARY_BYTE.test(group)) {
      throw new Error('Enter complete eight-bit byte groups (00000000-11111111), adjacent or separated by ASCII whitespace. Whitespace cannot split a byte; prefixes and other separators are not supported.')
    }
    if (byteCount === UTF8_BYTE_LIMIT) {
      throw new Error('Binary decoding accepts at most 100,000 UTF-8 bytes. Use fewer byte groups.')
    }
    bytes[byteCount] = Number.parseInt(group, 2)
    byteCount += 1
    index += 8
  }
  return decodeUtf8Bytes(bytes.subarray(0, byteCount))
}
