import { SHA_ALGORITHMS } from './generate'
import type { ShaAlgorithm } from './generate'
import { assertWellFormed } from './text'

export const HMAC_MESSAGE_INPUT_LIMIT = 100_000
export const HMAC_MESSAGE_BYTE_LIMIT = 100_000
export const HMAC_KEY_INPUT_LIMIT = 8_192
export const HMAC_KEY_BYTE_LIMIT = 4_096

export type HmacKeyEncoding = 'utf8' | 'hex' | 'base64'
export interface HmacOptions {
  algorithm: ShaAlgorithm
  key: string
  keyEncoding: HmacKeyEncoding
}

function decodeKey(key: string, encoding: HmacKeyEncoding): Uint8Array<ArrayBuffer> {
  if (!key.length) throw new Error('Enter a nonempty secret key. This HMAC tool does not support empty keys.')
  if (key.length > HMAC_KEY_INPUT_LIMIT) {
    throw new Error('The secret key accepts at most 8,192 raw UTF-16 code units. Use a smaller key.')
  }
  assertWellFormed(key)
  let bytes: Uint8Array<ArrayBuffer>
  switch (encoding) {
    case 'utf8':
      bytes = new TextEncoder().encode(key)
      break
    case 'hex':
      if (key.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(key)) {
        throw new Error('Enter the secret key as complete hex byte pairs, without prefixes, separators, or whitespace.')
      }
      bytes = new Uint8Array(key.length / 2)
      for (let index = 0; index < bytes.length; index += 1) {
        bytes[index] = Number.parseInt(key.slice(index * 2, index * 2 + 2), 16)
      }
      break
    case 'base64': {
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(key)) {
        throw new Error('Enter the secret key as standard Base64 with correct "=" padding and no whitespace.')
      }
      const binary = atob(key)
      if (btoa(binary) !== key) {
        throw new Error('The Base64 secret key contains nonzero padding bits. Use canonical standard Base64.')
      }
      bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
      break
    }
    default:
      throw new Error('Choose UTF-8, hex, or standard Base64 for the secret key.')
  }
  if (bytes.length > HMAC_KEY_BYTE_LIMIT) {
    throw new Error('The secret key accepts at most 4,096 decoded bytes. Use a smaller key.')
  }
  return bytes
}

export async function generateHmac(
  message: string,
  options: HmacOptions,
  cryptoApi: Crypto | undefined = globalThis.crypto,
): Promise<string> {
  const { algorithm, key, keyEncoding } = options
  if (!SHA_ALGORITHMS.includes(algorithm)) throw new Error('Choose SHA-256, SHA-384, or SHA-512.')
  if (message.length > HMAC_MESSAGE_INPUT_LIMIT) {
    throw new Error('The HMAC message accepts at most 100,000 UTF-16 code units. Use a smaller message.')
  }
  assertWellFormed(message)
  const messageBytes = new TextEncoder().encode(message)
  if (messageBytes.length > HMAC_MESSAGE_BYTE_LIMIT) {
    throw new Error('The HMAC message accepts at most 100,000 UTF-8 bytes. Use a smaller message.')
  }
  const keyBytes = decodeKey(key, keyEncoding)
  if (typeof cryptoApi?.subtle?.importKey !== 'function' || typeof cryptoApi.subtle.sign !== 'function') {
    throw new Error('HMAC generation needs Web Crypto in a secure context. Open Jellybox over HTTPS or localhost in a current browser.')
  }
  const cryptoKey = await cryptoApi.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: algorithm }, false, ['sign'])
  const mac = await cryptoApi.subtle.sign('HMAC', cryptoKey, messageBytes)
  const expectedBytes = { 'SHA-256': 32, 'SHA-384': 48, 'SHA-512': 64 }[algorithm]
  if (mac.byteLength !== expectedBytes) {
    throw new Error('Web Crypto returned an unexpected HMAC length. Try again in a current browser.')
  }
  return Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
