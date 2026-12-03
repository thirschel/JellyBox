import { assertWellFormed } from './text'

export const UTF8_TEXT_LIMIT = 100_000
export const UTF8_BYTE_LIMIT = 100_000
export const UTF8_BYTE_INPUT_LIMIT = 1_000_000

export function isAsciiWhitespace(code: number): boolean {
  return code === 0x20 || (code >= 0x09 && code <= 0x0d)
}

export function assertByteInputLength(text: string): void {
  if (text.length > UTF8_BYTE_INPUT_LIMIT) {
    throw new Error('Byte decoding accepts at most 1,000,000 UTF-16 code units, including whitespace. Use a smaller input.')
  }
}

export function encodeUtf8Bytes(text: string): Uint8Array {
  if (text.length > UTF8_TEXT_LIMIT) {
    throw new Error('UTF-8 byte encoding accepts at most 100,000 UTF-16 code units of text. Use less text.')
  }
  assertWellFormed(text)
  const bytes = new TextEncoder().encode(text)
  if (bytes.length > UTF8_BYTE_LIMIT) {
    throw new Error('UTF-8 byte encoding accepts at most 100,000 UTF-8 bytes. Use less text.')
  }
  return bytes
}

export function decodeUtf8Bytes(bytes: Uint8Array): string {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  try {
    return decoder.decode(bytes)
  } catch {
    throw new Error('The decoded bytes are not valid UTF-8 text. This tool cannot decode binary files.')
  }
}
