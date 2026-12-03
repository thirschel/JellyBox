import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, runTool, toolExample } from './catalog'
import { parseUrl, URL_PARSER_INPUT_LIMIT, URL_PARSER_OUTPUT_LIMIT } from './url-parser'

describe('HTTP(S) URL inspection', () => {
  it('returns normalized components, encoded credentials, and ordered duplicate query entries', () => {
    const rawQuery = 'x=%2f&x=%2F&space=a+b&plus=%2B&flag&empty='
    const result = JSON.parse(parseUrl(`HTTPS://us%65r:pa%3Ass@EXAMPLE.COM:0443/a/../b%2fc?${rawQuery}#part%20one`))
    expect(result).toEqual({
      href: `https://us%65r:pa%3Ass@example.com/b%2fc?${rawQuery}#part%20one`,
      protocol: 'https:',
      origin: 'https://example.com',
      username: 'us%65r',
      password: 'pa%3Ass',
      host: 'example.com',
      hostname: 'example.com',
      port: '',
      pathname: '/b%2fc',
      search: `?${rawQuery}`,
      rawQuery,
      hash: '#part%20one',
      queryEntries: [
        { name: 'x', value: '/' },
        { name: 'x', value: '/' },
        { name: 'space', value: 'a b' },
        { name: 'plus', value: '+' },
        { name: 'flag', value: '' },
        { name: 'empty', value: '' },
      ],
    })
  })

  it.each([
    ['HTTP://EXAMPLE.COM:80', 'http://example.com/', 'http:', 'http://example.com', 'example.com', ''],
    ['https://example.com:443/', 'https://example.com/', 'https:', 'https://example.com', 'example.com', ''],
    ['https://example.com:8443/', 'https://example.com:8443/', 'https:', 'https://example.com:8443', 'example.com:8443', '8443'],
    ['http://example.com:0/', 'http://example.com:0/', 'http:', 'http://example.com:0', 'example.com:0', '0'],
  ])('normalizes default ports and keeps explicit nondefault ports in %s', (input, href, protocol, origin, host, port) => {
    expect(JSON.parse(parseUrl(input))).toMatchObject({ href, protocol, origin, host, port, pathname: '/' })
  })

  it('normalizes IPv6 spelling while retaining hostname brackets and a nondefault port', () => {
    expect(JSON.parse(parseUrl('http://[2001:0DB8:0:0:0:0:0:1]:8080/a'))).toMatchObject({
      href: 'http://[2001:db8::1]:8080/a',
      origin: 'http://[2001:db8::1]:8080',
      host: '[2001:db8::1]:8080',
      hostname: '[2001:db8::1]',
      port: '8080',
      pathname: '/a',
    })
  })

  it('normalizes Unicode hostnames and escapes paths without changing the original raw query', () => {
    const result = JSON.parse(parseUrl('https://m\u00fcnich.example/caf\u00e9/\u{1f34a}?q=\u96ea&literal=a b#caf\u00e9'))
    expect(result).toMatchObject({
      href: 'https://xn--mnich-kva.example/caf%C3%A9/%F0%9F%8D%8A?q=%E9%9B%AA&literal=a%20b#caf%C3%A9',
      hostname: 'xn--mnich-kva.example',
      pathname: '/caf%C3%A9/%F0%9F%8D%8A',
      search: '?q=%E9%9B%AA&literal=a%20b',
      rawQuery: 'q=\u96ea&literal=a b',
      hash: '#caf%C3%A9',
      queryEntries: [{ name: 'q', value: '\u96ea' }, { name: 'literal', value: 'a b' }],
    })
  })

  it('uses WHATWG dot-segment and form-decoding semantics without rebuilding the query', () => {
    const result = JSON.parse(parseUrl('http://127.1/a/%2e%2E/b?%61=%FF&__proto__=data&&a=2&=empty-name'))
    expect(result).toMatchObject({
      hostname: '127.0.0.1',
      pathname: '/b',
      rawQuery: '%61=%FF&__proto__=data&&a=2&=empty-name',
      queryEntries: [
        { name: 'a', value: '\ufffd' },
        { name: '__proto__', value: 'data' },
        { name: 'a', value: '2' },
        { name: '', value: 'empty-name' },
      ],
    })
  })

  it('distinguishes missing and empty queries and does not parse a fragment as query data', () => {
    expect(JSON.parse(parseUrl('https://example.com/#?not=a-query'))).toMatchObject({
      rawQuery: null, search: '', hash: '#?not=a-query', queryEntries: [],
    })
    expect(JSON.parse(parseUrl('https://example.com/?#'))).toMatchObject({
      href: 'https://example.com/?#', rawQuery: '', search: '', hash: '', queryEntries: [],
    })
  })
})

