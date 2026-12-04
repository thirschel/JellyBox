import { describe, expect, it } from 'vitest'
import { CATEGORIES, CATEGORY_META, DEFAULT_SETTINGS, FEATURED_TOOL_IDS, INPUT_LIMIT, QUICK_LAUNCH_TOOL_IDS, TOOL_FORMATS, TOOL_ICONS, TOOLS, isToolId, runTool, toolExample } from './catalog'
import type { ToolSettings } from './catalog'

describe('tool directory contracts', () => {
  it('provides complete presentation metadata and valid, unique selections', () => {
    expect(Object.keys(CATEGORY_META).sort()).toEqual([...CATEGORIES].sort())
    expect(Object.keys(TOOL_ICONS).sort()).toEqual(TOOLS.map((tool) => tool.id).sort())
    expect(Object.keys(TOOL_FORMATS).sort()).toEqual(TOOLS.map((tool) => tool.id).sort())
    for (const tool of TOOLS) {
      expect(CATEGORY_META[tool.category]).toBeDefined()
      expect(TOOL_ICONS[tool.id]).toBeTruthy()
      expect(TOOL_FORMATS[tool.id].length).toBeGreaterThan(0)
      expect(TOOL_FORMATS[tool.id].every((format) => format.trim().length > 0)).toBe(true)
    }
    for (const ids of [FEATURED_TOOL_IDS, QUICK_LAUNCH_TOOL_IDS]) {
      expect(ids.every(isToolId)).toBe(true)
      expect(new Set(ids).size).toBe(ids.length)
    }
  })
})

