import { decodeHTML, DecodingMode } from 'entities/decode'
import { assertWellFormed } from './text'
import type { Direction } from './text'

export const HTML_ENTITIES_INPUT_LIMIT = 2_000_000
export const HTML_ENTITIES_OUTPUT_LIMIT = 8_000_000

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

export function transformHtmlEntities(input: string, direction: Direction): string {
  if (input.length > HTML_ENTITIES_INPUT_LIMIT) {
    throw new Error('HTML entity conversion accepts at most 2,000,000 UTF-16 code units. Use a smaller input.')
  }
  assertWellFormed(input)

  if (direction === 'encode') {
    let outputLength = input.length
    for (const character of input) {
      const escaped = ESCAPES[character]
      if (escaped) outputLength += escaped.length - 1
      if (outputLength > HTML_ENTITIES_OUTPUT_LIMIT) {
        throw new Error('Encoded output would exceed 8,000,000 UTF-16 code units. Use a smaller input.')
      }
    }
    return input.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character)
  }

  // References only shrink or preserve length; the input cap also bounds decoding.
  const output = decodeHTML(input, DecodingMode.Legacy)
  assertWellFormed(output)
  return output
}
