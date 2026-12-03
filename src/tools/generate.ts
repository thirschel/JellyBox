import { assertWellFormed } from './text'

export const SHA_ALGORITHMS = ['SHA-256', 'SHA-384', 'SHA-512'] as const
export type ShaAlgorithm = typeof SHA_ALGORITHMS[number]

export const PASSWORD_GROUPS = {
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?/',
} as const

export interface PasswordOptions {
  length: number
  count: number
  lowercase: boolean
  uppercase: boolean
  digits: boolean
  symbols: boolean
}

export function boundedInteger(value: string, label: string, minimum: number, maximum: number): number {
  if (!/^\d+$/.test(value.trim())) {
    throw new Error(`${label} must be a whole number from ${minimum} to ${maximum}.`)
  }
  const number = Number(value.trim())
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) {
    throw new Error(`${label} must be a whole number from ${minimum} to ${maximum}.`)
  }
  return number
}

export function requireRandom(cryptoApi: Crypto | undefined): Crypto {
  if (typeof cryptoApi?.getRandomValues !== 'function') {
    throw new Error('This browser does not provide cryptographic randomness. Use a current browser; Jellybox will not use Math.random().')
  }
  return cryptoApi
}

export function formatUuid(bytes: Uint8Array): string {
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function generateUuids(count: number, cryptoApi: Crypto | undefined = globalThis.crypto): string[] {
  if (!Number.isInteger(count) || count < 1 || count > 1000) {
    throw new Error('UUID quantity must be a whole number from 1 to 1000.')
  }
  const random = requireRandom(cryptoApi)
  return Array.from({ length: count }, () => {
    const bytes = random.getRandomValues(new Uint8Array(16))
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
    return formatUuid(bytes)
  })
}

export function randomIndex(maximum: number, random: Crypto): number {
  const limit = 0x1_0000_0000 - (0x1_0000_0000 % maximum)
  const buffer = new Uint32Array(1)
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    random.getRandomValues(buffer)
    const value = buffer[0]
    if (value !== undefined && value < limit) return value % maximum
  }
  throw new Error('The browser random source could not produce a usable value. Try again in a current browser.')
}

export function generatePasswords(options: PasswordOptions, cryptoApi: Crypto | undefined = globalThis.crypto): string[] {
  const { length, count } = options
  if (!Number.isInteger(length) || length < 1 || length > 1024) {
    throw new Error('Password length must be a whole number from 1 to 1024.')
  }
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    throw new Error('Password quantity must be a whole number from 1 to 100.')
  }
  const groups = (Object.keys(PASSWORD_GROUPS) as (keyof typeof PASSWORD_GROUPS)[])
    .filter((key) => options[key])
    .map((key) => PASSWORD_GROUPS[key])
  if (!groups.length) throw new Error('Select at least one character group.')
  if (length < groups.length) {
    throw new Error(`Use at least ${groups.length} characters to include each selected group.`)
  }
  const random = requireRandom(cryptoApi)
  const alphabet = groups.join('')

  return Array.from({ length: count }, () => {
    // Reject whole candidates to keep selection uniform within the chosen constraints.
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      let candidate = ''
      for (let index = 0; index < length; index += 1) {
        candidate += alphabet.charAt(randomIndex(alphabet.length, random))
      }
      if (groups.every((group) => Array.from(candidate).some((character) => group.includes(character)))) {
        return candidate
      }
    }
    throw new Error('The browser random source could not satisfy the character groups. Try generating again.')
  })
}

export async function hashText(
  text: string,
  algorithm: ShaAlgorithm,
  cryptoApi: Crypto | undefined = globalThis.crypto,
): Promise<string> {
  if (!SHA_ALGORITHMS.includes(algorithm)) throw new Error('Choose SHA-256, SHA-384, or SHA-512.')
  if (typeof cryptoApi?.subtle?.digest !== 'function') {
    throw new Error('Text hashing needs Web Crypto in a secure context. Open Jellybox over HTTPS or localhost in a current browser.')
  }
  assertWellFormed(text)
  const digest = await cryptoApi.subtle.digest(algorithm, new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
