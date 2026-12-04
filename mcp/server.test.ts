import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createMcpServer } from './server.js'

const examples: [name: string, args: Record<string, unknown>, expected: string | RegExp][] = [
  ['json_minify', { text: ' { "n" : 9007199254740993, "n": 1.0 } ' }, '{"n":9007199254740993,"n":1.0}'],
  ['json_validate', { text: ' true ' }, ' true '],
  ['json_sort', { text: '{"b":2,"a":1}' }, /"a": 1,\s+"b": 2/],
  ['json_flatten', { text: '{"a":1.0}', mode: 'flatten' }, /"path": "\/a",\s+"kind": "primitive",\s+"json": "1\.0"/],
  ['json_diff', { text: '{"left":1,"right":1.0}' }, /"equal": true,\s+"changes": \[\]/],
  ['json_string', { text: '"abc"', direction: 'decode' }, 'abc'],
  ['json_to_csv', { text: '[{"x":"=1+1"}]' }, '"x"\r\n"\'=1+1"\r\n'],
  ['yaml_json', { text: 'n: 1', direction: 'yaml-to-json' }, /"n": 1/],
  ['base64', { text: '\u00e9', direction: 'encode', variant: 'url' }, 'w6k'],
  ['rot13', { text: 'Hello!' }, 'Uryyb!'],
  ['morse', { text: 'SOS', direction: 'encode' }, '... --- ...'],
  ['utf8_hex', { text: 'c3a9', direction: 'decode' }, '\u00e9'],
  ['utf8_binary', { text: 'A', direction: 'encode' }, '01000001'],
  ['utf8_decimal', { text: '65', direction: 'decode' }, 'A'],
  ['utf8_octal', { text: 'A', direction: 'encode' }, '101'],
  ['html_entities', { text: '&lt;tag&gt;', direction: 'decode' }, '<tag>'],
  ['unicode_escapes', { text: '\\u0041\\u0062', direction: 'decode' }, 'Ab'],
  ['url_component', { text: 'a+b%20c', direction: 'decode' }, 'a+b c'],
  ['url_parse', { text: 'https://example.invalid/?z=1' }, /"hostname": "example\.invalid"/],
  ['idn_inspect', { text: 'b\u00fccher.example' }, /"asciiHostname": "xn--bcher-kva\.example"/],
  ['url_tracking_clean', { text: 'https://example.invalid/?utm_source=test&x=1' }, /"cleanedUrl": "https:\/\/example\.invalid\/\?x=1"/],
  ['query_string', { text: 'x=1&x=2', mode: 'parse' }, /\[\s*"x",\s*"1"\s*\],\s*\[\s*"x",\s*"2"\s*\]/],
  ['unicode_code_points', { text: 'A' }, /"codePoint": "U\+0041"/],
  ['unicode_normalize', { text: 'e\u0301', form: 'NFC' }, '\u00e9'],
  ['regex_escape', { text: 'a.b' }, '\\x61\\.b'],
  ['text_counts', { text: 'a\nb' }, '{"words":2,"characters":3,"bytes":3,"lines":2}'],
  ['text_case', { text: 'HTTP Server', mode: 'snake' }, 'http_server'],
  ['text_cleanup', { text: ' b \r\n b \r\n a ', deduplicate: true, sort: 'ascending' }, 'a\nb'],
  ['line_diff', { before: 'hello\n', after: 'bye\n' }, /--- a\/input\.txt\n\+\+\+ b\/input\.txt\n.*\n-hello\n\+bye\n/],
  ['sql_in', { text: "O'Brien" }, "IN ('O''Brien')"],
  ['sql_insert', { text: 'n\n123', format: 'csv', tableName: 't' }, 'INSERT INTO "t" ("n")\nVALUES\n  (\'123\');\n'],
  ['text_hash', { text: 'abc' }, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['uuid_generate', { version: 'v7' }, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/],
  ['timestamp_convert', { text: '1970-01-01T01:00:00.001+01:00', source: 'iso' }, '{"iso":"1970-01-01T00:00:00.001Z","seconds":"0.001","milliseconds":"1"}'],
  ['number_base', { text: '9007199254740993', from: 10, to: 16 }, '20000000000001'],
  ['ascii_reference', { text: '65' }, /"A"/],
  ['mime_http_reference', { text: '404', mode: 'status' }, /"phrase": "Not Found"/],
  ['semver_calculate', { text: '1.2.3-rc.1', operation: 'patch' }, /"1\.2\.4"/],
  ['chmod_calculate', { text: '755' }, /"octal": "0755"/],
  ['ipv4_cidr', { text: '192.0.2.17/24' }, /"normalizedCidr": "192\.0\.2\.0\/24"/],
]

describe('JellyBox MCP', () => {
  const server = createMcpServer()
  const client = new Client({ name: 'jellybox-tests', version: '1.0.0' })

  beforeAll(async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await server.connect(serverTransport)
    await client.connect(clientTransport)
  })

  afterAll(async () => {
    await client.close()
    await server.close()
  })

  it('advertises only the supported local transforms', async () => {
    const { tools } = await client.listTools()
    expect(tools.map(({ name }) => name).sort()).toEqual([
      'base32', 'json_format', 'unit_convert', ...examples.map(([name]) => name),
    ].sort())
  })

  it.each(examples)('calls %s through MCP', async (name, args, expected) => {
    const result = await client.callTool({ name, arguments: args })
    expect(result).toMatchObject({
      content: [{ type: 'text', text: typeof expected === 'string' ? expected : expect.stringMatching(expected) }],
    })
    expect(result.isError).not.toBe(true)
  })

  it('advertises the ten case modes on the existing text_case tool', async () => {
    const { tools } = await client.listTools()
    const tool = tools.find(({ name }) => name === 'text_case')
    expect(tool?.inputSchema.properties?.mode).toMatchObject({
      enum: ['lower', 'upper', 'title', 'camel', 'snake', 'kebab', 'constant', 'dot', 'pascal', 'path'],
    })
    expect(tool?.description).toContain('path/case')
    expect(tool?.description).toContain('not a filesystem-safe path')
  })

  it.each([
    ['constant', 'XML_HTTP_REQUEST_CAF\u00c9_E\u0301MAIL_42'],
    ['dot', 'xml.http.request.caf\u00e9.e\u0301mail.42'],
    ['pascal', 'XmlHttpRequestCaf\u00e9E\u0301mail42'],
    ['path', 'xml/http/request/caf\u00e9/e\u0301mail/42'],
  ] as const)('converts %s through the existing bounded MCP surface', async (mode, expected) => {
    const run = (text: string) => client.callTool({ name: 'text_case', arguments: { text, mode } })
    expect(await run('XMLHttpRequest / caf\u00e9 e\u0301Mail 42')).toMatchObject({
      content: [{ type: 'text', text: expected }],
    })
    for (const text of ['', ' /._-!\u{1f34a}']) {
      const empty = await run(text)
      expect(empty.isError).not.toBe(true)
      expect(empty.content).toEqual([{ type: 'text', text: '' }])
    }
    const atLimit = await run('a'.repeat(65_536))
    expect(atLimit.isError).not.toBe(true)
    const atLimitText = mode === 'constant' ? 'A'.repeat(65_536)
      : mode === 'pascal' ? `A${'a'.repeat(65_535)}` : 'a'.repeat(65_536)
    expect(atLimit.content).toEqual([{ type: 'text', text: atLimitText }])
    expect(await run('a'.repeat(65_537))).toMatchObject({
      isError: true, content: [{ type: 'text', text: expect.stringContaining('65536') }],
    })
  })

  it('bounds expanding constant-case output without truncation', async () => {
    const run = (text: string) => client.callTool({ name: 'text_case', arguments: { text, mode: 'constant' } })
    const atLimit = await run('\u00df'.repeat(65_536))
    expect(atLimit.isError).not.toBe(true)
    expect(atLimit.content).toEqual([{ type: 'text', text: 'SS'.repeat(65_536) }])
    expect(await run('\u00df'.repeat(65_535) + '\u0390')).toMatchObject({
      isError: true, content: [{ type: 'text', text: expect.stringContaining('MCP output exceeds 131072') }],
    })
  })

  it.each([
    { text: 'HTTP Server', mode: 'slug' },
    { text: 'HTTP Server', mode: 'PascalCase' },
    { text: 'HTTP Server', mode: 1 },
    { text: 'HTTP Server' },
    { text: 'HTTP Server', mode: 'path', extra: true },
  ])('rejects invalid text_case arguments %j', async (args) => {
    expect(await client.callTool({ name: 'text_case', arguments: args })).toMatchObject({
      isError: true, content: [{ type: 'text', text: expect.stringContaining('Input validation error') }],
    })
  })

  it('formats raw JSON without reserializing numbers, escapes, or duplicate keys', async () => {
    const text = String.raw`{"n":900719925474099300,"n":1e+01,"s":"\u0061"}`
    const expected = String.raw`{
  "n": 900719925474099300,
  "n": 1e+01,
  "s": "\u0061"
}`
    const result = await client.callTool({ name: 'json_format', arguments: { text } })
    expect(result.isError).not.toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: expected }])
    const tabbed = await client.callTool({ name: 'json_format', arguments: { text, indent: 'tab' } })
    expect(tabbed.content).toEqual([{ type: 'text', text: expected.replaceAll('\n  ', '\n\t') }])
  })

  it('encodes and decodes Base32 as text', async () => {
    const encoded = await client.callTool({ name: 'base32', arguments: { direction: 'encode', text: 'foobar' } })
    expect(encoded.content).toEqual([{ type: 'text', text: 'MZXW6YTBOI======' }])
    const decoded = await client.callTool({ name: 'base32', arguments: { direction: 'decode', text: 'mzxw6ytb oi======' } })
    expect(decoded.content).toEqual([{ type: 'text', text: 'foobar' }])
  })

  it('converts between binary and decimal storage units', async () => {
    const result = await client.callTool({
      name: 'unit_convert', arguments: { value: '1', category: 'storage', from: 'MiB', to: 'MB' },
    })
    expect(result.content).toEqual([{ type: 'text', text: '1.048576 Megabytes (MB, decimal)' }])
  })

  it('returns tool errors for invalid arguments and invalid transform input', async () => {
    const wrongType = await client.callTool({ name: 'json_format', arguments: { text: { n: 1 } } })
    expect(wrongType).toMatchObject({
      isError: true, content: [{ type: 'text', text: expect.stringContaining('Input validation error') }],
    })
    const wrongCategory = await client.callTool({
      name: 'unit_convert', arguments: { value: '1', category: 'storage', from: 'm', to: 'MB' },
    })
    expect(wrongCategory).toMatchObject({
      isError: true, content: [{ type: 'text', text: expect.stringContaining('selected category') }],
    })
    const unexpectedArgument = await client.callTool({ name: 'text_counts', arguments: { text: '', extra: true } })
    expect(unexpectedArgument).toMatchObject({
      isError: true, content: [{ type: 'text', text: expect.stringContaining('Input validation error') }],
    })
  })

  it('enforces input and output limits without truncating accepted results', async () => {
    const run = (text: string) => client.callTool({ name: 'base32', arguments: { direction: 'encode', text } })

    const atInputLimit = await run('x'.repeat(65_536))
    expect(atInputLimit.isError).not.toBe(true)
    expect(await run('x'.repeat(65_537))).toMatchObject({
      isError: true, content: [{ type: 'text', text: expect.stringContaining('65536') }],
    })

    const input = '\u00e9'.repeat(40_960)
    const atOutputLimit = await run(input)
    const block = atOutputLimit.content?.[0]
    expect(atOutputLimit.isError).not.toBe(true)
    expect(block?.type === 'text' ? block.text.length : undefined).toBe(131_072)
    expect(await run(`${input}a`)).toMatchObject({
      isError: true, content: [{ type: 'text', text: expect.stringContaining('MCP output exceeds 131072') }],
    })
  })
})
