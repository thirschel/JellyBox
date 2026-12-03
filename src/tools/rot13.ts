import { assertWellFormed } from './text'

export const ROT13_INPUT_LIMIT = 2_000_000

export function rot13(text: string): string {
  if (text.length > ROT13_INPUT_LIMIT) {
    throw new Error('ROT13 accepts at most 2,000,000 UTF-16 code units. Use a smaller input.')
  }
  assertWellFormed(text)
  return text.replace(/[A-Za-z]/g, (letter) => {
    const code = letter.charCodeAt(0)
    const start = code <= 90 ? 65 : 97
    return String.fromCharCode(start + (code - start + 13) % 26)
  })
}
