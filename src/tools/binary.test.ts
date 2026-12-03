import { describe, expect, it } from 'vitest'
import { BINARY_BYTE_LIMIT, BINARY_INPUT_LIMIT, BINARY_TEXT_LIMIT, decodeBinary, encodeBinary } from './binary'

describe('strict UTF-8 binary byte conversion', () => {
  it.each([
    ['', ''],
    ['A', '01000001'],
    ['caf\u00e9 \u{1f34a}', '01100011 01100001 01100110 11000011 10101001 00100000 11110000 10011111 10001101 10001010'],
    ['\u4e2d', '11100100 10111000 10101101'],
    ['e\u0301', '01100101 11001100 10000001'],
    ['\uFEFF\uFEFFA', '11101111 10111011 10111111 11101111 10111011 10111111 01000001'],
    ['\0\r\n\t', '00000000 00001101 00001010 00001001'],
    ['\uFFFD', '11101111 10111111 10111101'],
  ])('encodes padded bytes and round-trips %j without changing text', (text, binary) => {
    expect(encodeBinary(text)).toBe(binary)
    expect(decodeBinary(binary)).toBe(text)
  })

  it('round-trips Unicode range boundaries', () => {
    const text = '\u007f\u0080\u07ff\u0800\ud7ff\ue000\uffff\u{10000}\u{10ffff}'
    expect(decodeBinary(encodeBinary(text))).toBe(text)
  })

  it.each([' ', '\t', '\n', '\v', '\f', '\r'])('accepts ASCII whitespace %j at byte boundaries and edges', (separator) => {
    expect(decodeBinary(`${separator}11000011${separator}10101001${separator}`)).toBe('\u00e9')
  })

  it('accepts adjacent bytes, mixed separators, and whitespace-only input', () => {
    expect(decodeBinary(' \t0100000101000010\r\n\v\f01000011 ')).toBe('ABC')
    expect(decodeBinary(' \t\r\n\v\f')).toBe('')
  })

  it.each([
    '0', '0100000', '010000010', '0100 0001', '0100000\n1', '01000001 0',
    '0b01000001', '0B01000001', '0x41', '+01000001', '-01000001',
    '01000001,01000010', '01000001_01000010', '01000001:01000010',
    '01000002', 'abcdefgh', '01000001\u00a0', '01000001\u2028',
    '\uFEFF01000001', '\u200b01000001', '\uff10\uff11\uff10\uff10\uff10\uff10\uff10\uff11', '\ud800',
  ])('rejects split bytes, prefixes, non-ASCII separators, and junk %j', (binary) => {
    expect(() => decodeBinary(binary)).toThrow('complete eight-bit byte groups')
  })

  it.each([
    [0xff], [0x80], [0xc0, 0xaf], [0xc1, 0x80], [0xe0, 0x80, 0xaf],
    [0xed, 0xa0, 0x80], [0xed, 0xbf, 0xbf], [0xf0, 0x80, 0x80, 0x80],
    [0xf4, 0x90, 0x80, 0x80], [0xf5, 0x80, 0x80, 0x80], [0xe2, 0x82],
    [0xf0, 0x9f, 0x8d], [0xc2], [0xe2, 0x28, 0xa1], [0xc3, 0x28],
  ])('rejects malformed UTF-8 bytes %j', (...bytes) => {
    const binary = bytes.map((byte) => byte.toString(2).padStart(8, '0')).join(' ')
    expect(() => decodeBinary(binary)).toThrow('not valid UTF-8')
  })

  it.each(['\ud800', '\udfff', 'ok\ud800tail', '\udc00\ud800'])('rejects unpaired input surrogates %j', (text) => {
    expect(() => encodeBinary(text)).toThrow('unpaired Unicode surrogate')
  })

  it.each([
    { label: 'ASCII', text: 'a', binary: '01100001', width: 1 },
    { label: 'two-byte Unicode', text: '\u00e9', binary: '11000011 10101001', width: 2 },
    { label: 'three-byte Unicode', text: '\u4e2d', binary: '11100100 10111000 10101101', width: 3 },
    { label: 'emoji', text: '\u{1f34a}', binary: '11110000 10011111 10001101 10001010', width: 4 },
  ])('enforces the exact byte and expanded output limits for $label', ({ text, binary, width }) => {
    const repetitions = Math.floor(BINARY_BYTE_LIMIT / width)
    const remainder = BINARY_BYTE_LIMIT % width
    const input = text.repeat(repetitions) + 'a'.repeat(remainder)
    const expected = ((binary + ' ').repeat(repetitions) + '01100001 '.repeat(remainder)).slice(0, -1)
    const output = encodeBinary(input)
    expect(output).toBe(expected)
    expect(output.length).toBe(899_999)
    expect(decodeBinary(output)).toBe(input)
    expect(() => encodeBinary(input + 'a')).toThrow('100,000')
  })

  it('rejects raw text beyond the inclusive UTF-16 input limit', () => {
    expect(() => encodeBinary('a'.repeat(BINARY_TEXT_LIMIT + 1))).toThrow('100,000 UTF-16 code units')
  })

  it('counts all whitespace toward the exact decoding input limit', () => {
    const input = ' '.repeat(BINARY_INPUT_LIMIT - 8) + '01000001'
    expect(decodeBinary(input)).toBe('A')
    expect(decodeBinary(' '.repeat(BINARY_INPUT_LIMIT))).toBe('')
    expect(() => decodeBinary(input + ' ')).toThrow('1,000,000 UTF-16 code units')
  })

  it('rejects one byte beyond the decoding byte limit even when encoded input fits', () => {
    expect(decodeBinary('01000001'.repeat(BINARY_BYTE_LIMIT))).toBe('A'.repeat(BINARY_BYTE_LIMIT))
    expect(() => decodeBinary('01000001'.repeat(BINARY_BYTE_LIMIT + 1))).toThrow('100,000 UTF-8 bytes')
  })
})
