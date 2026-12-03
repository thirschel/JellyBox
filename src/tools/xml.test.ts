// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, runTool, toolExample } from './catalog'
import { transformXml } from './xml'

describe('bounded XML validation and lexical formatting', () => {
  it('formats structural whitespace while preserving declaration, quotes, namespace spelling, comments, PI, CDATA, and entities', () => {
    const input = `<?xml version='1.0' encoding="uTf-8"?>\r\n<?style href="local.css"?>\r\n<r xmlns:p='urn:test' a = "x>y"><!-- keep <tag> --><?work a='b'?><p:item a='&quot;'>value &amp; text</p:item><raw><![CDATA[<x a="1"/>]]></raw></r>\r\n`
    const expected = `<?xml version='1.0' encoding="uTf-8"?>\r\n<?style href="local.css"?>\r\n<r xmlns:p='urn:test' a = "x>y">\n  <!-- keep <tag> -->\n  <?work a='b'?>\n  <p:item a='&quot;'>value &amp; text</p:item>\n  <raw><![CDATA[<x a="1"/>]]></raw>\n</r>\r\n`
    const result = transformXml(input, 'format')
    expect(result.text).toBe(expected)
    expect(result.changed).toBe(true)
    expect(transformXml(expected, 'format').text).toBe(expected)
    expect(transformXml(expected, 'format').changed).toBe(false)
    expect(transformXml(input, 'validate').text).toBe(input)
  })

  it.each([
    ['2', '<r>\n  <a>\n    <b/>\n  </a>\n</r>'],
    ['4', '<r>\n    <a>\n        <b/>\n    </a>\n</r>'],
    ['tab', '<r>\n\t<a>\n\t\t<b/>\n\t</a>\n</r>'],
  ] as const)('uses explicit %s indentation without adding an EOF newline', (indent, expected) => {
    expect(transformXml('<r> \r\n<a>\t<b/>\n</a> </r>', 'format', indent).text).toBe(expected)
  })

  it.each([
    '<r>Hello <a><b/><c/></a> world.</r>',
    '<r> <a/> text</r>',
    '<r>&#32;<a><b/></a></r>',
    '<r>&#x20;<a><b/></a></r>',
    '<r>\u00a0<a><b/></a></r>',
    '<r><![CDATA[]]><a><b/></a></r>',
    `<r xml:space='preserve'> <a xml:space="default"><b/><c/></a> </r>`,
    `<r xml:space='pre&#x73;erve'><a/><b/></r>`,
    `<r xml:space='unknown'><a/><b/></r>`,
    '<r> \r\n\t </r>',
  ])('preserves mixed/CDATA/xml:space/whitespace-leaf content verbatim in %j', (input) => {
    expect(transformXml(input, 'format').text).toBe(input)
  })

  it('can format around a frozen subtree and accepts entity-encoded xml:space default', () => {
    const input = `<r><a xml:space="preserve"> <b/><c/> </a><d xml:space="&#x64;efault"><e/></d></r>`
    expect(transformXml(input, 'format').text).toBe(
      `<r>\n  <a xml:space="preserve"> <b/><c/> </a>\n  <d xml:space="&#x64;efault">\n    <e/>\n  </d>\n</r>`,
    )
  })

  it('retains declaration-like text inside comments, CDATA, and processing instructions', () => {
    const input = '<r><!--<!DOCTYPE text>--><?note <!ENTITY text>?><a><![CDATA[<!ENTITY text>]]></a><b/></r>'
    expect(transformXml(input, 'format').text).toBe(
      '<r>\n  <!--<!DOCTYPE text>-->\n  <?note <!ENTITY text>?>\n  <a><![CDATA[<!ENTITY text>]]></a>\n  <b/>\n</r>',
    )
  })

  it.each([
    '<parsererror/>',
    '<parsererror xmlns="http://www.mozilla.org/newlayout/xml/parsererror.xml"/>',
    '<p:parsererror xmlns:p="http://www.mozilla.org/newlayout/xml/parsererror.xml"/>',
    '<r><parsererror>ordinary data</parsererror><a/></r>',
    '<\u6839 xmlns:p="urn:test"><p:\u5b50/></\u6839>',
    '\uFEFF<?xml version="1.0"?><r/>',
  ])('accepts valid XML names/data in %j without confusing parser diagnostics or normalizing the source', (input) => {
    expect(transformXml(input, 'validate').text).toBe(input)
  })

  it.each([
    '', 'text', '<a/><b/>', '<r>', '<r></a>', '<r a=x/>', '<r a="1"a="2"/>',
    '<r a="1" a="2"/>', '<r>&unknown;</r>', '<r>&#0;</r>', '<r>&#xD800;</r>',
    '<r a="<x>"/>', '<p:r/>', '<r><!-- bad -- comment --></r>', '<r>]]></r>',
    '<?xml version="1.0"?><r/><!-- unfinished', '<r>\0</r>', '<r/><!DOCTYPE r>',
  ])('rejects malformed or unsupported XML in %j without HTML fallback', (input) => {
    expect(() => transformXml(input, 'validate')).toThrow(/XML|DOCTYPE/)
  })

  it.each([
    '<?xml version="1.0" encoding="ISO-8859-1"?><r/>',
    "<?xml version='1.0' encoding='UTF-16'?><r/>",
    '<?xml version="1.0" encoding="utf8"?><r/>',
  ])('rejects non-UTF-8 declarations rather than exporting contradictory encoding metadata in %j', (input) => {
    expect(() => transformXml(input, 'validate')).toThrow('Only absent or UTF-8')
    expect(() => transformXml(input, 'format')).toThrow('Only absent or UTF-8')
  })

  it('rejects XML 1.1 and lone surrogates instead of relying on browser recovery', () => {
    expect(() => transformXml('<?xml version="1.1"?><r/>', 'validate')).toThrow('XML 1.0 only')
    expect(() => transformXml('<r>\ud800</r>', 'format')).toThrow('unpaired Unicode surrogate')
  })

  it('rejects DTD/entity declarations and excessive input/depth/node counts before invoking DOMParser', () => {
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    for (const input of [
      '<!DOCTYPE r SYSTEM "https://example.test/private.dtd"><r/>',
      '<!DOCTYPE r [<!ENTITY x "expanded">]><r>&x;</r>',
      '<!ENTITY x SYSTEM "file:///private.txt"><r/>',
      '<!doctype r><r/>',
      '<r>' + 'a'.repeat(99_994) + '</r>',
      '<r>'.repeat(65) + '</r>'.repeat(65),
      '<r>' + '<a/>'.repeat(10_000) + '</r>',
      '<r ' + Array.from({ length: 10_000 }, (_, index) => `a${index}=""`).join(' ') + '/>',
    ]) {
      expect(() => transformXml(input, 'validate')).toThrow()
    }
    expect(parse).not.toHaveBeenCalled()
  })

  it('accepts the inclusive input/depth/node boundaries, counting attributes and text nodes', () => {
    const textLimit = '<r>' + 'a'.repeat(99_993) + '</r>'
    expect(textLimit).toHaveLength(100_000)
    expect(transformXml(textLimit, 'validate').text).toBe(textLimit)
    const nested = '<r>'.repeat(64) + '</r>'.repeat(64)
    expect(transformXml(nested, 'validate').maxDepth).toBe(64)
    expect(transformXml('<r>' + '<a/>'.repeat(9_999) + '</r>', 'validate').nodeCount).toBe(10_000)
    const attributes = '<r ' + Array.from({ length: 9_999 }, (_, index) => `a${index}=""`).join(' ') + '/>'
    expect(transformXml(attributes, 'validate').nodeCount).toBe(10_000)
  })

  it('checks the exact complete output budget before constructing or returning expanded XML', () => {
    const prefix = '<r>'.repeat(63)
    const suffix = '</r>'.repeat(63)
    const children = '<n>' + 'a'.repeat(133) + '</n>' + '<n/>'.repeat(1_881)
    const input = prefix + children + suffix
    expect(transformXml(input, 'format', '4').text).toHaveLength(500_000)
    expect(() => transformXml(prefix + children.replace('aaa', 'aaaa') + suffix, 'format', '4')).toThrow('500,000')
    expect(transformXml(input, 'validate').text).toBe(input)
  })

  it('reports a missing browser XML parser explicitly', () => {
    vi.stubGlobal('DOMParser', undefined)
    try {
      expect(() => transformXml('<r/>', 'validate')).toThrow('needs DOMParser')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('XML catalog result contract', () => {
  it('lazy-loads XML, exposes explicit format/validate modes, and exports accepted source as UTF-8 XML', async () => {
    const input = toolExample('xml', DEFAULT_SETTINGS)
    const result = await runTool('xml', input, DEFAULT_SETTINGS)
    expect(result.text).toBe(`<?xml version="1.0" encoding="UTF-8"?>\n<tools xmlns="urn:jellybox">\n  <tool name='XML'>Local only</tool>\n  <!--keep this-->\n  <raw><![CDATA[<markup/>]]></raw>\n</tools>`)
    expect(result.download).toEqual({ extension: 'xml', mimeType: 'application/xml' })
    expect(result.message).toContain('Structural whitespace changed')
    const validated = await runTool('xml', input, { ...DEFAULT_SETTINGS, xml: { mode: 'validate', indent: '4' } })
    expect(validated.text).toBe(input)
    expect(validated.message).toContain('original text unchanged')
    await expect(runTool('xml', '<!DOCTYPE r><r/>', DEFAULT_SETTINGS)).rejects.toThrow('DOCTYPE')
  })
})
