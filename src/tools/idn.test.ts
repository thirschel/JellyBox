import { describe, expect, it } from 'vitest'
import { inspectIdn } from './idn'

describe('browser WHATWG/IDNA hostname inspection', () => {
  it('reports browser ASCII and verified Unicode labels with normalization/security caveats', () => {
    const input = 'B\u00dcCHER\u3002example.'
    const result = JSON.parse(inspectIdn(input))
    expect(result).toMatchObject({
      inputHostname: input,
      asciiHostname: 'xn--bcher-kva.example.',
      unicodeHostname: 'b\u00fccher.example.',
      trailingDot: true,
      labels: [
        { index: 1, ascii: 'xn--bcher-kva', unicode: 'b\u00fccher', isPunycode: true },
        { index: 2, ascii: 'example', unicode: 'example', isPunycode: false },
      ],
    })
    expect(result.warnings.join(' ')).toContain('normalization')
    expect(result.warnings.join(' ')).toContain('not a safety verdict')
  })

  it.each([
    ['xn--bcher-kva.example', 'xn--bcher-kva.example', 'b\u00fccher.example'],
    ['XN--BCHER-KVA.EXAMPLE', 'xn--bcher-kva.example', 'b\u00fccher.example'],
    ['fa\u00df.de', 'xn--fa-hia.de', 'fa\u00df.de'],
    ['e\u0301.example', 'xn--9ca.example', '\u00e9.example'],
    ['\uff45\uff58\uff41\uff4d\uff50\uff4c\uff45\uff0eCOM', 'example.com', 'example.com'],
    ['example\uff61com', 'example.com', 'example.com'],
    ['localhost', 'localhost', 'localhost'],
    ['\u4f8b\u3048.\u30c6\u30b9\u30c8', 'xn--r8jz45g.xn--zckzah', '\u4f8b\u3048.\u30c6\u30b9\u30c8'],
  ])('inspects %j without guessing a URL or running DNS', (input, asciiHostname, unicodeHostname) => {
    expect(JSON.parse(inspectIdn(input))).toMatchObject({ asciiHostname, unicodeHostname })
  })

  it.each([
    '', 'https://example.com', 'user@example.com', 'example.com:80', 'example.com/path',
    'example.com?x=1', 'example.com#fragment', '%65xample.com', 'example.com\\path',
    '[::1]', '::1', ' example.com', 'example.com ', 'exa\tmple.com', 'a\u00a0b.example',
    'a\u200bb.example', '\uFEFFexample.com', 'a\0b.example', 'a\u007fb.example',
    'a..example', '.example', 'example..', '.', 'a_b.example', '*.example', '-a.example', 'a-.example',
  ])('rejects unsupported hostname syntax in %j', (input) => {
    expect(() => inspectIdn(input)).toThrow()
  })

  it.each(['127.0.0.1', '192.168.1.1.', '127.1', '2130706433', '0x7f.1', '0177.0.0.1', '42', '\uff11\uff12\uff17.0.0.1'])('rejects WHATWG-normalized IP spelling %j', (input) => {
    expect(() => inspectIdn(input)).toThrow('IP addresses are unsupported')
  })

  it.each(['xn--.example', 'xn--abc-.example', 'xn--0.example', 'xn--a.example', 'xn--bcher-kva-.example', 'xn--bcher-kva\u00e9.example'])('rejects malformed, disallowed, or non-round-trip A-label %j', (input) => {
    expect(() => inspectIdn(input)).toThrow(/Punycode|WHATWG\/IDNA|round-trip/)
  })

  it.each(['\ud800.example', 'example.\udc00'])('rejects unpaired surrogates in %j', (input) => {
    expect(() => inspectIdn(input)).toThrow('unpaired Unicode surrogate')
  })

  it('rejects an A-label whose decoded Unicode would normalize to a different A-label', () => {
    expect(() => inspectIdn('xn--e-xbb.example')).toThrow('round-trip mismatch')
  })

  it('enforces inclusive normalized DNS label/domain and pre-normalization input budgets', () => {
    expect(JSON.parse(inspectIdn('a'.repeat(63) + '.example')).labels[0].ascii).toHaveLength(63)
    expect(() => inspectIdn('a'.repeat(64) + '.example')).toThrow('1-63')
    expect(JSON.parse(inspectIdn('\u00e9'.repeat(57))).asciiHostname).toHaveLength(63)
    expect(() => inspectIdn('\u00e9'.repeat(58))).toThrow('1-63')
    const domain = ['a'.repeat(63), 'b'.repeat(63), 'c'.repeat(63), 'd'.repeat(61)].join('.')
    expect(domain).toHaveLength(253)
    expect(JSON.parse(inspectIdn(domain)).asciiHostname).toBe(domain)
    expect(JSON.parse(inspectIdn(domain + '.')).asciiHostname).toBe(domain + '.')
    expect(() => inspectIdn(domain + 'd')).toThrow('253')
    expect(JSON.parse(inspectIdn('a' + '\u034f'.repeat(1_023))).asciiHostname).toBe('a')
    expect(() => inspectIdn('a' + '\u034f'.repeat(1_024))).toThrow('1,024 input')
  })
})
