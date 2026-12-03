import { assertByteInputLength, decodeUtf8Bytes, encodeUtf8Bytes, isAsciiWhitespace, UTF8_BYTE_LIMIT } from './utf8-bytes'

export function encodeDecimal(text: string): string {
  return Array.from(encodeUtf8Bytes(text), (byte) => byte.toString(10)).join(' ')
}

export function decodeDecimal(text: string): string {
  assertByteInputLength(text)
  const bytes = new Uint8Array(Math.min(UTF8_BYTE_LIMIT, Math.ceil(text.length / 2)))
  let byteCount = 0
  for (let index = 0; index < text.length;) {
    if (isAsciiWhitespace(text.charCodeAt(index))) {
      index += 1
      continue
    }
    const start = index
    while (index < text.length && !isAsciiWhitespace(text.charCodeAt(index))) index += 1
    const token = text.slice(start, index)
    if (/[^0-9]/.test(token)) {
      throw new Error('Enter decimal byte integers (0-255) separated by ASCII whitespace. Signs, fractions, prefixes, and other separators are not supported.')
    }
    const byte = Number.parseInt(token, 10)
    if (byte > 255) {
      throw new Error('Each decimal byte must be between 0 and 255 inclusive.')
    }
    if (byteCount === UTF8_BYTE_LIMIT) {
      throw new Error('Decimal decoding accepts at most 100,000 UTF-8 bytes. Use fewer byte tokens.')
    }
    bytes[byteCount] = byte
    byteCount += 1
  }
  return decodeUtf8Bytes(bytes.subarray(0, byteCount))
}
