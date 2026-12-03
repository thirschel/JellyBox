import { assertWellFormed } from './text'
import type { Direction } from './text'

export const JSON_STRING_TEXT_LIMIT = 100_000
export const JSON_STRING_LITERAL_LIMIT = 500_000

export function transformJsonString(text: string, direction: Direction): string {
  if (direction === 'encode') {
    if (text.length > JSON_STRING_TEXT_LIMIT) throw new Error('JSON string encoding accepts at most 100,000 UTF-16 code units of text.')
    assertWellFormed(text)
    const output = JSON.stringify(text)
    if (output.length > JSON_STRING_LITERAL_LIMIT) {
      throw new Error('The complete JSON string literal would exceed 500,000 UTF-16 code units, including quotes and escapes. Use less text.')
    }
    return output
  }

  if (text.length > JSON_STRING_LITERAL_LIMIT) {
    throw new Error('JSON string decoding accepts at most 500,000 UTF-16 code units, including quotes, escapes, and surrounding whitespace.')
  }
  let output: unknown
  try {
    output = JSON.parse(text)
  } catch {
    throw new Error('Invalid JSON string literal. Include double quotes and use valid JSON escapes.')
  }
  if (typeof output !== 'string') {
    throw new Error('The JSON root must be a string, not an object, array, number, boolean, or null.')
  }
  assertWellFormed(output)
  if (output.length > JSON_STRING_TEXT_LIMIT) {
    throw new Error('Decoded text would exceed 100,000 UTF-16 code units. Use a smaller JSON string literal.')
  }
  return output
}
