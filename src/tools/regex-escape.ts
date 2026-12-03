import { assertWellFormed } from './text'

export const REGEX_ESCAPE_INPUT_LIMIT = 100_000
export const REGEX_ESCAPE_OUTPUT_LIMIT = 500_000

const SYNTAX = '^$\\.*+?()[]{}|/'
const PUNCTUATORS = ",-=<>#&!%:;@~'`\""
const CONTROL_ESCAPES: Readonly<Record<string, string>> = {
  '\t': '\\t',
  '\n': '\\n',
  '\v': '\\v',
  '\f': '\\f',
  '\r': '\\r',
}

export function escapeRegexLiteral(input: string): string {
  if (input.length > REGEX_ESCAPE_INPUT_LIMIT) {
    throw new Error('Regex literal escaping accepts at most 100,000 UTF-16 input code units. Use less text.')
  }
  const parts: string[] = []
  let outputLength = 0
  for (const character of input) {
    const unit = character.charCodeAt(0)
    const controlEscape = CONTROL_ESCAPES[character]
    let escaped = character
    if (parts.length === 0 && /[0-9A-Za-z]/.test(character)) {
      // Keep a leading letter/digit separate from a preceding regex escape.
      escaped = `\\x${unit.toString(16)}`
    } else if (SYNTAX.includes(character)) {
      escaped = `\\${character}`
    } else if (controlEscape) {
      escaped = controlEscape
    } else if (PUNCTUATORS.includes(character) || /\s/u.test(character) || (character.length === 1 && unit >= 0xd800 && unit <= 0xdfff)) {
      escaped = unit <= 0xff
        ? `\\x${unit.toString(16).padStart(2, '0')}`
        : character.split('').map((codeUnit) => `\\u${codeUnit.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')
    }
    outputLength += escaped.length
    if (outputLength > REGEX_ESCAPE_OUTPUT_LIMIT) {
      throw new Error('Escaped regex output would exceed 500,000 UTF-16 code units. Use less text; no partial pattern is returned.')
    }
    parts.push(escaped)
  }
  const output = parts.join('')
  assertWellFormed(output)
  return output
}
