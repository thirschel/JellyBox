import { formatUuid, requireRandom } from './generate'

export type UuidVersion = 'v4' | 'v7'
export const UUID_V7_MAX_TIMESTAMP = 0xffff_ffff_ffff

export function generateUuidsV7(
  count: number,
  cryptoApi: Crypto | undefined = globalThis.crypto,
  timestamp: number = Date.now(),
): string[] {
  if (!Number.isInteger(count) || count < 1 || count > 1000) {
    throw new Error('UUID quantity must be a whole number from 1 to 1000.')
  }
  if (!Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp > UUID_V7_MAX_TIMESTAMP) {
    throw new Error('UUIDv7 needs an integer Unix millisecond timestamp from 0 to 281,474,976,710,655. Check the system clock.')
  }
  const random = requireRandom(cryptoApi)
  return Array.from({ length: count }, () => {
    const bytes = random.getRandomValues(new Uint8Array(16))
    let remainingTime = timestamp
    for (let index = 5; index >= 0; index -= 1) {
      bytes[index] = remainingTime % 256
      remainingTime = Math.floor(remainingTime / 256)
    }
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
    return formatUuid(bytes)
  })
}
