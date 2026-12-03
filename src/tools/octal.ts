import { assertByteInputLength, decodeUtf8Bytes, encodeUtf8Bytes, isAsciiWhitespace, UTF8_BYTE_LIMIT } from './utf8-bytes'

export function encodeOctal(text: string): string {
  return Array.from(encodeUtf8Bytes(text), (byte) => byte.toString(8).padStart(3, '0')).join(' ')
}

export function decodeOctal(text: string): string {
  assertByteInputLength(text)
  const bytes = new Uint8Array(Math.min(UTF8_BYTE_LIMIT, Math.ceil(text.length / 4)))
  let byteCount = 0
  for (let index = 0; index < text.length;) {
    if (isAsciiWhitespace(text.charCodeAt(index))) {
      index += 1
      continue
    }
    const start = index
    while (index < text.length && !isAsciiWhitespace(text.charCodeAt(index))) index += 1
    const token = text.slice(start, index)
    if (token.length !== 3 || /[^0-7]/.test(token)) {
      throw new Error('Enter exactly three octal digits per byte (000-377), separated by ASCII whitespace. Prefixes and adjacent tokens are not supported.')
    }
    const byte = Number.parseInt(token, 8)
    if (byte > 255) {
      throw new Error('Each octal byte must be between 000 and 377 inclusive.')
    }
    if (byteCount === UTF8_BYTE_LIMIT) {
      throw new Error('Octal decoding accepts at most 100,000 UTF-8 bytes. Use fewer byte tokens.')
    }
    bytes[byteCount] = byte
    byteCount += 1
  }
  return decodeUtf8Bytes(bytes.subarray(0, byteCount))
}
