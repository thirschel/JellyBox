import { describe, expect, it } from 'vitest'
import {
  cleanupText, convertCase, countText, decodeBase64, encodeBase64, transformJson, transformUrl,
} from './text'
import type { CleanupOptions } from './text'

describe('JSON workspace', () => {
  it('formats nested values and empty containers without changing string contents', () => {
    expect(transformJson(' { "text" : "a : [ b ]", "items": [1, {}, []] } ', 'format')).toBe(
      '{\n  "text": "a : [ b ]",\n  "items": [\n    1,\n    {},\n    []\n  ]\n}',
    )
    expect(transformJson('{"a":[true]}', 'format', 'tab')).toBe('{\n\t"a": [\n\t\ttrue\n\t]\n}')
  })

  it('preserves high-precision numbers, duplicate keys, escapes, and negative zero', () => {
    const input = String.raw` { "n" : 9007199254740993, "n": 1.2300e+99, "s": "\u0061\\\"", "z": -0 } `
    const expected = String.raw`{"n":9007199254740993,"n":1.2300e+99,"s":"\u0061\\\"","z":-0}`
    expect(transformJson(input, 'minify')).toBe(expected)
    expect(transformJson(transformJson(input, 'format'), 'minify')).toBe(expected)
    expect(transformJson(input, 'validate')).toBe(input)
  })

  it.each(['', ' ', '{"a":}', '[1,]', 'NaN', 'undefined', '{unquoted:1}', '01'])('rejects invalid JSON %j', (input) => {
    expect(() => transformJson(input, 'format')).toThrow()
  })

  it('accepts top-level scalars and limits expanding formatted output', () => {
    expect(transformJson(' null ', 'minify')).toBe('null')
    expect(transformJson('"hello"', 'format')).toBe('"hello"')
    const deeplyNested = '['.repeat(2500) + '0' + ']'.repeat(2500)
    expect(() => transformJson(deeplyNested, 'format')).toThrow('8 million')
    expect(transformJson(deeplyNested, 'minify')).toBe(deeplyNested)
  })

  it('handles a large string within the workspace input budget', () => {
    const input = JSON.stringify('a'.repeat(1_000_000))
    expect(transformJson(input, 'minify')).toBe(input)
  })
})

describe('UTF-8 Base64 workspace', () => {
  it.each(['', 'Hello', 'caf\u00e9 \u{1f34a}', '\uFEFFkeep this BOM', 'a'.repeat(100_000)])('round-trips UTF-8 text', (input) => {
    expect(decodeBase64(encodeBase64(input))).toBe(input)
  })

  it('accepts only documented whitespace and canonical padded standard Base64', () => {
    expect(decodeBase64(' S GVs\nbG8=\r\t')).toBe('Hello')
    for (const input of ['a', 'Zg', 'Zg=', '====', 'Zg===', 'Z=g=', 'Zh==', 'Zm9=', '_w==', '-w==', 'Zg==\u00a0']) {
      expect(() => decodeBase64(input), input).toThrow()
    }
  })

  it('rejects invalid UTF-8 instead of replacing bytes or surrogates', () => {
    for (const input of ['/w==', 'wK8=', '7aCA']) expect(() => decodeBase64(input)).toThrow('UTF-8')
    expect(() => encodeBase64('\ud800')).toThrow('surrogate')
    expect(() => encodeBase64('\udc00')).toThrow('surrogate')
  })
})

describe('URL component workspace', () => {
  it('round-trips Unicode and punctuation without interpreting plus as space', () => {
    const input = 'caf\u00e9 & tea/a+b?'
    expect(transformUrl(input, 'encode')).toBe('caf%C3%A9%20%26%20tea%2Fa%2Bb%3F')
    expect(transformUrl(transformUrl(input, 'encode'), 'decode')).toBe(input)
    expect(transformUrl('a+b', 'decode')).toBe('a+b')
    expect(transformUrl('', 'decode')).toBe('')
  })

  it.each(['%', '%2', '%ZZ', '%FF', '%C0%AF', '%ED%A0%80'])('rejects malformed URL input %s', (input) => {
    expect(() => transformUrl(input, 'decode')).toThrow('Invalid URL')
  })

  it('rejects raw unpaired Unicode in either direction', () => {
    expect(() => transformUrl('\ud800', 'encode')).toThrow('surrogate')
    expect(() => transformUrl('\udc00', 'decode')).toThrow('surrogate')
  })
})

describe('text counts and case conversion', () => {
  it('counts code points, UTF-8 bytes, whitespace-delimited words, and CR/LF lines', () => {
    expect(countText('A \u{1f34a}\r\n')).toEqual({ words: 2, characters: 5, bytes: 8, lines: 2 })
    expect(countText('')).toEqual({ words: 0, characters: 0, bytes: 0, lines: 0 })
    expect(countText('one\rtwo\nthree\r\nfour')).toMatchObject({ words: 4, lines: 4 })
    expect(countText('e\u0301')).toMatchObject({ characters: 2, bytes: 3 })
  })

  it('converts Unicode letter case while preserving punctuation in title case', () => {
    expect(convertCase('Gr\u00fc\u00dfe!', 'upper')).toBe('GR\u00dcSSE!')
    expect(convertCase('HELLO, WORLD!', 'title')).toBe('Hello, World!')
    expect(convertCase('Hello WORLD', 'lower')).toBe('hello world')
  })

  it('splits acronyms, camel-case boundaries, and punctuation for identifiers', () => {
    expect(convertCase('XMLHttpRequest / foo-bar', 'snake')).toBe('xml_http_request_foo_bar')
    expect(convertCase('XMLHttpRequest / foo-bar', 'kebab')).toBe('xml-http-request-foo-bar')
    expect(convertCase('XMLHttpRequest / foo-bar', 'camel')).toBe('xmlHttpRequestFooBar')
    expect(convertCase('caf\u00e9 d\u00e9j\u00e0', 'camel')).toBe('caf\u00e9D\u00e9j\u00e0')
    expect(convertCase('   !!! ', 'camel')).toBe('')
  })
})

describe('explicit text cleanup', () => {
  const none: CleanupOptions = { trimLines: false, collapseSpaces: false, removeBlankLines: false, deduplicate: false, sort: 'none' }

  it('only normalizes line endings when no optional step is selected', () => {
    expect(cleanupText('  b  \r\n\r a \r', none)).toBe('  b  \n\n a \n')
    expect(cleanupText('', none)).toBe('')
  })

  it('applies trim, collapse, remove blank, deduplicate, then deterministic sort', () => {
    expect(cleanupText('  b  b\r\nA\r\n\r\n b\t b \r\na\r\nA', {
      trimLines: true, collapseSpaces: true, removeBlankLines: true, deduplicate: true, sort: 'ascending',
    })).toBe('A\na\nb b')
    expect(cleanupText('a\nA\nb', { ...none, sort: 'descending' })).toBe('b\na\nA')
    expect(cleanupText('b\na\nb', { ...none, deduplicate: true })).toBe('b\na')
  })
})
