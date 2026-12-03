import { describe, expect, it } from 'vitest'
import { HTML_ENTITIES_INPUT_LIMIT, HTML_ENTITIES_OUTPUT_LIMIT, transformHtmlEntities } from './html-entities'
import type { Direction } from './text'

describe('HTML entity conversion', () => {
  it('escapes the five markup characters without changing other Unicode or whitespace', () => {
    const input = `& < > " ' / = \` \u00e9 e\u0301 \u{1f34a}\r\n\t\uFEFF`
    expect(transformHtmlEntities(input, 'encode')).toBe(`&amp; &lt; &gt; &quot; &#39; / = \` \u00e9 e\u0301 \u{1f34a}\r\n\t\uFEFF`)
    expect(transformHtmlEntities('&amp; &#39;', 'encode')).toBe('&amp;amp; &amp;#39;')
    expect(transformHtmlEntities(transformHtmlEntities(input, 'encode'), 'decode')).toBe(input)
  })

  it('decodes HTML5 named, supplementary, and multi-codepoint references', () => {
    expect(transformHtmlEntities('&amp;&lt;&gt;&quot;&apos;&nbsp;&copy;&euro;', 'decode')).toBe('&<>"\'\u00a0\u00a9\u20ac')
    expect(transformHtmlEntities('&Afr; &NotEqualTilde; &fjlig; &ThickSpace;', 'decode')).toBe('\u{1d504} \u2242\u0338 fj \u205f\u200a')
    expect(transformHtmlEntities('&#65;&#x41;&#X1f34A;&#x10FFFF;', 'decode')).toBe('AA\u{1f34a}\u{10ffff}')
  })

  it('uses HTML5 text-context legacy names and numeric references without requiring semicolons', () => {
    expect(transformHtmlEntities('&copy &notit; &notin; &#65 &#x41G', 'decode')).toBe('\u00a9 \u00acit; \u2209 A AG')
    expect(transformHtmlEntities('<a title="&copy=1">&copycat</a>', 'decode')).toBe('<a title="\u00a9=1">\u00a9cat</a>')
    expect(transformHtmlEntities('&apos &NotEqualTilde &bogus; &bogus &Amp;', 'decode')).toBe('&apos &NotEqualTilde &bogus; &bogus &Amp;')
  })

  it('leaves digitless numeric references alone and consumes only a valid numeric prefix', () => {
    const malformed = '&#; &#x; &#X; &#-1; &#xZZ;'
    expect(transformHtmlEntities(malformed, 'decode')).toBe(malformed)
    expect(transformHtmlEntities('&#12oops; &#x41ZZ;', 'decode')).toBe('\foops; AZZ;')
  })

  it.each([
    ['&#0;', '\ufffd'],
    ['&#xD800;', '\ufffd'],
    ['&#xDFFF;', '\ufffd'],
    ['&#1114112;', '\ufffd'],
    ['&#x110000;', '\ufffd'],
    [`&#${'9'.repeat(1_000)};`, '\ufffd'],
    ['&#128;', '\u20ac'],
    ['&#x9F;', '\u0178'],
    ['&#x81;', '\u0081'],
    ['&#13;', '\r'],
    ['&#xFFFF;', '\uffff'],
  ])('applies HTML5 numeric replacement rules to %s', (input, expected) => {
    expect(transformHtmlEntities(input, 'decode')).toBe(expected)
  })

  it('decodes only once and treats literal markup, scripts, comments, and URLs as text', () => {
    const input = '</textarea><script>alert("&amp;")</script><!-- &copy; --><img src="https://example.test/never-fetch">&amp;lt;&lt;b&gt;'
    expect(transformHtmlEntities(input, 'decode')).toBe('</textarea><script>alert("&")</script><!-- \u00a9 --><img src="https://example.test/never-fetch">&lt;<b>')
    expect(transformHtmlEntities('&amp;#x3C;', 'decode')).toBe('&#x3C;')
    expect(transformHtmlEntities('&lt;&amp;lt;', 'decode')).toBe('<&lt;')
  })

  it.each<Direction>(['encode', 'decode'])('accepts empty and unchanged Unicode text when choosing %s', (direction) => {
    expect(transformHtmlEntities('', direction)).toBe('')
    const input = 'caf\u00e9 e\u0301 \u{1f34a}\n\uFEFF\u0000'
    expect(transformHtmlEntities(input, direction)).toBe(input)
  })

  it.each<Direction>(['encode', 'decode'])('rejects unpaired input surrogates when choosing %s', (direction) => {
    for (const input of ['\ud800', '\udfff', '\ud800x', '\ud800\ud800', '\udc00\ud800']) {
      expect(() => transformHtmlEntities(input, direction)).toThrow('unpaired Unicode surrogate')
    }
    expect(transformHtmlEntities('\ud800\udc00', direction)).toBe('\u{10000}')
    expect(transformHtmlEntities('&#xD800;&#xDC00;', 'decode')).toBe('\ufffd\ufffd')
  })

  it.each<Direction>(['encode', 'decode'])('enforces the inclusive input limit without truncation when choosing %s', (direction) => {
    const input = '\u{1f34a}'.repeat(HTML_ENTITIES_INPUT_LIMIT / 2)
    expect(transformHtmlEntities(input, direction)).toBe(input)
    expect(() => transformHtmlEntities(input + 'a', direction)).toThrow('2,000,000')
  })

  it('accepts the exact expanded output limit and rejects one additional code unit', () => {
    const quotes = Math.floor(HTML_ENTITIES_OUTPUT_LIMIT / '&quot;'.length)
    const suffix = 'a'.repeat(HTML_ENTITIES_OUTPUT_LIMIT % '&quot;'.length)
    const input = '"'.repeat(quotes) + suffix
    expect(transformHtmlEntities(input, 'encode')).toBe('&quot;'.repeat(quotes) + suffix)
    expect(() => transformHtmlEntities(input + 'a', 'encode')).toThrow('8,000,000')
  })
})
