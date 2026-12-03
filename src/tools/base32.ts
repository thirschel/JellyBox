import { assertWellFormed } from './text'

export const BASE32_BYTE_LIMIT = 1_000_000
export const BASE32_INPUT_LIMIT = 1_600_000
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const ENCODE_LIMIT_MESSAGE = 'Base32 encoding accepts at most 1,000,000 UTF-8 bytes (1,600,000 output characters). Use less text.'
const PADDING_MESSAGE = 'Enter RFC 4648 Base32 (A-Z, 2-7) with correct "=" padding. Unpadded partial blocks and other alphabets are not supported.'
const PADDING_BY_REMAINDER = [0, -1, 6, -1, 4, 3, -1, 1] as const

export function encodeBase32(text: string): string {
  if (text.length > BASE32_BYTE_LIMIT) throw new Error(ENCODE_LIMIT_MESSAGE)
  assertWellFormed(text)
  const bytes = new TextEncoder().encode(text)
  if (bytes.length > BASE32_BYTE_LIMIT) throw new Error(ENCODE_LIMIT_MESSAGE)
  const output = new Uint8Array(Math.ceil(bytes.length / 5) * 8)
  output.fill(0x3d)
  let buffer = 0
  let bits = 0
  let position = 0
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      output[position++] = ALPHABET.charCodeAt((buffer >>> bits) & 31)
    }
  }
  if (bits > 0) output[position] = ALPHABET.charCodeAt((buffer << (5 - bits)) & 31)
  return new TextDecoder().decode(output)
}

export function decodeBase32(text: string): string {
  if (text.length > BASE32_INPUT_LIMIT) {
    throw new Error('Base32 decoding accepts at most 1,600,000 UTF-16 code units, including whitespace. Use a smaller input.')
  }
  const normalized = text.replace(/[ \t\r\n]/g, '')
  if (/[^A-Za-z2-7=]/.test(normalized)) throw new Error(PADDING_MESSAGE)
  const paddingStart = normalized.indexOf('=')
  const dataLength = paddingStart === -1 ? normalized.length : paddingStart
  const padding = normalized.length - dataLength
  if (padding !== PADDING_BY_REMAINDER[dataLength % 8] || /[^=]/.test(normalized.slice(dataLength))) {
    throw new Error(PADDING_MESSAGE)
  }
  const symbols = normalized.slice(0, dataLength).toUpperCase()
  const bytes = new Uint8Array(Math.floor(dataLength * 5 / 8))
  let buffer = 0
  let bits = 0
  let position = 0
  for (let index = 0; index < symbols.length; index += 1) {
    buffer = (buffer << 5) | ALPHABET.indexOf(symbols.charAt(index))
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes[position++] = (buffer >>> bits) & 255
    }
  }
  if ((buffer & ((1 << bits) - 1)) !== 0) {
    throw new Error('The Base32 contains non-zero padding bits. Check the encoded value.')
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new Error('The decoded bytes are not valid UTF-8 text. This tool cannot decode binary files.')
  }
}
