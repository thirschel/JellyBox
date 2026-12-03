import { assertWellFormed } from './text'
import type { Direction } from './text'

export const UNICODE_ESCAPE_TEXT_LIMIT = 100_000
export const UNICODE_ESCAPE_SEQUENCE_LIMIT = 600_000

export function transformUnicodeEscapes(input: string, direction: Direction): string {
  if (direction === 'encode') {
    if (input.length > UNICODE_ESCAPE_TEXT_LIMIT) {
      throw new Error('Unicode escape encoding accepts at most 100,000 UTF-16 code units of text (600,000 escaped output code units). Use less text.')
    }
    assertWellFormed(input)
    return input.replace(/[\s\S]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`)
  }

  if (input.length > UNICODE_ESCAPE_SEQUENCE_LIMIT) {
    throw new Error('Unicode escape decoding accepts at most 600,000 escape-sequence code units (100,000 decoded UTF-16 code units). Use fewer escapes.')
  }
  const invalidSequence = 'Use only consecutive \\uXXXX escape sequences with four hexadecimal digits. Do not include quotes, literal text, whitespace, or other JSON/JavaScript escapes.'
  if (input.length % 6 !== 0) throw new Error(invalidSequence)
  const units: string[] = []
  for (let index = 0; index < input.length; index += 6) {
    const sequence = input.slice(index, index + 6)
    if (!/^\\u[0-9a-fA-F]{4}$/.test(sequence)) throw new Error(invalidSequence)
    units.push(String.fromCharCode(Number.parseInt(sequence.slice(2), 16)))
  }
  const output = units.join('')
  assertWellFormed(output)
  return output
}
