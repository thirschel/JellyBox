import { describe, expect, it } from 'vitest'
import { decodeHex, encodeHex, HEX_BYTE_LIMIT, HEX_INPUT_LIMIT } from './hex'

describe('strict UTF-8 hex conversion', () => {
  it.each([
    ['', ''],
    ['Hello', '48656c6c6f'],
    ['caf\u00e9 \u{1f34a}', '636166c3a920f09f8d8a'],
    ['\u4e2d\u6587', 'e4b8ade69687'],
    ['e\u0301', '65cc81'],
    ['\uFEFFhello', 'efbbbf68656c6c6f'],
    ['\uFEFF\uFEFF', 'efbbbfefbbbf'],
    ['\0\r\n\t', '000d0a09'],
    ['\uFFFD', 'efbfbd'],
  ])('encodes complete UTF-8 bytes and round-trips %j', (text, hex) => {
    expect(encodeHex(text)).toBe(hex)
    expect(decodeHex(hex)).toBe(text)
  })

  it('accepts mixed hex case without changing Unicode spelling or a leading BOM', () => {
    expect(decodeHex('EfBbBfC3a9F09f8d8A')).toBe('\uFEFF\u00e9\u{1f34a}')
    const boundaries = '\u007f\u0080\u07ff\u0800\ud7ff\ue000\uffff\u{10000}\u{10ffff}'
    expect(decodeHex(encodeHex(boundaries))).toBe(boundaries)
  })

  it.each([' ', '\t', '\n', '\v', '\f', '\r'])('accepts ASCII whitespace %j at byte boundaries and edges', (separator) => {
    expect(decodeHex(`${separator}c3${separator}a9${separator}`)).toBe('\u00e9')
  })

  it('accepts mixed ASCII whitespace and whitespace-only input', () => {
    expect(decodeHex(' \t\r\n\v\f48\t65\n6c\v6c\f6f\r\n20 f09f8d8a \t')).toBe('Hello \u{1f34a}')
    expect(decodeHex(' \t\r\n\v\f')).toBe('')
  })

  it.each([
    '0', '123', 'f ff', 'ff f', 'f\nf', '4\t1', '0x41', '0X41', '\\x41', '%41', '#41',
    '41,42', '41:42', '41-42', '41_42', '+41', '-41', '4g', 'GG', '41z1',
    '41\u00a0', '41\u2028', '41\u2029', '\uFEFF41', '\u200b41', '\uff14\uff11',
    '\ud800',
  ])('rejects malformed or unsupported hex %j', (hex) => {
    expect(() => decodeHex(hex)).toThrow('complete hex byte pairs')
  })

  it.each([
    'ff', '80', 'c0af', 'c180', 'e080af', 'eda080', 'edbfbf', 'f0808080',
    'f4908080', 'f5808080', 'e282', 'f09f8d', 'c2', 'e228a1', 'c328',
  ])('rejects invalid UTF-8 bytes %s without replacement output', (hex) => {
    expect(() => decodeHex(hex)).toThrow('not valid UTF-8')
  })

  it.each(['\ud800', '\udfff', 'ok\ud800tail', '\udc00\ud800'])('rejects unpaired input surrogates %j', (text) => {
    expect(() => encodeHex(text)).toThrow('unpaired Unicode surrogate')
  })

  it.each([
    { label: 'ASCII', text: 'a', hex: '61', width: 1 },
    { label: 'two-byte Unicode', text: '\u00e9', hex: 'c3a9', width: 2 },
    { label: 'three-byte Unicode', text: '\u4e2d', hex: 'e4b8ad', width: 3 },
    { label: 'emoji', text: '\u{1f34a}', hex: 'f09f8d8a', width: 4 },
  ])('enforces the exact UTF-8 byte and expanded output limits for $label', ({ text, hex, width }) => {
    const repetitions = Math.floor(HEX_BYTE_LIMIT / width)
    const remainder = HEX_BYTE_LIMIT % width
    const input = text.repeat(repetitions) + 'a'.repeat(remainder)
    const expected = hex.repeat(repetitions) + '61'.repeat(remainder)
    expect(encodeHex(input)).toBe(expected)
    expect(decodeHex(expected)).toBe(input)
    expect(() => encodeHex(input + 'a')).toThrow('1,000,000 UTF-8 bytes')
  })

  it('counts all whitespace toward the exact decoding input limit', () => {
    const input = ' '.repeat(HEX_INPUT_LIMIT - 2) + '41'
    expect(decodeHex(input)).toBe('A')
    expect(decodeHex(' '.repeat(HEX_INPUT_LIMIT))).toBe('')
    expect(() => decodeHex(input + ' ')).toThrow('2,000,000 UTF-16 code units')
    expect(() => decodeHex('61'.repeat(HEX_BYTE_LIMIT) + '00')).toThrow('2,000,000 UTF-16 code units')
  })
})
