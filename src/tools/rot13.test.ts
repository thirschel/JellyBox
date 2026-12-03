import { describe, expect, it } from 'vitest'
import { ROT13_INPUT_LIMIT, rot13 } from './rot13'

describe('ASCII-only ROT13', () => {
  it.each([
    ['', ''],
    ['Hello, Jellybox!', 'Uryyb, Wryylobk!'],
    ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', 'NOPQRSTUVWXYZABCDEFGHIJKLMnopqrstuvwxyzabcdefghijklm'],
    ['\uFEFFcaf\u00e9 e\u0301 \u{1f34a}', '\uFEFFpns\u00e9 r\u0301 \u{1f34a}'],
    ['<script>alert("Hi")</script>', '<fpevcg>nyreg("Uv")</fpevcg>'],
  ])('rotates ASCII letters and restores %j with the same operation', (text, expected) => {
    expect(rot13(text)).toBe(expected)
    expect(rot13(expected)).toBe(text)
  })

  it('preserves punctuation, controls, BOMs, non-ASCII letters, and supplementary Unicode without normalization', () => {
    const untouched = '0123456789 @[]\\^_`{|}~\0\t\r\n\uFEFF\uFEFF\u00c9\u00df\u0130\u0131\u017f\u212a\u0391\u03a9\u0410\u4e2d\u{1f34a}\u{10ffff}'
    expect(rot13(untouched)).toBe(untouched)
  })

  it.each(['\ud800', '\udc00', 'ok\ud800tail', '\udc00\ud800'])('rejects unpaired input surrogates in %j', (text) => {
    expect(() => rot13(text)).toThrow('unpaired Unicode surrogate')
  })

  it('keeps complete output at the inclusive UTF-16 input limit without expansion', () => {
    const text = 'Az\u{1f34a}\uFEFF'.repeat(ROT13_INPUT_LIMIT / 5)
    const expected = 'Nm\u{1f34a}\uFEFF'.repeat(ROT13_INPUT_LIMIT / 5)
    expect(rot13(text)).toBe(expected)
    expect(rot13(expected)).toBe(text)
    expect(() => rot13(text + 'A')).toThrow('2,000,000 UTF-16 code units')
  })
})
