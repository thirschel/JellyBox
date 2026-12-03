import { describe, expect, it } from 'vitest'
import { BASE32_BYTE_LIMIT, BASE32_INPUT_LIMIT, decodeBase32, encodeBase32 } from './base32'

describe('RFC 4648 UTF-8 Base32', () => {
  it.each([
    ['', ''],
    ['f', 'MY======'],
    ['fo', 'MZXQ===='],
    ['foo', 'MZXW6==='],
    ['foob', 'MZXW6YQ='],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI======'],
    ['caf\u00e9 \u{1f34a}', 'MNQWNQ5JEDYJ7DMK'],
    ['\uFEFFhello', '565362DFNRWG6==='],
    ['\uFEFF\uFEFF', '56537353X4======'],
    ['e\u0301', 'MXGIC==='],
    ['\0\r\n\t', 'AAGQUCI='],
  ])('encodes uppercase padded output and decodes either case for %j', (text, encoded) => {
    expect(encodeBase32(text)).toBe(encoded)
    expect(decodeBase32(encoded)).toBe(text)
    expect(decodeBase32(encoded.toLowerCase())).toBe(text)
  })

  it('ignores only documented ASCII whitespace, including inside the padding', () => {
    expect(decodeBase32(' \tMz\nXw6yTb\rOi=\t=====\n')).toBe('foobar')
    expect(decodeBase32(' \t\r\n')).toBe('')
    const boundaries = '\u007f\u0080\u07ff\u0800\ud7ff\ue000\uffff\u{10000}\u{10ffff}'
    expect(decodeBase32(encodeBase32(boundaries))).toBe(boundaries)
  })

  it.each([
    'M', 'MY', 'MZXQ', 'MZXW6', 'MZXW6YQ', 'MZXW6YTBOI', 'A=======', 'AAA=====', 'AAAAAA==',
    'MY=====', 'MY=======', '========', 'M=Y=====', 'MY=====A', 'MY======MY======',
    'M0======', 'M1======', 'M8======', 'M9======', 'M-======', 'M_======', 'M+======', 'M/======',
    'MY======\u00a0', 'MY======\v', 'MY======\f', 'MY======\u2028', '\uFEFFMY======', '\u00df======', '\ud800',
  ])('rejects invalid lengths, noncanonical padding, whitespace, and alphabets in %j', (input) => {
    expect(() => decodeBase32(input)).toThrow('correct "=" padding')
  })

  it.each(['MZ======', 'MZXR====', 'MZXW7===', 'MZXW6YR='])('rejects nonzero trailing padding bits in %s', (input) => {
    expect(() => decodeBase32(input)).toThrow('non-zero padding bits')
  })

  it.each(['74======', 'QA======', 'YCXQ====', '5WQIA===', '6SIIBAA=', '4KBA===='])('rejects invalid UTF-8 bytes in %s', (input) => {
    expect(() => decodeBase32(input)).toThrow('not valid UTF-8')
  })

  it.each(['\ud800', '\udc00', 'ok\ud800tail', '\udc00\ud800'])('rejects unpaired input surrogates in %j', (input) => {
    expect(() => encodeBase32(input)).toThrow('unpaired Unicode surrogate')
  })

  it('enforces inclusive byte/expanded output limits and decodes the complete largest ASCII result', () => {
    const text = 'a'.repeat(BASE32_BYTE_LIMIT)
    const encoded = encodeBase32(text)
    expect(encoded).toBe('MFQWCYLB'.repeat(BASE32_BYTE_LIMIT / 5))
    expect(decodeBase32(encoded)).toBe(text)
    expect(() => encodeBase32(text + 'a')).toThrow('1,000,000 UTF-8 bytes')
    expect(() => decodeBase32(encoded + 'A')).toThrow('1,600,000 UTF-16 code units')
  })

  it('counts UTF-8 bytes rather than UTF-16 units at the encoding boundary', () => {
    const text = '\u0800'.repeat(Math.floor(BASE32_BYTE_LIMIT / 3)) + 'a'
    const encoded = encodeBase32(text)
    expect(encoded.length).toBe(1_600_000)
    expect(decodeBase32(encoded)).toBe(text)
    expect(() => encodeBase32(text + 'a')).toThrow('1,000,000 UTF-8 bytes')
  })

  it('counts ignored whitespace toward the exact decoding input limit', () => {
    const encoded = ' '.repeat(BASE32_INPUT_LIMIT - 8) + 'MY======'
    expect(decodeBase32(encoded)).toBe('f')
    expect(decodeBase32(' '.repeat(BASE32_INPUT_LIMIT))).toBe('')
    expect(() => decodeBase32(encoded + ' ')).toThrow('1,600,000 UTF-16 code units')
  })
})