describe('URL admission and complete-output limits', () => {
  it.each([
    '', 'example.com/path', '/path', '//example.com/path', '?q=value', '#fragment',
    'https:example.com', 'https:/example.com', 'https:///example.com', 'https://',
    'https://?q=value', 'https://#fragment', 'https://:443/', 'https://[::1/',
    'https://[not-ip]/', 'https://bad host/', 'https://example.com:65536/',
    'https://example.com:-1/', 'https://example.com:abc/',
  ])('rejects relative, missing-host, and malformed URLs without guessing: %j', (input) => {
    expect(() => parseUrl(input)).toThrow(/absolute http:\/\/|Invalid HTTP\(S\) URL/)
  })

  it.each([
    'ftp://example.com/', 'ws://example.com/', 'wss://example.com/',
    'file:///private.txt', 'data:text/html,<h1>data</h1>', 'javascript:alert(1)',
  ])('rejects disallowed schemes: %s', (input) => {
    expect(() => parseUrl(input)).toThrow('other schemes are unsupported')
  })

  it.each([
    ' https://example.com/', 'https://example.com/ ', 'https://example.com/\n',
    'https://exa\tmple.com/', 'https://example.com/\u0000path',
    'https://example.com/\u007f', String.raw`https:\\example.com\path`,
    String.raw`https://example.com/?path=C:\private`,
  ])('rejects whitespace/control/backslash fixups: %j', (input) => {
    expect(() => parseUrl(input)).toThrow('Remove surrounding whitespace and control characters')
  })

  it.each(['%', '%2', '%zz', '%2g'])('rejects broken percent escapes: %s', (escape) => {
    expect(() => parseUrl(`https://example.com/path${escape}?private=marker`)).toThrow('Invalid percent escape')
  })

  it('rejects unpaired surrogates instead of replacing input data', () => {
    expect(() => parseUrl('https://example.com/\ud800')).toThrow('unpaired Unicode surrogate')
  })

  it('does not echo credentials or private input in native-parser errors', () => {
    expect(() => parseUrl('https://private-user:private-password@example.com:99999/private-marker')).toThrow(
      'Invalid HTTP(S) URL. Check the hostname, IPv6 brackets, and port (0-65535).',
    )
  })

  it('accepts the inclusive input boundary and rejects one additional code unit', () => {
    const prefix = 'https://example.com/'
    const path = 'a'.repeat(URL_PARSER_INPUT_LIMIT - prefix.length)
    const input = prefix + path
    expect(input).toHaveLength(65_536)
    expect(JSON.parse(parseUrl(input)).pathname).toBe(`/${path}`)
    expect(() => parseUrl(input + 'a')).toThrow('65,536')
  })

  it('accepts exactly 500,000 output code units and rejects a 500,001-unit result', () => {
    const prefix = `https://example.com/?q=${'\u6f22'.repeat(24_982)}`
    expect(parseUrl(prefix + 'aaa')).toHaveLength(URL_PARSER_OUTPUT_LIMIT)
    expect(() => parseUrl(prefix + 'a&&&')).toThrow('would exceed 500,000')
  })
})

describe('URL parser catalog contract', () => {
  it('runs the example as complete JSON with JSON download metadata and a privacy notice', async () => {
    const result = await runTool('url-parser', toolExample('url-parser', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(JSON.parse(result.text)).toMatchObject({
      protocol: 'https:',
      host: 'example.com',
      pathname: '/tools',
      queryEntries: [
        { name: 'tag', value: 'data' },
        { name: 'tag', value: 'url' },
        { name: 'query', value: 'tea time' },
      ],
    })
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    expect(result.message).toMatch(/WHATWG.*credentials.*not opened or fetched/)
  })
})
