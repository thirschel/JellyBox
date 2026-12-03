import { assertWellFormed } from './text'

export const CODE_POINT_LIMIT = 2_048
export const CODE_POINT_INPUT_LIMIT = 4_096
export const CODE_POINT_OUTPUT_LIMIT = 500_000

interface CodePointEntry {
  codePointIndex: number
  utf16CodeUnitIndex: number
  character: string
  codePoint: string
  utf8Bytes: number[]
  utf8Hex: string
  utf16CodeUnitsHex: string[]
}

interface CodePointInspection {
  text: string
  codePointCount: number
  utf16CodeUnitCount: number
  utf8ByteCount: number
}

export function inspectCodePoints(input: string): CodePointInspection {
  if (input.length > CODE_POINT_INPUT_LIMIT) {
    throw new Error('Unicode inspection accepts at most 2,048 code points and 4,096 UTF-16 code units. Use less text.')
  }
  assertWellFormed(input)
  const entries: CodePointEntry[] = []
  const encoder = new TextEncoder()
  let utf16CodeUnitIndex = 0
  let utf8ByteCount = 0
  for (const character of input) {
    if (entries.length >= CODE_POINT_LIMIT) {
      throw new Error('Unicode inspection accepts at most 2,048 code points. Use less text.')
    }
    const codePoint = character.codePointAt(0)
    if (codePoint === undefined) throw new Error('Could not read a Unicode code point. Use valid Unicode text.')
    const utf8Bytes = Array.from(encoder.encode(character))
    entries.push({
      codePointIndex: entries.length,
      utf16CodeUnitIndex,
      character,
      codePoint: `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`,
      utf8Bytes,
      utf8Hex: utf8Bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(' '),
      utf16CodeUnitsHex: character.split('').map((unit) => unit.charCodeAt(0).toString(16).padStart(4, '0')),
    })
    utf16CodeUnitIndex += character.length
    utf8ByteCount += utf8Bytes.length
  }
  const text = JSON.stringify(entries, null, 2)
  if (text.length > CODE_POINT_OUTPUT_LIMIT) {
    throw new Error('Complete Unicode inspection JSON would exceed 500,000 UTF-16 code units. Use less text; no partial array is returned.')
  }
  return { text, codePointCount: entries.length, utf16CodeUnitCount: input.length, utf8ByteCount }
}
