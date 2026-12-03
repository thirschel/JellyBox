import { describe, expect, it } from 'vitest'
import { convertQueryString, QUERY_INPUT_LIMIT, QUERY_OUTPUT_LIMIT, QUERY_PAIR_LIMIT } from './query-string'

describe('query string parsing', () => {
  it('preserves order, duplicate keys, empty keys/values, and values containing equals signs', () => {
    expect(JSON.parse(convertQueryString('?tag=one&flag&tag=two&=value&empty=&eq=a=b&=', 'parse'))).toEqual([
      ['tag', 'one'], ['flag', ''], ['tag', 'two'], ['', 'value'], ['empty', ''], ['eq', 'a=b'], ['', ''],
    ])
    expect(JSON.parse(convertQueryString('__proto__=one&constructor=two&__proto__=three', 'parse'))).toEqual([
      ['__proto__', 'one'], ['constructor', 'two'], ['__proto__', 'three'],
    ])
  })

  it('uses form spaces and strict UTF-8 decoding without resplitting decoded separators', () => {
    expect(JSON.parse(convertQueryString('q=tea+%26+coffee&plus=%2B&unicode=caf%C3%A9+%F0%9F%8D%8A&encoded=%26%3D%3F%23%25', 'parse'))).toEqual([
      ['q', 'tea & coffee'], ['plus', '+'], ['unicode', 'caf\u00e9 \u{1f34a}'], ['encoded', '&=?#%'],
    ])
  })

  it.each(['', '?', '&', '?&&'])('parses empty query text and empty segments as no pairs: %j', (input) => {
    expect(convertQueryString(input, 'parse')).toBe('[]')
  })

  it('skips empty segments, strips only one leading question mark, and preserves whitespace and literal hashes', () => {
    expect(JSON.parse(convertQueryString('?&a&&b=&=&&', 'parse'))).toEqual([['a', ''], ['b', ''], ['', '']])
    expect(JSON.parse(convertQueryString('??key=value#fragment& spaced = x &bom=%EF%BB%BF&replacement=%EF%BF%BD', 'parse'))).toEqual([
      ['?key', 'value#fragment'], [' spaced ', ' x '], ['bom', '\uFEFF'], ['replacement', '\uFFFD'],
    ])
  })

  it.each(['%', '%0', '%GG', '%C0%AF', '%E9', '%E2%28%A1', '%ED%A0%80', '%F4%90%80%80'])('rejects malformed escapes and invalid UTF-8 in keys or values: %s', (value) => {
    expect(() => convertQueryString(`key=${value}`, 'parse')).toThrow('percent escapes or UTF-8')
    expect(() => convertQueryString(`${value}=value`, 'parse')).toThrow('percent escapes or UTF-8')
  })

  it.each([
    'https://example.test/path?a=1',
    'HTTP://example.test',
    '//example.test/path?a=1',
    ' \nhttps://example.test?a=1',
    '?https://example.test?a=1',
    'file:///local/path?a=1',
    'mailto:person@example.test',
  ])('rejects full URLs and URL-like prefixes instead of treating them as query keys: %j', (input) => {
    expect(() => convertQueryString(input, 'parse')).toThrow('not a full URL')
  })

  it('accepts a URL as a value and percent-encoded URL-like keys as inert data', () => {
    expect(JSON.parse(convertQueryString('next=https://example.test/path?x=1#fragment&https%3A%2F%2Fexample.test=value', 'parse'))).toEqual([
      ['next', 'https://example.test/path?x=1#fragment'], ['https://example.test', 'value'],
    ])
  })
})

