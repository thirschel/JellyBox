import { describe, expect, it } from 'vitest'
import { normalizeUnicode } from './unicode-normalization'

describe('explicit Unicode normalization', () => {
  it.each([
    ['NFC', 'e\u0301 \ufb03 \uff21', '\u00e9 \ufb03 \uff21'],
    ['NFD', '\u00e9 \ufb03 \uff21', 'e\u0301 \ufb03 \uff21'],
    ['NFKC', 'e\u0301 \ufb03 \uff21', '\u00e9 ffi A'],
    ['NFKD', '\u00e9 \ufb03 \uff21', 'e\u0301 ffi A'],
  ] as const)('applies %s without conflating canonical and compatibility changes', (form, input, expected) => {
    expect(normalizeUnicode(input, form).text).toBe(expected)
    expect(normalizeUnicode(expected, form).changed).toBe(false)
  })

  it('reorders combining marks and composes/decomposes Hangul', () => {
    expect(normalizeUnicode('a\u0315\u0300', 'NFD').text).toBe('a\u0300\u0315')
    expect(normalizeUnicode('\u1100\u1161', 'NFC').text).toBe('\uac00')
    expect(normalizeUnicode('\uac00', 'NFD').text).toBe('\u1100\u1161')
  })

  it('preserves canonical whitespace, BOMs, controls, supplementary characters, and empty text', () => {
    const input = '\uFEFF \t\r\n\0\u{1f34a}<script/>'
    expect(normalizeUnicode(input, 'NFC')).toEqual({
      text: input, changed: false, inputCodePointCount: 16, outputCodePointCount: 16,
    })
    expect(normalizeUnicode('', 'NFKD')).toEqual({
      text: '', changed: false, inputCodePointCount: 0, outputCodePointCount: 0,
    })
    expect(normalizeUnicode('e\u0301\u{1f34a}', 'NFC')).toMatchObject({
      text: '\u00e9\u{1f34a}', changed: true, inputCodePointCount: 3, outputCodePointCount: 2,
    })
  })

  it.each(['\ud800', '\udc00', 'ok\ud800tail', '\udc00\ud800'])('rejects unpaired surrogates in %j', (input) => {
    expect(() => normalizeUnicode(input, 'NFC')).toThrow('unpaired Unicode surrogate')
  })

  it('accepts inclusive input/output budgets and rejects expansion rather than truncating', () => {
    expect(normalizeUnicode('a'.repeat(100_000), 'NFC').text).toBe('a'.repeat(100_000))
    expect(() => normalizeUnicode('a'.repeat(100_001), 'NFC')).toThrow('100,000 input')
    const expansion = '\u0635\u0644\u0649 \u0627\u0644\u0644\u0647 \u0639\u0644\u064a\u0647 \u0648\u0633\u0644\u0645'
    const input = '\ufdfa'.repeat(22_222) + 'abcd'
    expect(normalizeUnicode(input, 'NFKD').text).toBe(expansion.repeat(22_222) + 'abcd')
    expect(normalizeUnicode(input, 'NFKD').text.length).toBe(400_000)
    expect(() => normalizeUnicode(input + 'e', 'NFKD')).toThrow('400,000')
  })
})
