import { describe, expect, it } from 'vitest'
import { decodeDecimal, encodeDecimal } from './decimal'
import { UTF8_BYTE_INPUT_LIMIT, UTF8_BYTE_LIMIT, UTF8_TEXT_LIMIT } from './utf8-bytes'

describe('strict UTF-8 decimal byte conversion', () => {
  it.each([
    ['', ''],
    ['A', '65'],
    ['caf\u00e9 \u{1f34a}', '99 97 102 195 169 32 240 159 141 138'],
    ['\u4e2d', '228 184 173'],
    ['e\u0301', '101 204 129'],
    ['\uFEFF\uFEFFA', '239 187 191 239 187 191 65'],
    ['\0\r\n\t\u007f', '0 13 10 9 127'],
    ['\uFFFD', '239 191 189'],
  ])('encodes individual UTF-8 bytes and round-trips %j', (text, decimal) => {
    expect(encodeDecimal(text)).toBe(decimal)
    expect(decodeDecimal(decimal)).toBe(text)
  })

  it('round-trips Unicode range boundaries', () => {
    const text = '\u007f\u0080\u07ff\u0800\ud7ff\ue000\uffff\u{10000}\u{10ffff}'
    expect(decodeDecimal(encodeDecimal(text))).toBe(text)
  })

  it.each([' ', '\t', '\n', '\v', '\f', '\r'])('accepts ASCII whitespace %j at token boundaries and edges', (separator) => {
    expect(decodeDecimal(`${separator}195${separator}169${separator}`)).toBe('\u00e9')
  })

  it('accepts decimal leading zeros and mixed or whitespace-only separators', () => {
    expect(decodeDecimal(' \t00065\r\n\v\f066 000000067 ')).toBe('ABC')
    expect(decodeDecimal(' \t\r\n\v\f')).toBe('')
    expect(decodeDecimal('0 00 000')).toBe('\0\0\0')
  })

  it.each([
    '+65', '-65', '-0', '65.0', '6.5e1', '0x41', '0X41', '0b1000001', '0o101',
    '65,66', '65:66', '65_66', '6 5a', 'NaN', 'Infinity', 'null', 'true',
    '65\u00a066', '65\u202866', '65\u00a0', '65\u0085', '65\u2028', '65\u2029',
    '\uFEFF65', '\u200b65', '\uff16\uff15', '\ud800',
  ])('rejects signs, fractions, prefixes, coercion, and unsupported separators %j', (decimal) => {
    expect(() => decodeDecimal(decimal)).toThrow('decimal byte integers')
  })

  it.each(['256', '999', '000256', '6566', '123456789012345678901234567890'])('rejects byte values above 255: %s', (decimal) => {
    expect(() => decodeDecimal(decimal)).toThrow('between 0 and 255 inclusive')
  })

  it.each([
    '255', '128', '192 175', '224 128 175', '237 160 128',
    '240 128 128 128', '244 144 128 128', '226 130', '195 40',
  ])('rejects malformed UTF-8 bytes %s instead of replacing them', (decimal) => {
    expect(() => decodeDecimal(decimal)).toThrow('not valid UTF-8')
  })

  it.each(['\ud800', '\udfff', 'ok\ud800tail', '\udc00\ud800'])('rejects unpaired input surrogates %j', (text) => {
    expect(() => encodeDecimal(text)).toThrow('unpaired Unicode surrogate')
  })

  it.each([
    { label: 'ASCII', text: '\u007f', decimal: '127', width: 1 },
    { label: 'two-byte Unicode', text: '\u00e9', decimal: '195 169', width: 2 },
    { label: 'three-byte Unicode', text: '\u4e2d', decimal: '228 184 173', width: 3 },
    { label: 'emoji', text: '\u{1f34a}', decimal: '240 159 141 138', width: 4 },
  ])('enforces exact byte and worst-case expansion limits for $label', ({ text, decimal, width }) => {
    const repetitions = Math.floor(UTF8_BYTE_LIMIT / width)
    const remainder = UTF8_BYTE_LIMIT % width
    const input = text.repeat(repetitions) + '\u007f'.repeat(remainder)
    const expected = ((decimal + ' ').repeat(repetitions) + '127 '.repeat(remainder)).slice(0, -1)
    const output = encodeDecimal(input)
    expect(output).toBe(expected)
    expect(output.length).toBe(399_999)
    expect(decodeDecimal(output)).toBe(input)
    expect(() => encodeDecimal(input + 'a')).toThrow('100,000')
  })

  it('rejects raw text beyond the inclusive UTF-16 input limit', () => {
    expect(() => encodeDecimal('a'.repeat(UTF8_TEXT_LIMIT + 1))).toThrow('100,000 UTF-16 code units')
  })

  it('counts whitespace and leading zeros toward the exact decoding input limit', () => {
    const input = ' '.repeat(UTF8_BYTE_INPUT_LIMIT - 2) + '65'
    expect(decodeDecimal(input)).toBe('A')
    expect(decodeDecimal(' '.repeat(UTF8_BYTE_INPUT_LIMIT))).toBe('')
    expect(decodeDecimal('0'.repeat(UTF8_BYTE_INPUT_LIMIT))).toBe('\0')
    expect(() => decodeDecimal(input + ' ')).toThrow('1,000,000 UTF-16 code units')
  })

  it('enforces the decoding byte limit without truncating dense short tokens', () => {
    expect(decodeDecimal('65 '.repeat(UTF8_BYTE_LIMIT))).toBe('A'.repeat(UTF8_BYTE_LIMIT))
    expect(() => decodeDecimal('65 '.repeat(UTF8_BYTE_LIMIT) + '65')).toThrow('100,000 UTF-8 bytes')
    expect(() => decodeDecimal('0 '.repeat(UTF8_BYTE_LIMIT) + '0')).toThrow('100,000 UTF-8 bytes')
  })
})
