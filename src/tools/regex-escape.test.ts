import { describe, expect, it } from 'vitest'
import { escapeRegexLiteral, REGEX_ESCAPE_INPUT_LIMIT, REGEX_ESCAPE_OUTPUT_LIMIT } from './regex-escape'

describe('ECMAScript regex literal escaping', () => {
  it.each([
    ['foo', '\\x66oo'], ['Foo', '\\x46oo'], ['1foo', '\\x31foo'], ['0', '\\x30'],
    ['foo.bar', '\\x66oo\\.bar'], ['foo-bar', '\\x66oo\\x2dbar'], ['_foo', '_foo'],
  ])('escapes the leading ASCII alphanumeric and syntax in %s', (input, expected) => {
    expect(escapeRegexLiteral(input)).toBe(expected)
  })

  it('backslash-escapes regex syntax and the slash delimiter', () => {
    expect(escapeRegexLiteral('^$\\.*+?()[]{}|/')).toBe('\\^\\$\\\\\\.\\*\\+\\?\\(\\)\\[\\]\\{\\}\\|\\/')
  })

  it('uses hex escapes rather than invalid Unicode-mode identity escapes for other punctuators', () => {
    expect(escapeRegexLiteral(",-=<>#&!%:;@~'`\"")).toBe('\\x2c\\x2d\\x3d\\x3c\\x3e\\x23\\x26\\x21\\x25\\x3a\\x3b\\x40\\x7e\\x27\\x60\\x22')
  })

  it('uses the five control escapes and preserves other non-whitespace controls as RegExp.escape does', () => {
    expect(escapeRegexLiteral('\t\n\v\f\r')).toBe('\\t\\n\\v\\f\\r')
    expect(escapeRegexLiteral('\u0000\u0001\b\u007f\u0085')).toBe('\u0000\u0001\b\u007f\u0085')
  })

  it('escapes ECMAScript whitespace and Unicode line terminators without escaping other Unicode', () => {
    const input = ' \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\uFEFF'
    expect(escapeRegexLiteral(input)).toBe('\\x20\\xa0\\u1680\\u2000\\u2001\\u2002\\u2003\\u2004\\u2005\\u2006\\u2007\\u2008\\u2009\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff')
    expect(escapeRegexLiteral('\u180e\u200b\u00e9e\u0301\u{1f34a}\u{10ffff}')).toBe('\u180e\u200b\u00e9e\u0301\u{1f34a}\u{10ffff}')
  })

  it.each([
    '', '1 + (caf\u00e9) / [a-z]\n\u{1f34a}', '^$\\.*+?()[]{}|/',
    ",-=<>#&!%:;@~'`\"", '\u0000\b\t\n\v\f\r\u2028\u2029',
    '\u00e9e\u0301\u2764\ufe0f\u{1f34a}', '\\u0041\\1\\x0', '\ud800x\udc00',
  ])('constructs literal matching patterns in ordinary and Unicode modes for %j', (input) => {
    const escaped = escapeRegexLiteral(input)
    for (const flags of ['', 'u']) {
      const regex = new RegExp(`^(?:${escaped})$`, flags)
      expect(regex.exec(input)?.[0]).toBe(input)
      expect(regex.test(input + 'extra')).toBe(false)
    }
  })

  it('keeps leading digits separate from adjacent backreferences and NUL escapes', () => {
    for (const flags of ['', 'u']) {
      const backreference = new RegExp(`^(a)\\1${escapeRegexLiteral('1foo')}$`, flags)
      expect(backreference.test('aa1foo')).toBe(true)
      expect(backreference.test('a\tfoo')).toBe(false)
      const nul = new RegExp(`^\\0${escapeRegexLiteral('1')}$`, flags)
      expect(nul.test('\u00001')).toBe(true)
    }
  })

  it.each([
    ['\ud800', '\\ud800'], ['\udfff', '\\udfff'], ['\ud800x', '\\ud800x'],
    ['\ud800\ud800', '\\ud800\\ud800'], ['\udc00\ud800', '\\udc00\\ud800'],
    ['\ud800\udc00', '\u{10000}'],
  ])('preserves lone surrogate units as ASCII escapes for lossless UTF-8 output %j', (input, expected) => {
    const escaped = escapeRegexLiteral(input)
    expect(escaped).toBe(expected)
    expect(new TextDecoder().decode(new TextEncoder().encode(escaped))).toBe(escaped)
  })

  it('works when the browser has no native RegExp.escape', () => {
    const descriptor = Object.getOwnPropertyDescriptor(RegExp, 'escape')
    Object.defineProperty(RegExp, 'escape', { configurable: true, value: undefined })
    try {
      expect(escapeRegexLiteral('1-a/b\n')).toBe('\\x31\\x2da\\/b\\n')
    } finally {
      if (descriptor) Object.defineProperty(RegExp, 'escape', descriptor)
      else Reflect.deleteProperty(RegExp, 'escape')
    }
  })

  const nativeEscape: unknown = Reflect.get(RegExp, 'escape')
  it.skipIf(typeof nativeEscape !== 'function')('matches native RegExp.escape across the BMP and supplementary samples when available', () => {
    if (typeof nativeEscape !== 'function') throw new Error('Native RegExp.escape is unavailable for this comparison')
    const bmp = Array.from({ length: 0x10000 }, (_, unit) => String.fromCharCode(unit)).join('')
    for (const input of [bmp, 'a' + bmp, '1' + bmp, '\u{10000}\u{1f34a}\u{10ffff}']) {
      expect(escapeRegexLiteral(input)).toBe(nativeEscape(input))
    }
  })

  it('accepts the exact UTF-16 input limit and rejects one additional unit', () => {
    const input = 'a'.repeat(REGEX_ESCAPE_INPUT_LIMIT)
    expect(escapeRegexLiteral(input)).toBe('\\x61' + 'a'.repeat(REGEX_ESCAPE_INPUT_LIMIT - 1))
    expect(() => escapeRegexLiteral(input + 'a')).toThrow('100,000')
  })

  it('accepts the exact expanded output limit and rejects one extra output unit without truncation', () => {
    const separators = Math.floor(REGEX_ESCAPE_OUTPUT_LIMIT / 6)
    const suffix = 'a'.repeat(REGEX_ESCAPE_OUTPUT_LIMIT % 6)
    const input = '\u2028'.repeat(separators) + suffix
    const output = escapeRegexLiteral(input)
    expect(output).toBe('\\u2028'.repeat(separators) + suffix)
    expect(output).toHaveLength(REGEX_ESCAPE_OUTPUT_LIMIT)
    expect(() => escapeRegexLiteral(input + 'a')).toThrow('500,000')
  })
})
