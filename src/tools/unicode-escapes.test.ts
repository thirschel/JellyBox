import { describe, expect, it } from 'vitest'
import {
  transformUnicodeEscapes, UNICODE_ESCAPE_SEQUENCE_LIMIT, UNICODE_ESCAPE_TEXT_LIMIT,
} from './unicode-escapes'

describe('Unicode escape sequences', () => {
  it('encodes every UTF-16 unit as a lowercase four-digit escape, including supplementary pairs', () => {
    const input = 'A\u0000\t\n\r\v\f "\\/\uFEFF\u00e9e\u0301\u{1f34a}\u{10ffff}'
    const expected = '\\u0041\\u0000\\u0009\\u000a\\u000d\\u000b\\u000c\\u0020\\u0022\\u005c\\u002f\\ufeff\\u00e9\\u0065\\u0301\\ud83c\\udf4a\\udbff\\udfff'
    expect(transformUnicodeEscapes(input, 'encode')).toBe(expected)
    expect(transformUnicodeEscapes(expected, 'decode')).toBe(input)
  })

  it('accepts either hex case while requiring a lowercase u and preserving Unicode spelling', () => {
    expect(transformUnicodeEscapes('\\u0041\\u00E9\\uD83C\\uDf4A\\u0065\\u0301', 'decode')).toBe('A\u00e9\u{1f34a}e\u0301')
    expect(transformUnicodeEscapes('\\ud800\\udc00\\udbff\\udfff', 'decode')).toBe('\u{10000}\u{10ffff}')
  })

  it('decodes once without interpreting escapes produced by decoding', () => {
    expect(transformUnicodeEscapes('\\u005c\\u0075\\u0030\\u0030\\u0034\\u0031', 'decode')).toBe('\\u0041')
  })

  it.each([
    '\\', '\\u', '\\u0', '\\u004', '\\u00410', '\\u00xz', '\\U0041',
    '\\u{41}', '\\x41', '\\n', '\\\\u0041', '"\\u0041"', 'A',
    ' ', '\n', '\\u0041 ', ' \\u0041', '\\u0041\n', '\\u0041A', '\\u0041\\n',
  ])('rejects non-sequence or incomplete decode input %j', (input) => {
    expect(() => transformUnicodeEscapes(input, 'decode')).toThrow('only consecutive \\uXXXX')
  })

  it.each(['\ud800', '\udfff', '\ud800x', '\ud800\ud800', '\udc00\ud800'])('rejects unpaired source surrogates %j', (input) => {
    expect(() => transformUnicodeEscapes(input, 'encode')).toThrow('unpaired Unicode surrogate')
  })

  it.each([
    '\\ud800', '\\udfff', '\\ud800\\u0041', '\\ud800\\ud800', '\\udc00\\ud800',
    '\\ud800\\udc00\\ud800', '\\ud800\\udc00\\udc00',
  ])('rejects unpaired or out-of-order decoded surrogates %s', (input) => {
    expect(() => transformUnicodeEscapes(input, 'decode')).toThrow('unpaired Unicode surrogate')
  })

  it('accepts empty input in both directions', () => {
    expect(transformUnicodeEscapes('', 'encode')).toBe('')
    expect(transformUnicodeEscapes('', 'decode')).toBe('')
  })

  it('accepts the exact text/expanded-output limits and rejects the next text code unit', () => {
    const input = '\u{1f34a}'.repeat(UNICODE_ESCAPE_TEXT_LIMIT / 2)
    const expected = '\\ud83c\\udf4a'.repeat(UNICODE_ESCAPE_TEXT_LIMIT / 2)
    const output = transformUnicodeEscapes(input, 'encode')
    expect(output).toBe(expected)
    expect(output.length).toBe(UNICODE_ESCAPE_SEQUENCE_LIMIT)
    expect(() => transformUnicodeEscapes(input + 'a', 'encode')).toThrow('100,000')
  })

  it('accepts the exact escape-input/decoded-output limits and rejects oversized input without truncation', () => {
    const input = '\\u0061'.repeat(UNICODE_ESCAPE_SEQUENCE_LIMIT / 6)
    const output = transformUnicodeEscapes(input, 'decode')
    expect(output).toBe('a'.repeat(UNICODE_ESCAPE_TEXT_LIMIT))
    expect(() => transformUnicodeEscapes(input + 'a', 'decode')).toThrow('600,000')
    expect(() => transformUnicodeEscapes(input + '\\u0061', 'decode')).toThrow('600,000')
  })
})