describe('browser tool result contracts', () => {
  it('keeps typed whitespace annotations separate from full LF-normalized source exports', async () => {
    const input = 'SP\t<TAB>  \r\n\r\nlast'
    const result = await runTool('whitespace-visualizer', input, DEFAULT_SETTINGS)
    expect(result.text).toBe('SP\t<TAB>  \n\nlast')
    expect(result.whitespace?.source).toBe(result.text)
    expect(result.whitespace?.lines).toHaveLength(3)
    expect(result.download).toEqual({ extension: 'txt', mimeType: 'text/plain' })
    expect(result.metrics).toEqual([
      { label: 'U+0020 spaces', value: 2 }, { label: 'Tabs', value: 1 },
      { label: 'LF-delimited lines', value: 3 }, { label: 'Trailing SP / TAB', value: 2 },
    ])
    expect(result.message).toContain('without markers')
    expect(result.message).toContain('cannot identify original file endings')
    const example = await runTool('whitespace-visualizer', toolExample('whitespace-visualizer', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(example.whitespace?.finalNewline).toBe(false)
    expect((await runTool('whitespace-visualizer', '', DEFAULT_SETTINGS)).text).toBe('')
    await expect(runTool('whitespace-visualizer', 'x'.repeat(20_001), DEFAULT_SETTINGS)).rejects.toThrow('20,000')
  })

  it.each([
    ['2026-03-08', '2026-03-08', '0'],
    ['2026-03-08', '2026-03-09', '+1'],
    ['2026-03-09', '2026-03-08', '-1'],
    ['0000-01-01', '9999-12-31', '+3652424'],
  ])('exports exact dates and signed end-minus-start days for %s to %s', async (startDate, endDate, signed) => {
    const result = await runTool('date-difference', startDate, { ...DEFAULT_SETTINGS, 'date-difference': { endDate } })
    expect(result.text).toBe(`Start date: ${startDate}\nEnd date: ${endDate}\nCalendar days (end - start): ${signed}`)
    expect(result.download).toBeUndefined()
    expect(result.message).toContain('Proleptic Gregorian')
    await expect(runTool('date-difference', startDate, DEFAULT_SETTINGS)).rejects.toThrow('End date:')
  })

  it('keeps lowercase as the case converter default and returns plain text', async () => {
    const result = await runTool('case', '<B>HTTPServer</B>', DEFAULT_SETTINGS)
    expect(result.text).toBe('<b>httpserver</b>')
    expect(result.download).toBeUndefined()
  })

  it.each([
    ['constant', 'A', '_TAIL_Z'],
    ['dot', 'a', '.tail.z'],
    ['pascal', 'a', 'TailZ'],
    ['path', 'a', '/tail/z'],
  ] as const)('returns the complete %s result at the UTF-16 input limit and rejects the first excess unit', async (mode, letter, suffix) => {
    const prefixLength = INPUT_LIMIT - 8
    const input = 'a'.repeat(prefixLength) + '\u{1f34a} TailZ'
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, case: { mode } }
    const result = await runTool('case', input, settings)
    const prefix = mode === 'pascal' ? `A${'a'.repeat(prefixLength - 1)}` : letter.repeat(prefixLength)
    expect(result.text).toBe(prefix + suffix)
    expect(result.download).toBeUndefined()
    await expect(runTool('case', input + 'a', settings)).rejects.toThrow('2,000,000 UTF-16 code units')
  })

  it('keeps the complete expanding Unicode result in constant case', async () => {
    const result = await runTool('case', '\u0390'.repeat(INPUT_LIMIT), {
      ...DEFAULT_SETTINGS, case: { mode: 'constant' },
    })
    expect(result.text).toBe('\u0399\u0308\u0301'.repeat(INPUT_LIMIT))
  })

  it('inspects the literal IDN hostname example as downloadable JSON without URLs or DNS', async () => {
    const result = await runTool('idn', toolExample('idn', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(JSON.parse(result.text)).toMatchObject({
      asciiHostname: 'xn--bcher-kva.example.', unicodeHostname: 'b\u00fccher.example.', trailingDot: true,
    })
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    expect(result.message).toContain('not a safety verdict')
    await expect(runTool('idn', 'https://example.com', DEFAULT_SETTINGS)).rejects.toThrow('only a hostname')
    await expect(runTool('idn', 'xn--abc-.example', DEFAULT_SETTINGS)).rejects.toThrow('Punycode')
  })

  it('runs both Morse examples through the lazy core and discloses case/spacing loss', async () => {
    const encoded = await runTool('morse', toolExample('morse', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, morse: { direction: 'decode' } }
    expect(toolExample('morse', settings)).toBe(encoded.text)
    expect(encoded.message).toContain('Lossy')
    expect(encoded.download).toBeUndefined()
    const decoded = await runTool('morse', encoded.text, settings)
    expect(decoded.text).toBe('HELLO, JELLYBOX.')
    expect(decoded.message).toContain('cannot be recovered')
    await expect(runTool('morse', '. / / .', settings)).rejects.toThrow('between letter codes')
    expect((await runTool('morse', '', settings)).text).toBe('')
  })

  it('normalizes the literal example with explicit forms and exports text without metrics in the payload', async () => {
    const input = toolExample('unicode-normalization', DEFAULT_SETTINGS)
    const result = await runTool('unicode-normalization', input, DEFAULT_SETTINGS)
    expect(result.text).toBe('Caf\u00e9 \ufb03 \uff21 \u{1f34a}')
    expect(result.message).toContain('Changed by NFC')
    expect(result.metrics).toEqual([
      { label: 'Input code points', value: 11 },
      { label: 'Output code points', value: 10 },
      { label: 'Input UTF-16 units', value: 12 },
      { label: 'Output UTF-16 units', value: 11 },
    ])
    expect(result.download).toBeUndefined()
    const compatibility = await runTool('unicode-normalization', input, {
      ...DEFAULT_SETTINGS, 'unicode-normalization': { form: 'NFKC' },
    })
    expect(compatibility.text).toBe('Caf\u00e9 ffi A \u{1f34a}')
    expect(compatibility.message).toContain('can change meaning')
    expect((await runTool('unicode-normalization', result.text, DEFAULT_SETTINGS)).message).toContain('Unchanged by NFC')
  })

  it('returns typed tree data alongside the untouched original JSON for complete copy/download', async () => {
    const input = ' \r\n{"b":1e400,"a":"\\u0061"}\t '
    const result = await runTool('json-tree', input, DEFAULT_SETTINGS)
    expect(result.text).toBe(input)
    expect(result.jsonTree).toMatchObject({ kind: 'object', entries: [{ key: 'b', value: { raw: '1e400' } }, { key: 'a', value: { raw: '"\\u0061"' } }] })
    expect(result.metrics).toEqual([{ label: 'Value nodes', value: 3 }, { label: 'Container levels', value: 1 }])
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    const example = await runTool('json-tree', toolExample('json-tree', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(example.metrics).toEqual([{ label: 'Value nodes', value: 8 }, { label: 'Container levels', value: 3 }])
  })

  it('exports a complete semantic diff with exact numeric snapshots and a runnable envelope example', async () => {
    const result = await runTool('json-diff', toolExample('json-diff', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(JSON.parse(result.text)).toEqual({
      equal: false,
      changes: [
        { kind: 'changed', path: '/id', beforeJson: '9007199254740993', afterJson: '9007199254740994' },
        { kind: 'changed', path: '/items/1', beforeJson: '2', afterJson: '3' },
        { kind: 'removed', path: '/old', beforeJson: 'true' },
        { kind: 'added', path: '/new', afterJson: 'null' },
      ],
    })
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    await expect(runTool('json-diff', '{"left":0}', DEFAULT_SETTINGS)).rejects.toThrow('exactly left and right')
  })

  it('dispatches the JSONPath subset with a separate query and a complete typed lossless JSON report', async () => {
    await expect(runTool('json-path', 'null', DEFAULT_SETTINGS)).rejects.toThrow('Start with $')
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, 'json-path': { query: '$.items[*].value' } }
    const result = await runTool('json-path', toolExample('json-path', settings), settings)
    expect(result.jsonPath?.matches.map((match) => [match.path, match.kind, match.json])).toEqual([
      ['/items/0/value', 'number', '9007199254740993'],
      ['/items/1/value', 'number', '1e400'],
      ['/items/2/value', 'number', '-0'],
      ['/items/3/value', 'null', 'null'],
    ])
    expect(JSON.parse(result.text)).toEqual(result.jsonPath)
    expect(result.metrics).toEqual([{ label: 'Matches', value: 4 }])
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    const missing = await runTool('json-path', '{}', settings)
    expect(missing.jsonPath).toEqual({ query: settings['json-path'].query, matchCount: 0, matches: [] })
    expect(missing.message).toContain('No matches')
  })

  it('runs both literal JSON node-record examples as reversible downloadable JSON', async () => {
    const source = toolExample('json-flatten', DEFAULT_SETTINGS)
    const flat = await runTool('json-flatten', source, DEFAULT_SETTINGS)
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, 'json-flatten': { mode: 'unflatten' } }
    expect(JSON.parse(flat.text)).toEqual(JSON.parse(toolExample('json-flatten', settings)))
    const restored = await runTool('json-flatten', flat.text, settings)
    expect(restored.text.replaceAll(/\s/g, '')).toBe(source)
    expect(flat.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    expect(restored.download).toEqual(flat.download)
  })

  it('runs the literal JSON sorter example with lossless JSON exports and duplicate-key errors', async () => {
    const result = await runTool('json-sort', toolExample('json-sort', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(result.text).toBe('{\n  "a": [\n    3,\n    2,\n    1\n  ],\n  "nested": {\n    "a": "\\u0061",\n    "b": 9007199254740993\n  },\n  "z": 1e400\n}')
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    await expect(runTool('json-sort', '{"a":1,"\\u0061":2}', DEFAULT_SETTINGS)).rejects.toThrow('duplicate decoded')
  })

  it('keeps UUID v4 as the default and dispatches explicit v7 without changing quantity or plain-text exports', async () => {
    const v4 = await runTool('uuid', '', DEFAULT_SETTINGS)
    expect(v4.text.split('\n')).toHaveLength(5)
    v4.text.split('\n').forEach((value) => expect(value).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/))
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, uuid: { version: 'v7', count: '2' } }
    const v7 = await runTool('uuid', '', settings)
    expect(v7.text.split('\n')).toHaveLength(2)
    v7.text.split('\n').forEach((value) => expect(value).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/))
    expect(v7.message).toContain('no monotonicity guarantee')
    expect(v7.message).toContain('not authentication tokens')
    expect(v7.download).toBeUndefined()
    await expect(runTool('uuid', '', { ...settings, uuid: { version: 'v7', count: '' } })).rejects.toThrow('whole number')
  })

  it('generates URL-safe strings by default and uses the explicit custom alphabet and numeric settings', async () => {
    const result = await runTool('random-string', '', DEFAULT_SETTINGS)
    expect(result.text).toMatch(/^[A-Za-z0-9_-]{21}$/)
    expect(result.download).toBeUndefined()
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, 'random-string': { preset: 'custom', alphabet: '\u{1f34a}\u{1f600}', length: '3', count: '2' } }
    const custom = await runTool('random-string', '', settings)
    expect(custom.text).toHaveLength(13)
    expect(custom.text.split('\n')).toHaveLength(2)
    expect(custom.message).toContain('may repeat')
    for (const field of ['length', 'count'] as const) {
      await expect(runTool('random-string', '', { ...settings, 'random-string': { ...settings['random-string'], [field]: '' } })).rejects.toThrow('whole number')
    }
  })

  it('loads HMAC on demand, keeps the default key blank, and returns a complete MAC without the key', async () => {
    expect(DEFAULT_SETTINGS.hmac.key).toBe('')
    await expect(runTool('hmac', '', DEFAULT_SETTINGS)).rejects.toThrow('nonempty secret key')
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, hmac: { ...DEFAULT_SETTINGS.hmac, key: 'Jefe' } }
    const result = await runTool('hmac', toolExample('hmac', settings), settings)
    expect(result.text).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843')
    expect(result.message).toContain('SHA-256')
    expect(JSON.stringify(result)).not.toContain('Jefe')
    expect(result.download).toBeUndefined()
  })

  it('runs each explicit SQLite INSERT input example with matching SQL export metadata', async () => {
    for (const format of ['csv', 'tsv', 'json'] as const) {
      const settings: ToolSettings = { ...DEFAULT_SETTINGS, 'sql-insert': { format, tableName: 'order"details' } }
      const result = await runTool('sql-insert', toolExample('sql-insert', settings), settings)
      expect(result.text.startsWith('INSERT INTO "order""details" (')).toBe(true)
      expect(result.text).toContain("'O''Reilly'")
      expect(result.text.endsWith(';\n')).toBe(true)
      expect(result.download).toEqual({ extension: 'sql', mimeType: 'application/sql' })
      expect(result.metrics?.[0]).toEqual({ label: 'Rows', value: 2 })
      expect(result.message).toContain('Not parameterized SQL')
      if (format === 'json') expect(result.text).toContain("1, NULL, NULL")
      else expect(result.text).toContain("'true', '=1+1'")
    }
    await expect(runTool('sql-insert', 'x\n1', { ...DEFAULT_SETTINGS, 'sql-insert': { format: 'csv', tableName: '' } })).rejects.toThrow('Table name')
  })

  it('exports the pasted JSON example as complete CSV with formula prefixing on by default', async () => {
    const input = toolExample('json-csv', DEFAULT_SETTINGS)
    const result = await runTool('json-csv', input, DEFAULT_SETTINGS)
    expect(result.text).toBe('"name","local","count","note","extra"\r\n"Jellybox","true","41","",""\r\n"Tea, ""quoted""","","42","","\'=1+1"\r\n')
    expect(result.download).toEqual({ extension: 'csv', mimeType: 'text/csv' })
    expect(result.metrics).toEqual([{ label: 'Rows', value: 2 }, { label: 'Columns', value: 5 }])
    expect(result.message).toContain('Missing, null, and empty-string')
    const raw = await runTool('json-csv', input, { ...DEFAULT_SETTINGS, 'json-csv': { escapeFormulas: false } })
    expect(raw.text).toContain('"=1+1"')
    expect(raw.message).toContain('prefixing is off')
    await expect(runTool('json-csv', '[{"x":1e0}]', DEFAULT_SETTINGS)).rejects.toThrow('safe integer literals')
  })

  it('runs the literal ROT13 example through its lazy, self-inverse operation', async () => {
    const example = toolExample('rot13', DEFAULT_SETTINGS)
    const result = await runTool('rot13', example, DEFAULT_SETTINGS)
    expect(result.text).toBe('Uryyb, Wryylobk!')
    expect(result.download).toBeUndefined()
    expect((await runTool('rot13', result.text, DEFAULT_SETTINGS)).text).toBe(example)
    expect((await runTool('rot13', '', DEFAULT_SETTINGS)).text).toBe('')
    await expect(runTool('rot13', '\ud800', DEFAULT_SETTINGS)).rejects.toThrow('surrogate')
  })

  it('runs both Base32 examples through the lazy core and exposes decode errors', async () => {
    const example = toolExample('base32', DEFAULT_SETTINGS)
    const encoded = await runTool('base32', example, DEFAULT_SETTINGS)
    expect(encoded.text).toBe('MZXW6YTBOI======')
    expect(encoded.download).toBeUndefined()
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, base32: { direction: 'decode' } }
    expect(toolExample('base32', settings)).toBe(encoded.text)
    expect((await runTool('base32', encoded.text.toLowerCase(), settings)).text).toBe(example)
    await expect(runTool('base32', 'MY', settings)).rejects.toThrow('correct "=" padding')
  })

  it('keeps standard Base64 padded by default and provides runnable examples for each explicit alphabet', async () => {
    expect((await runTool('base64', 'f', DEFAULT_SETTINGS)).text).toBe('Zg==')
    for (const variant of ['standard', 'url'] as const) {
      const settings = { ...DEFAULT_SETTINGS, base64: { direction: 'encode' as const, variant } }
      const example = toolExample('base64', settings)
      const encoded = await runTool('base64', example, settings)
      const decode: ToolSettings = { ...settings, base64: { direction: 'decode', variant } }
      expect(toolExample('base64', decode)).toBe(encoded.text)
      expect((await runTool('base64', encoded.text, decode)).text).toBe(example)
    }
    const url: ToolSettings = { ...DEFAULT_SETTINGS, base64: { direction: 'decode', variant: 'url' } }
    expect((await runTool('base64', 'Zg==', url)).text).toBe('f')
    await expect(runTool('base64', '4KC/', url)).rejects.toThrow('Base64URL')
    await expect(runTool('base64', '4KC_', { ...url, base64: { direction: 'decode', variant: 'standard' } })).rejects.toThrow('standard Base64')
  })

  it.each(['standard', 'url'] as const)('bounds complete %s Base64 expansion and counts decoding whitespace in the input budget', async (variant) => {
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, base64: { direction: 'encode', variant } }
    const encoded = await runTool('base64', '\u0800'.repeat(INPUT_LIMIT), settings)
    expect(encoded.text).toBe('4KCA'.repeat(INPUT_LIMIT))
    await expect(runTool('base64', 'a'.repeat(INPUT_LIMIT + 1), settings)).rejects.toThrow('2,000,000 UTF-16 code units')
    settings.base64.direction = 'decode'
    expect((await runTool('base64', 'A'.repeat(INPUT_LIMIT), settings)).text).toBe('\0'.repeat(1_500_000))
    expect((await runTool('base64', ' '.repeat(INPUT_LIMIT), settings)).text).toBe('')
    await expect(runTool('base64', ' '.repeat(INPUT_LIMIT) + ' ', settings)).rejects.toThrow('2,000,000 UTF-16 code units')
  })

  it('escapes the regex example as plain pattern text without delimiters, flags, or evaluation', async () => {
    const result = await runTool('regex-escape', toolExample('regex-escape', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(result.text).toBe('\\x31\\x20\\+\\x20\\(caf\u00e9\\)\\x20\\/\\x20\\[a\\x2dz\\]\\n\u{1f34a}')
    expect(result.download).toBeUndefined()
    expect(result.message).toContain('no regex was compiled or executed')
    expect((await runTool('regex-escape', '', DEFAULT_SETTINGS)).text).toBe('')
  })

  it('exports complete code-point JSON with counts that distinguish code points and UTF-16 units', async () => {
    const result = await runTool('code-points', toolExample('code-points', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(JSON.parse(result.text)).toHaveLength(6)
    expect(result.metrics).toEqual([
      { label: 'Code points', value: 6 },
      { label: 'UTF-16 code units', value: 7 },
      { label: 'UTF-8 bytes', value: 14 },
    ])
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    const empty = await runTool('code-points', '', DEFAULT_SETTINGS)
    expect(empty.text).toBe('[]')
    expect(empty.download).toEqual(result.download)
  })

  it('encodes and decodes inline Unicode escape examples as plain text rather than JSON literals', async () => {
    const encoded = await runTool('unicode-escapes', toolExample('unicode-escapes', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(encoded.text).toBe('\\u0063\\u0061\\u0066\\u00e9\\u0020\\ud83c\\udf4a')
    expect(encoded.download).toBeUndefined()
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, 'unicode-escapes': { direction: 'decode' } }
    expect(toolExample('unicode-escapes', settings)).toBe(encoded.text)
    const decoded = await runTool('unicode-escapes', encoded.text, settings)
    expect(decoded.text).toBe('caf\u00e9 \u{1f34a}')
    expect(decoded.download).toBeUndefined()
  })

  it('exports complete JSON string literals as JSON and decoded text as plain text', async () => {
    const example = toolExample('json-string', DEFAULT_SETTINGS)
    const encoded = await runTool('json-string', example, DEFAULT_SETTINGS)
    expect(encoded.text).toBe(JSON.stringify(example))
    expect(encoded.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, 'json-string': { direction: 'decode' } }
    expect(toolExample('json-string', settings)).toBe(encoded.text)
    const decoded = await runTool('json-string', encoded.text, settings)
    expect(decoded.text).toBe(example)
    expect(decoded.download).toBeUndefined()
  })

  it('parses query pairs as downloadable JSON and builds query text from the builder example', async () => {
    const parsed = await runTool('query-string', toolExample('query-string', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(JSON.parse(parsed.text)).toEqual([['tag', 'tea & coffee'], ['tag', 'Jellybox'], ['empty', '']])
    expect(parsed.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    const settings = { ...DEFAULT_SETTINGS, 'query-string': { mode: 'build' as const } }
    const built = await runTool('query-string', toolExample('query-string', settings), settings)
    expect(built.text).toBe('tag=tea+%26+coffee&tag=Jellybox&empty=')
    expect(built.download).toBeUndefined()
  })

  it('returns QR geometry instead of a pretend text result', async () => {
    const result = await runTool('qr', 'Hello', DEFAULT_SETTINGS)
    expect(result.qr?.path).toMatch(/^M\d/)
    expect(result.text).toBe('')
    expect(result.message).toContain('complete payload')
  })

  it('exports JWT data as an unverified JSON document', async () => {
    const result = await runTool('jwt', toolExample('jwt', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(JSON.parse(result.text)).toMatchObject({ unverified: true, header: { alg: 'none' }, claims: { sub: 'example' } })
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    expect(result.message).toMatch(/unverified/i)
  })

  it('matches YAML/JSON download types to the selected conversion direction', async () => {
    const json = await runTool('yaml', 'a: 1', DEFAULT_SETTINGS)
    expect(json.text).toBe('{\n  "a": 1\n}')
    expect(json.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    const yaml = await runTool('yaml', '{"a":1}', { ...DEFAULT_SETTINGS, yaml: { direction: 'json-to-yaml' } })
    expect(yaml.text).toBe('a: 1\n')
    expect(yaml.download).toEqual({ extension: 'yaml', mimeType: 'application/yaml' })
  })

  it('converts exact signed integers using both explicit base settings', async () => {
    const result = await runTool('number-base', '9007199254740993', DEFAULT_SETTINGS)
    expect(result.text).toBe('20000000000001')
    expect(result.message).toContain('base 10 to base 16')
    const binary = await runTool('number-base', '-FF', { ...DEFAULT_SETTINGS, 'number-base': { from: '16', to: '2' } })
    expect(binary.text).toBe('-11111111')
  })

  it.each(['from', 'to'] as const)('rejects invalid or blank %s base settings instead of using defaults', async (field) => {
    for (const value of ['', ' ', '1', '37', '2.5', '2e1', '0x10']) {
      const settings = { ...DEFAULT_SETTINGS, 'number-base': { ...DEFAULT_SETTINGS['number-base'], [field]: value } }
      await expect(runTool('number-base', '0', settings)).rejects.toThrow(`${field === 'from' ? 'Source' : 'Target'} base must be a whole number from 2 to 36`)
    }
  })

  it('provides a signed example valid in every selectable source base', async () => {
    for (let base = 2; base <= 36; base += 1) {
      const settings = { ...DEFAULT_SETTINGS, 'number-base': { from: base.toString(), to: '10' } }
      const result = await runTool('number-base', toolExample('number-base', settings), settings)
      expect(result.text).toBe((-(BigInt(base) ** 3n + BigInt(base))).toString())
    }
  })
})