describe('query string building', () => {
  it('serializes ordered string pairs with form escaping, duplicates, and empty keys/values', () => {
    const pairs = [
      ['tag', 'a'], ['tag', ''], ['', 'value'], ['', ''], ['sp ace', '+~*'],
      ['unicode', 'caf\u00e9 \u{1f34a}'], ['reserved', 'a&b=c#d?%'],
    ]
    expect(convertQueryString(JSON.stringify(pairs), 'build')).toBe(
      'tag=a&tag=&=value&=&sp+ace=%2B%7E*&unicode=caf%C3%A9+%F0%9F%8D%8A&reserved=a%26b%3Dc%23d%3F%25',
    )
    expect(convertQueryString('[]', 'build')).toBe('')
  })

  it('round-trips Unicode spelling, control characters, brackets, quotes, and prototype-like keys', () => {
    const pairs = [['__proto__', '\u0000\r\n\t\uFEFF'], ['["\\', '}]'], ['e\u0301', '\u{1f34a}'], ['constructor', ''], ['__proto__', 'again']]
    expect(JSON.parse(convertQueryString(convertQueryString(JSON.stringify(pairs), 'build'), 'parse'))).toEqual(pairs)
  })

  it.each(['', ' ', 'not JSON', '[["a","b"],]', "[['a','b']]"])('rejects invalid JSON: %j', (input) => {
    expect(() => convertQueryString(input, 'build')).toThrow('Invalid JSON')
  })

  it.each([
    '{}', 'null', '"query"', '0', '[null]', '["key","value"]', '[["a"]]', '[["a","b","c"]]',
    '[["a",1]]', '[[true,"b"]]', '[["a",false]]', '[["a",null]]', '[["a",{}]]', '[[["a"],"b"]]',
  ])('rejects non-pair shapes and non-string values without coercion: %s', (input) => {
    expect(() => convertQueryString(input, 'build')).toThrow()
  })
})

describe('query string resource and Unicode boundaries', () => {
  it.each(['\uD800', '\uDC00'])('rejects unpaired surrogates in raw query text and decoded JSON strings', (surrogate) => {
    expect(() => convertQueryString(`key=${surrogate}`, 'parse')).toThrow('surrogate')
    expect(() => convertQueryString(JSON.stringify([['key', surrogate]]), 'build')).toThrow('surrogate')
    expect(() => convertQueryString(JSON.stringify([[surrogate, 'value']]), 'build')).toThrow('surrogate')
  })

  it('enforces the inclusive input limit in both modes', () => {
    const query = `k=${'a'.repeat(QUERY_INPUT_LIMIT - 2)}`
    expect(JSON.parse(convertQueryString(query, 'parse'))).toEqual([['k', query.slice(2)]])
    expect(() => convertQueryString(`${query}a`, 'parse')).toThrow('100,000')
    const value = 'a'.repeat(QUERY_INPUT_LIMIT - JSON.stringify([['k', '']]).length)
    const json = JSON.stringify([['k', value]])
    expect(json).toHaveLength(QUERY_INPUT_LIMIT)
    expect(convertQueryString(json, 'build')).toBe(`k=${value}`)
    expect(() => convertQueryString(`${json} `, 'build')).toThrow('100,000')
  })

  it('accepts exactly 1,000 pairs and rejects the next pair in both modes', () => {
    const pairs = Array.from({ length: QUERY_PAIR_LIMIT }, () => ['a', 'b'])
    const query = pairs.map(() => 'a=b').join('&')
    expect(JSON.parse(convertQueryString(query, 'parse'))).toEqual(pairs)
    expect(convertQueryString(JSON.stringify(pairs), 'build')).toBe(query)
    expect(() => convertQueryString(`${query}&a=b`, 'parse')).toThrow('1,000')
    expect(() => convertQueryString(JSON.stringify([...pairs, ['a', 'b']]), 'build')).toThrow('1,000')
  })

  it('rejects excessive builder depth before parsing deeply nested JSON', () => {
    expect(() => convertQueryString('['.repeat(10_000) + '0' + ']'.repeat(10_000), 'build')).toThrow('2 container levels')
    expect(() => convertQueryString('[["key",["nested"]]]', 'build')).toThrow('2 container levels')
  })

  it('bounds complete JSON output including escaped control-character expansion', () => {
    const overhead = JSON.stringify([['k', '']], null, 2).length
    const controls = Math.floor((QUERY_OUTPUT_LIMIT - overhead) / 6)
    const value = '\u0000'.repeat(controls) + 'a'.repeat(QUERY_OUTPUT_LIMIT - overhead - controls * 6)
    expect(convertQueryString(`k=${value}`, 'parse')).toHaveLength(QUERY_OUTPUT_LIMIT)
    expect(() => convertQueryString(`k=${value}a`, 'parse')).toThrow('500,000')
  })

  it('bounds complete form output including UTF-8 percent-encoding expansion', () => {
    const characters = Math.floor((QUERY_OUTPUT_LIMIT - 2) / 9)
    const value = '\u0800'.repeat(characters) + 'a'.repeat(QUERY_OUTPUT_LIMIT - 2 - characters * 9)
    expect(convertQueryString(JSON.stringify([['k', value]]), 'build')).toHaveLength(QUERY_OUTPUT_LIMIT)
    expect(() => convertQueryString(JSON.stringify([['k', `${value}a`]]), 'build')).toThrow('500,000')
  })
})
