import { randomIndex, requireRandom } from './generate'
import { assertWellFormed } from './text'

export const URL_SAFE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'
export const RANDOM_STRING_OUTPUT_LIMIT = 65_535
export type RandomStringPreset = 'url-safe' | 'custom'
export interface RandomStringOptions {
  alphabet: string
  length: number
  count: number
}

export function generateRandomStrings(
  options: RandomStringOptions,
  cryptoApi: Crypto | undefined = globalThis.crypto,
): string[] {
  const { alphabet, length, count } = options
  if (!Number.isInteger(length) || length < 1 || length > 1024) {
    throw new Error('String length must be a whole number from 1 to 1024 symbols.')
  }
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    throw new Error('String quantity must be a whole number from 1 to 100.')
  }
  if (alphabet.length > 512) {
    throw new Error('The alphabet accepts at most 256 Unicode code points (512 UTF-16 code units).')
  }
  assertWellFormed(alphabet)
  const symbols = Array.from(alphabet)
  if (symbols.length < 2 || symbols.length > 256) {
    throw new Error('Use an alphabet of 2 to 256 unique Unicode code points.')
  }
  if (new Set(symbols).size !== symbols.length) {
    throw new Error('The alphabet contains duplicate Unicode code points. Remove duplicates; symbols are not silently deduplicated or weighted.')
  }
  const symbolWidth = symbols.some((symbol) => symbol.length === 2) ? 2 : 1
  if (length * count * symbolWidth + count - 1 > RANDOM_STRING_OUTPUT_LIMIT) {
    throw new Error('The complete output would exceed 65,535 UTF-16 code units, including LF separators and the widest alphabet symbol. Reduce length or quantity.')
  }
  const random = requireRandom(cryptoApi)
  return Array.from({ length: count }, () => {
    let value = ''
    for (let index = 0; index < length; index += 1) {
      const symbol = symbols[randomIndex(symbols.length, random)]
      if (symbol === undefined) throw new Error('The browser random source could not select an alphabet symbol. Try again in a current browser.')
      value += symbol
    }
    return value
  })
}
