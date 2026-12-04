import { Buffer } from 'node:buffer'
import { describe, expect, it, vi } from 'vitest'
import { classifyPaste, MAX_PASTE_INSPECTION_UNITS } from './classify'

const encode = (text: string) => Buffer.from(text, 'utf8').toString('base64url')
const token = (claims = '{}', header = '{"alg":"HS256","typ":"JWT"}', signature = 'AA') =>
  `${encode(header)}.${encode(claims)}.${signature}`

describe('bounded whole-paste inspection', () => {
  it('rejects oversize input before trimming or decoding, without inspecting a prefix', () => {
    const input = '{"private":"marker"}'.padEnd(MAX_PASTE_INSPECTION_UNITS + 1, ' ')
    const trim = vi.spyOn(String.prototype, 'trim')
    const parse = vi.spyOn(JSON, 'parse')
    const decode = vi.spyOn(globalThis, 'atob')
    const result = classifyPaste(input)
    expect(trim).not.toHaveBeenCalled()
    expect(parse).not.toHaveBeenCalled()
    expect(decode).not.toHaveBeenCalled()
    expect(result).toMatchObject({ kind: 'oversize', message: expect.stringContaining('100,000 UTF-16') })
    expect(result).not.toHaveProperty('tool')
  })

  it('accepts the inclusive limit and measures UTF-16 units, including whitespace', () => {
    expect(classifyPaste('{"a":1}'.padEnd(MAX_PASTE_INSPECTION_UNITS, ' '))).toEqual({ kind: 'open', tool: 'json' })
    expect(classifyPaste('\u{1f34a}'.repeat(MAX_PASTE_INSPECTION_UNITS / 2))).toMatchObject({ kind: 'none' })
    expect(classifyPaste(`${'\u{1f34a}'.repeat(MAX_PASTE_INSPECTION_UNITS / 2)} `)).toMatchObject({ kind: 'oversize' })
  })

  it.each([
    '', ' \t\r\n', '[Meeting notes]', '[2026-12-03 12:30] started', '{Meeting notes}',
    'INFO {"id":1}', '[INFO] {"id":1,"name":"Ada"}', 'Before\n{"id":1}\nAfter',
    'ordinary.dotted.words', 'https://example.com/data.json', 'true', '123456789', '12345678901',
  ])('does not extract fragments or invent a format for %j', (input) => {
    expect(classifyPaste(input)).toMatchObject({ kind: 'none', message: expect.any(String) })
  })

  it('offers Timestamp and JSON for a bare ten-digit number, without choosing either', () => {
    expect(classifyPaste(' \n1700000000\t')).toMatchObject({ kind: 'choose', tools: ['timestamp', 'json'] })
  })
})

describe('JSON admission and conversion alternatives', () => {
  it.each(['{}', '[]', '[1,2]', '["a,b","c,d"]', '{"rows":[{"id":1},{"id":2}]}'])(
    'prioritizes the complete JSON container over CSV for %s',
    (input) => {
      expect(classifyPaste(input)).toEqual({ kind: 'open', tool: 'json' })
    },
  )

  it('offers conversion only as an alternative for compatible flat records', () => {
    expect(classifyPaste(' \r\n[{"2":-0,"__proto__":"safe","name":"Ada"},{"new":true},{}]\t')).toEqual({
      kind: 'open', tool: 'json', alternative: 'json-csv',
    })
  })

  it.each([
    '[{}]', '[{},{}]', '[{"a":{}}]', '[{"a":[]}]', '[{"a":1.5}]',
    '[{"a":9007199254740993}]', '[{"a":1,"\\u0061":2}]',
    JSON.stringify(Array.from({ length: 1_001 }, () => ({ a: 1 }))),
  ])('keeps JSON primary without offering an incompatible conversion', (input) => {
    expect(classifyPaste(input)).toEqual({ kind: 'open', tool: 'json' })
  })

  it.each(['{"a":}', '{"a" 1}', '[{"a":1},]', '[1,2,]', '[{},]', '{name:"Ada"}', "{'name':'Ada'}"])(
    'opens recognizable malformed JSON with an actionable diagnostic: %s',
    (input) => {
      expect(classifyPaste(input)).toMatchObject({
        kind: 'open', tool: 'json', error: expect.stringMatching(/Invalid JSON.*double-quoted keys.*colons.*commas/),
      })
    },
  )

  it('does not echo native JSON error excerpts or silently accept trailing content', () => {
    const result = classifyPaste('{"private":"sensitive-marker"} trailing-secret')
    expect(result).toMatchObject({ kind: 'open', tool: 'json', error: expect.any(String) })
    expect(JSON.stringify(result)).not.toMatch(/sensitive-marker|trailing-secret/)
  })
})

