import { describe, expect, it } from 'vitest'
import { decodeOctal, encodeOctal } from './octal'
import { UTF8_BYTE_INPUT_LIMIT, UTF8_BYTE_LIMIT, UTF8_TEXT_LIMIT } from './utf8-bytes'

describe('strict UTF-8 octal byte conversion', () => {
  it.each([
    ['', ''],
    ['A', '101'],
    ['caf\u00e9 \u{1f34a}', '143 141 146 303 251 040 360 237 215 212'],
    ['\u4e2d', '344 270 255'],
    ['e\u0301', '145 314 201'],
    ['\uFEFF\uFEFFA', '357 273 277 357 273 277 101'],
    ['\0\r\n\t\u007f', '000 015 012 011 177'],
    ['\uFFFD', '357 277 275'],
    ['\x01\x07\x08\x3f\x40', '001 007 010 077 100'],
  ])('encodes three digits per UTF-8 byte and round-trips %j', (text, octal) => {
    expect(encodeOctal(text)).toBe(octal)
    expect(decodeOctal(octal)).toBe(text)
  })

  it('round-trips Unicode range boundaries', () => {
    const text = '\u007f\u0080\u07ff\u0800\ud7ff\ue000\uffff\u{10000}\u{10ffff}'
    expect(decodeOctal(encodeOctal(text))).toBe(text)
  })

  it.each([' ', '\t', '\n', '\v', '\f', '\r'])('accepts ASCII whitespace %j at token boundaries and edges', (separator) => {
    expect(decodeOctal(`${separator}303${separator}251${separator}`)).toBe('\u00e9')
  })

  it('accepts mixed separators and whitespace-only input', () => {
    expect(decodeOctal(' \t101\r\n\v\f102 103 ')).toBe('ABC')
    expect(decodeOctal(' \t\r\n\v\f')).toBe('')
    expect(decodeOctal('000 000')).toBe('\0\0')
  })

  it.each([
    '0', '00', '0000', '101102', '10 1', '000101', '000 00',
    '+101', '-101', '1.0', '1e2', '0o101', '0O101', '0x41', '\\101', '101n',
    '008', '009', '018', '101,102', '101:102', '101_102', 'NaN', 'Infinity',
    '101\u00a0102', '101\u2028102', '101\u00a0', '101\u0085', '101\u2028', '101\u2029',
    '\uFEFF101', '\u200b101', '\uff11\uff10\uff11', '\ud800',
  ])('rejects wrong widths, adjacent tokens, prefixes, non-octal digits, and junk %j', (octal) => {
    expect(() => decodeOctal(octal)).toThrow('exactly three octal digits')
  })

  it.each(['400', '401', '777'])('rejects byte values above octal 377: %s', (octal) => {
    expect(() => decodeOctal(octal)).toThrow('between 000 and 377 inclusive')
  })

  it.each([
    '377', '200', '300 257', '340 200 257', '355 240 200',
    '360 200 200 200', '374 220 200 200', '342 202', '303 050',
  ])('rejects malformed UTF-8 bytes %s instead of replacing them', (octal) => {
    expect(() => decodeOctal(octal)).toThrow('not valid UTF-8')
  })

  it.each(['\ud800', '\udfff', 'ok\ud800tail', '\udc00\ud800'])('rejects unpaired input surrogates %j', (text) => {
    expect(() => encodeOctal(text)).toThrow('unpaired Unicode surrogate')
  })

  it.each([
    { label: 'ASCII', text: 'a', octal: '141', width: 1 },
    { label: 'two-byte Unicode', text: '\u00e9', octal: '303 251', width: 2 },
    { label: 'three-byte Unicode', text: '\u4e2d', octal: '344 270 255', width: 3 },
    { label: 'emoji', text: '\u{1f34a}', octal: '360 237 215 212', width: 4 },
  ])('enforces exact byte and expanded output limits for $label', ({ text, octal, width }) => {
    const repetitions = Math.floor(UTF8_BYTE_LIMIT / width)
    const remainder = UTF8_BYTE_LIMIT % width
    const input = text.repeat(repetitions) + 'a'.repeat(remainder)
    const expected = ((octal + ' ').repeat(repetitions) + '141 '.repeat(remainder)).slice(0, -1)
    const output = encodeOctal(input)
    expect(output).toBe(expected)
    expect(output.length).toBe(399_999)
    expect(decodeOctal(output)).toBe(input)
    expect(() => encodeOctal(input + 'a')).toThrow('100,000')
  })

  it('rejects raw text beyond the inclusive UTF-16 input limit', () => {
    expect(() => encodeOctal('a'.repeat(UTF8_TEXT_LIMIT + 1))).toThrow('100,000 UTF-16 code units')
  })

  it('counts all whitespace toward the exact decoding input limit', () => {
    const input = ' '.repeat(UTF8_BYTE_INPUT_LIMIT - 3) + '101'
    expect(decodeOctal(input)).toBe('A')
    expect(decodeOctal(' '.repeat(UTF8_BYTE_INPUT_LIMIT))).toBe('')
    expect(() => decodeOctal(input + ' ')).toThrow('1,000,000 UTF-16 code units')
  })

  it('enforces the decoding byte limit without truncating output', () => {
    expect(decodeOctal('101 '.repeat(UTF8_BYTE_LIMIT))).toBe('A'.repeat(UTF8_BYTE_LIMIT))
    expect(() => decodeOctal('101 '.repeat(UTF8_BYTE_LIMIT) + '101')).toThrow('100,000 UTF-8 bytes')
  })
})
