import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, runTool, toolExample } from './catalog'
import { cleanUrlTracking, URL_TRACKING_INPUT_LIMIT, URL_TRACKING_OUTPUT_LIMIT, URL_TRACKING_PAIR_LIMIT } from './url-tracking'

describe('URL tracking cleanup', () => {
  it('removes only documented form-decoded names, including duplicates, while preserving unrelated spelling', () => {
    const input = 'HTTPS://us%65r:secret@EXAMPLE.COM:0443/a/../b%2fc?tag=tea+time&UTM_Source=mail+list&tag=tea%20time&%66bclid=one&flag&empty=&gclid=two&gclid=three&dclid&MSCLKID=four&utm_=five&notutm_source=keep&gclidx=keep&utm=keep&msclkid%5B%5D=keep&x=%2f#raw%2f?utm_source=keep'
    expect(JSON.parse(cleanUrlTracking(input))).toEqual({
      cleanedUrl: 'HTTPS://us%65r:secret@EXAMPLE.COM:0443/a/../b%2fc?tag=tea+time&tag=tea%20time&flag&empty=&notutm_source=keep&gclidx=keep&utm=keep&msclkid%5B%5D=keep&x=%2f#raw%2f?utm_source=keep',
      removedParameters: [
        { name: 'UTM_Source', value: 'mail list', raw: 'UTM_Source=mail+list' },
        { name: 'fbclid', value: 'one', raw: '%66bclid=one' },
        { name: 'gclid', value: 'two', raw: 'gclid=two' },
        { name: 'gclid', value: 'three', raw: 'gclid=three' },
        { name: 'dclid', value: '', raw: 'dclid' },
        { name: 'MSCLKID', value: 'four', raw: 'MSCLKID=four' },
        { name: 'utm_', value: 'five', raw: 'utm_=five' },
      ],
    })
  })

  it.each([
    'https://example.com', 'https://example.com/?#', 'https://example.com/?&&#',
    'https://example.com/?q=a+b&q=a%20b&bare&signature=%2f%2F#?utm_source=keep',
    'https://m\u00fcnich.example/caf\u00e9?q=\u96ea',
  ])('preserves the entire URL when no parameters match: %s', (input) => {
    expect(JSON.parse(cleanUrlTracking(input))).toEqual({ cleanedUrl: input, removedParameters: [] })
  })

  it.each([
    ['?utm_source=x#', '#'],
    ['?utm_source=x&fbclid=y', ''],
    ['?&utm_source=x', '?'],
    ['?utm_source=x&&', '?&'],
    ['?a=1&&utm_source=x&b=2&', '?a=1&&b=2&'],
  ])('keeps empty segments and removes the query delimiter only when no segments remain: %s', (query, expected) => {
    expect(JSON.parse(cleanUrlTracking(`https://example.com/${query}`)).cleanedUrl).toBe(`https://example.com/${expected}`)
  })

  it.each([
    '', '/path', '//example.com', 'javascript:alert(1)', 'https:example.com',
    'https:///example.com', 'https://', 'https://?q=x', 'https://:443/',
    'https://[::1/', 'https://bad host/', 'https://example.com:65536/',
    ' https://example.com/', 'https://example.com/\n', 'https://exa\tmple.com/',
    String.raw`https://example.com\path`, 'https://example.com/\ud800',
    'https://example.com/?q=%', 'https://example.com/%2', 'https://example.com/#%zz',
    'https://example.com/?q=%FF', 'https://example.com/%C0%AF', 'https://example.com/#%ED%A0%80',
  ])('rejects invalid URLs/escapes instead of repairing or fetching them: %j', (input) => {
    expect(() => cleanUrlTracking(input)).toThrow()
  })

  it('accepts inclusive input and pair boundaries and rejects one additional unit or pair', () => {
    const prefix = 'https://example.com/'
    const input = prefix + 'a'.repeat(URL_TRACKING_INPUT_LIMIT - prefix.length)
    expect(JSON.parse(cleanUrlTracking(input)).cleanedUrl).toBe(input)
    expect(() => cleanUrlTracking(input + 'a')).toThrow('65,536')
    const pairs = `${prefix}?${Array<string>(URL_TRACKING_PAIR_LIMIT).fill('a').join('&')}`
    expect(JSON.parse(cleanUrlTracking(pairs)).cleanedUrl).toBe(pairs)
    expect(() => cleanUrlTracking(pairs + '&a')).toThrow('1,000')
  })

  it('accepts exactly 100,000 output code units and rejects a 100,001-unit report', () => {
    const prefix = 'https://example.com/?q='
    const budget = URL_TRACKING_OUTPUT_LIMIT - cleanUrlTracking(prefix).length
    const input = prefix + '"'.repeat(Math.floor(budget / 2)) + 'a'.repeat(budget % 2)
    expect(cleanUrlTracking(input)).toHaveLength(URL_TRACKING_OUTPUT_LIMIT)
    expect(() => cleanUrlTracking(input + 'a')).toThrow('would exceed 100,000')
  })
})

describe('URL tracking catalog contract', () => {
  it('exports the cleaned example and removal report as complete JSON with a signature warning', async () => {
    const result = await runTool('url-tracking', toolExample('url-tracking', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(JSON.parse(result.text)).toEqual({
      cleanedUrl: 'https://example.com/tools?tag=tea+time&tag=local%20tools#details',
      removedParameters: [
        { name: 'utm_source', value: 'newsletter', raw: 'utm_source=newsletter' },
        { name: 'fbclid', value: 'example', raw: 'fbclid=example' },
      ],
    })
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    expect(result.message).toMatch(/invalidate signatures.*not opened or fetched/)
  })
})