describe('local, unverified compact JWT recognition', () => {
  it('opens signed and explicitly unsigned JWT content without claiming verification', () => {
    expect(classifyPaste(token())).toEqual({ kind: 'open', tool: 'jwt' })
    expect(classifyPaste(token('{"sub":"local"}', '{"alg":"none"}', ''))).toEqual({ kind: 'open', tool: 'jwt' })
  })

  it.each([
    [`${encode('{"alg":"HS256"}')}.damaged!.AA`, 'The JWT claims must use canonical unpadded Base64URL without whitespace.'],
    [token('{"private":"sensitive-marker",}'), 'The JWT claims must contain valid JSON.'],
    [token('[]'), 'The JWT claims must be a JSON object.'],
    [token(''), 'Detached or empty JWT payloads are unsupported. Include a JSON claims object.'],
    [token('{}', '{"typ":"JWT"}'), 'The JWT header must contain a non-empty printable ASCII "alg" string.'],
  ])('preserves the decoder diagnostic for a recognizable header and damaged token', (input, error) => {
    const result = classifyPaste(input)
    expect(result).toEqual({ kind: 'open', tool: 'jwt', error })
    expect(JSON.stringify(result)).not.toContain('sensitive-marker')
    expect(JSON.stringify(result)).not.toContain(input)
  })

  it('preserves whole input for the decoder and respects its smaller token limit', () => {
    expect(classifyPaste(` ${token()}`)).toMatchObject({
      kind: 'open', tool: 'jwt', error: expect.stringContaining('canonical unpadded Base64URL'),
    })
    expect(classifyPaste(token(JSON.stringify({ pad: 'x'.repeat(50_000) })))).toEqual({
      kind: 'open', tool: 'jwt', error: 'The JWT exceeds the input limit of 65,536 code units.',
    })
  })

  it('requires a decoded recognizable JOSE header, not just dots or an embedded token', () => {
    for (const input of [
      'one.two.three', `${encode('{"note":"text"}')}.e30.AA`, `Authorization: ${token()}`,
      `${token()}\nnotes`, `${token()}.extra`,
    ]) {
      expect(classifyPaste(input)).toMatchObject({ kind: 'none' })
    }
    expect(classifyPaste(`${token()},other`)).toMatchObject({ kind: 'choose', tools: ['csv'] })
  })
})

describe('comma-separated logical records', () => {
  it.each(['name,age', 'name,age\r\n', '"name, alias","age""years"', '"first\r\nname",age\r\n'])(
    'suggests rather than opens CSV for one logical record: %j',
    (input) => {
      expect(classifyPaste(input)).toMatchObject({ kind: 'choose', tools: ['csv'], message: expect.any(String) })
    },
  )

  it.each([
    'name,age\nAda,37', 'name,age\r\nAda,37\r\n', 'name,age\rAda,37\r', '\uFEFF"name",age\r\nAda,37',
    '"name, alias","age""years"\r\n"Ada\r\nLovelace",37\r\n', 'a,b,\nc,d,\n', ',\n,',
  ])('opens CSV for at least two equally wide logical records: %j', (input) => {
    expect(classifyPaste(input)).toEqual({ kind: 'open', tool: 'csv' })
  })

  it.each([
    ['name,age\nAda', 2, 1, 2],
    ['name,age\nAda,37,extra', 2, 3, 2],
    ['"first\nname",age\nAda,37,extra', 2, 3, 2],
    ['a,b\r\nc,d\r\n\r\n', 3, 1, 2],
    ['a\nb,c', 2, 2, 1],
  ])('suggests ragged CSV with the first logical row mismatch', (input, row, actual, expected) => {
    expect(classifyPaste(input)).toMatchObject({
      kind: 'choose', tools: ['csv'],
      message: expect.stringContaining(`row ${row} has ${actual} fields; expected ${expected}`),
    })
  })

  it.each(['"one,two"', '"one,two"\n"three,four"', 'a,b\n"unclosed,c', 'a,"b"tail\nc,d', 'a,b\nc"d,e'])(
    'does not count quoted commas as separators or accept broken quoting: %j',
    (input) => {
      expect(classifyPaste(input)).toMatchObject({ kind: 'none' })
    },
  )
})
