import { describe, expect, it } from 'vitest'
import {
  CODE_POINT_INPUT_LIMIT, CODE_POINT_LIMIT, CODE_POINT_OUTPUT_LIMIT, inspectCodePoints,
} from './code-points'

describe('Unicode code-point inspection', () => {
  it('returns a complete readable JSON array with distinct code-point and UTF-16 positions', () => {
    const result = inspectCodePoints('A\u00e9\u{1f34a}B')
    expect(JSON.parse(result.text)).toEqual([
      { codePointIndex: 0, utf16CodeUnitIndex: 0, character: 'A', codePoint: 'U+0041', utf8Bytes: [65], utf8Hex: '41', utf16CodeUnitsHex: ['0041'] },
      { codePointIndex: 1, utf16CodeUnitIndex: 1, character: '\u00e9', codePoint: 'U+00E9', utf8Bytes: [195, 169], utf8Hex: 'c3 a9', utf16CodeUnitsHex: ['00e9'] },
      { codePointIndex: 2, utf16CodeUnitIndex: 2, character: '\u{1f34a}', codePoint: 'U+1F34A', utf8Bytes: [240, 159, 141, 138], utf8Hex: 'f0 9f 8d 8a', utf16CodeUnitsHex: ['d83c', 'df4a'] },
      { codePointIndex: 3, utf16CodeUnitIndex: 4, character: 'B', codePoint: 'U+0042', utf8Bytes: [66], utf8Hex: '42', utf16CodeUnitsHex: ['0042'] },
    ])
    expect(result.text).toContain('\n  {\n    "codePointIndex": 0,')
    expect(result).toMatchObject({ codePointCount: 4, utf16CodeUnitCount: 5, utf8ByteCount: 8 })
  })

  it('keeps combining characters, variation selectors, and joiners as separate code points', () => {
    const input = 'e\u0301\u2764\ufe0f\u{1f469}\u200d\u{1f4bb}\u{e0100}'
    const result = inspectCodePoints(input)
    const entries = JSON.parse(result.text)
    expect(entries.map((entry: { character: string }) => entry.character).join('')).toBe(input)
    expect(entries.map((entry: { codePoint: string }) => entry.codePoint)).toEqual([
      'U+0065', 'U+0301', 'U+2764', 'U+FE0F', 'U+1F469', 'U+200D', 'U+1F4BB', 'U+E0100',
    ])
    expect(entries.map((entry: { utf16CodeUnitIndex: number }) => entry.utf16CodeUnitIndex)).toEqual([0, 1, 2, 3, 4, 6, 7, 9])
    expect(result.codePointCount).toBe(8)
    expect(result.utf16CodeUnitCount).toBe(11)
    expect(entries[7]).toMatchObject({ utf8Bytes: [243, 160, 132, 128], utf8Hex: 'f3 a0 84 80', utf16CodeUnitsHex: ['db40', 'dd00'] })
  })

  it('preserves controls, line endings, BOM, and the highest Unicode scalar as JSON data', () => {
    const result = inspectCodePoints('\u0000\r\n\uFEFF\u{10ffff}')
    const entries = JSON.parse(result.text)
    expect(entries.map((entry: { character: string }) => entry.character)).toEqual(['\u0000', '\r', '\n', '\uFEFF', '\u{10ffff}'])
    expect(result.text).toContain('"character": "\\u0000"')
    expect(entries[4]).toEqual({
      codePointIndex: 4, utf16CodeUnitIndex: 4, character: '\u{10ffff}', codePoint: 'U+10FFFF',
      utf8Bytes: [244, 143, 191, 191], utf8Hex: 'f4 8f bf bf', utf16CodeUnitsHex: ['dbff', 'dfff'],
    })
    expect(result).toMatchObject({ codePointCount: 5, utf16CodeUnitCount: 6, utf8ByteCount: 10 })
  })

  it('returns an empty JSON array and zero counts for empty text', () => {
    expect(inspectCodePoints('')).toEqual({ text: '[]', codePointCount: 0, utf16CodeUnitCount: 0, utf8ByteCount: 0 })
  })

  it.each(['\ud800', '\udfff', '\ud800x', '\ud800\ud800', '\udc00\ud800'])('rejects invalid Unicode before UTF-8 encoding %j', (input) => {
    expect(() => inspectCodePoints(input)).toThrow('unpaired Unicode surrogate')
  })

  it('accepts the exact code-point limit and rejects the next code point rather than truncating', () => {
    const result = inspectCodePoints('A'.repeat(CODE_POINT_LIMIT))
    const entries = JSON.parse(result.text)
    expect(entries).toHaveLength(CODE_POINT_LIMIT)
    expect(entries.at(-1)).toMatchObject({ codePointIndex: CODE_POINT_LIMIT - 1, utf16CodeUnitIndex: CODE_POINT_LIMIT - 1, character: 'A' })
    expect(() => inspectCodePoints('A'.repeat(CODE_POINT_LIMIT + 1))).toThrow('2,048 code points')
  })

  it('checks the derived UTF-16 ceiling without splitting surrogate pairs', () => {
    const input = '\u{1f34a}'.repeat(CODE_POINT_INPUT_LIMIT / 2)
    expect(() => inspectCodePoints(input)).toThrow('JSON would exceed 500,000')
    expect(() => inspectCodePoints(input + 'a')).toThrow('4,096 UTF-16 code units')
  })

  it('accepts JSON at the exact output cap and rejects one additional output code unit', () => {
    const baseLength = inspectCodePoints('A'.repeat(CODE_POINT_LIMIT)).text.length
    const wideGrowth = inspectCodePoints('\u0800').text.length - inspectCodePoints('A').text.length
    const wideCount = Math.floor((CODE_POINT_OUTPUT_LIMIT - baseLength) / wideGrowth)
    const quoteCount = CODE_POINT_OUTPUT_LIMIT - baseLength - wideCount * wideGrowth
    // These BMP substitutions keep the indices fixed; a quote adds one JSON escape unit.
    const input = '\u0800'.repeat(wideCount) + '"'.repeat(quoteCount) + 'A'.repeat(CODE_POINT_LIMIT - wideCount - quoteCount)
    const result = inspectCodePoints(input)
    expect(result.text).toHaveLength(CODE_POINT_OUTPUT_LIMIT)
    expect(JSON.parse(result.text)).toHaveLength(CODE_POINT_LIMIT)
    expect(() => inspectCodePoints(input.slice(0, -1) + '"')).toThrow('500,000')
  })
})
