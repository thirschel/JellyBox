import { assertWellFormed } from './text'
import { isAsciiWhitespace } from './utf8-bytes'

export const MORSE_TEXT_LIMIT = 100_000
export const MORSE_INPUT_LIMIT = 700_000
export const MORSE_OUTPUT_LIMIT = 699_999

const CODES = new Map<string, string>([
  ['A', '.-'], ['B', '-...'], ['C', '-.-.'], ['D', '-..'], ['E', '.'], ['F', '..-.'],
  ['G', '--.'], ['H', '....'], ['I', '..'], ['J', '.---'], ['K', '-.-'], ['L', '.-..'],
  ['M', '--'], ['N', '-.'], ['O', '---'], ['P', '.--.'], ['Q', '--.-'], ['R', '.-.'],
  ['S', '...'], ['T', '-'], ['U', '..-'], ['V', '...-'], ['W', '.--'], ['X', '-..-'],
  ['Y', '-.--'], ['Z', '--..'],
  ['0', '-----'], ['1', '.----'], ['2', '..---'], ['3', '...--'], ['4', '....-'],
  ['5', '.....'], ['6', '-....'], ['7', '--...'], ['8', '---..'], ['9', '----.'],
  ['.', '.-.-.-'], [',', '--..--'], ['?', '..--..'], ["'", '.----.'], ['/', '-..-.'],
  ['(', '-.--.'], [')', '-.--.-'], [':', '---...'], ['=', '-...-'], ['+', '.-.-.'],
  ['-', '-....-'], ['"', '.-..-.'], ['@', '.--.-.'],
])
const LETTERS = new Map(Array.from(CODES, ([letter, code]) => [code, letter]))

export function encodeMorse(input: string): string {
  if (input.length > MORSE_TEXT_LIMIT) {
    throw new Error('Morse encoding accepts at most 100,000 text UTF-16 code units. Use less text.')
  }
  assertWellFormed(input)
  const tokens: string[] = []
  let wordBoundary = false
  for (let index = 0; index < input.length; index += 1) {
    const unit = input.charCodeAt(index)
    if (isAsciiWhitespace(unit)) {
      if (tokens.length) wordBoundary = true
      continue
    }
    const letter = unit >= 0x61 && unit <= 0x7a ? String.fromCharCode(unit - 0x20) : input.charAt(index)
    const code = CODES.get(letter)
    if (!code) {
      throw new Error(`Unsupported Morse character at UTF-16 index ${index}. Use A-Z, 0-9, ASCII whitespace, or the listed punctuation.`)
    }
    if (wordBoundary) tokens.push('/')
    tokens.push(code)
    wordBoundary = false
  }
  const text = tokens.join(' ')
  if (text.length > MORSE_OUTPUT_LIMIT) {
    throw new Error('Complete encoded Morse would exceed 699,999 code units. Use less text; no partial result is returned.')
  }
  return text
}

export function decodeMorse(input: string): string {
  if (input.length > MORSE_INPUT_LIMIT) {
    throw new Error('Morse decoding accepts at most 700,000 input UTF-16 code units, including whitespace. Use a smaller input.')
  }
  const output: string[] = []
  let index = 0
  let needsLetter = true
  while (index < input.length) {
    if (isAsciiWhitespace(input.charCodeAt(index))) {
      index += 1
      continue
    }
    const start = index
    while (index < input.length && !isAsciiWhitespace(input.charCodeAt(index))) index += 1
    const token = input.slice(start, index)
    if (token === '/') {
      if (needsLetter) throw new Error('A Morse word separator "/" must appear between letter codes, not at an edge or after another "/".')
      output.push(' ')
      needsLetter = true
    } else {
      if (!/^[.-]{1,6}$/.test(token)) {
        throw new Error('Morse letters must use ASCII dots and dashes separated by ASCII whitespace. A word separator must be a standalone "/".')
      }
      const letter = LETTERS.get(token)
      if (!letter) throw new Error('Unknown International Morse letter code. Use only the documented letters, digits, and punctuation; no prosigns.')
      output.push(letter)
      needsLetter = false
    }
    if (output.length > MORSE_TEXT_LIMIT) {
      throw new Error('Decoded Morse text would exceed 100,000 UTF-16 code units. Use fewer codes; no partial result is returned.')
    }
  }
  if (needsLetter && output.length) {
    throw new Error('A Morse word separator "/" must appear between letter codes, not at an edge or after another "/".')
  }
  return output.join('')
}
