import { Buffer } from 'node:buffer'
import { describe, expect, it } from 'vitest'
import { decodeJwt } from './jwt'

const SIGNED_HEADER = '{"alg":"HS256"}'

function encode(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64url')
}

function jwt(header = SIGNED_HEADER, claims = '{}', signature = 'AA'): string {
  return `${encode(header)}.${encode(claims)}.${signature}`
}

function replaceSegment(index: number, segment: string): string {
  const segments = jwt().split('.')
  segments[index] = segment
  return segments.join('.')
}

describe('unverified JWT inspection', () => {
  it('decodes Unicode JSON objects into inert formatted strings with an explicit warning', () => {
    const result = decodeJwt(jwt(
      '{"alg":"HS256","kid":"\u{1f511}"}',
      '{"sub":"caf\u00e9 \u{1f34a}","roles":["reader"],"profile":{"active":true,"empty":{}}}',
    ))
    expect(result.header).toBe('{\n  "alg": "HS256",\n  "kid": "\u{1f511}"\n}')
    expect(result.claims).toBe(
      '{\n  "sub": "caf\u00e9 \u{1f34a}",\n  "roles": [\n    "reader"\n  ],\n  "profile": {\n    "active": true,\n    "empty": {}\n  }\n}',
    )
    expect(result.warning).toMatch(/unverified/i)
    expect(result.warning).toMatch(/no signature verification/i)
    expect(result.warning).toMatch(/authorization/i)
  })

  it('preserves numeric spelling and string escapes without precision loss', () => {
    const result = decodeJwt(jwt(
      String.raw`{"alg":"HS256","custom":9007199254740993}`,
      String.raw`{"n":9007199254740993123456789,"e":1.2300e+99,"huge":1e400,"z":-0,"s":"\u0061\\\""}`,
    ))
    expect(result.header).toBe('{\n  "alg": "HS256",\n  "custom": 9007199254740993\n}')
    expect(result.claims).toBe(String.raw`{
  "n": 9007199254740993123456789,
  "e": 1.2300e+99,
  "huge": 1e400,
  "z": -0,
  "s": "\u0061\\\""
}`)
  })

  it('does not interpret resource URLs, markup, registered claims, or signed algorithm names', () => {
    const claims = '{"exp":0,"aud":"other","value":"<img src=https://invalid.example/pixel>","url":"https://invalid.example/private"}'
    const result = decodeJwt(jwt('{"alg":"custom://algorithm","jku":"https://invalid.example/key"}', claims, '__79_A'))
    expect(JSON.parse(result.claims)).toEqual(JSON.parse(claims))
    expect(result.header).toContain('https://invalid.example/key')
    expect(result.warning).toMatch(/unverified/i)
  })

  it('accepts an explicitly unsigned token only with an empty signature', () => {
    const result = decodeJwt(jwt('{"alg":"none"}', '{"sub":"untrusted"}', ''))
    expect(result.warning).toMatch(/unverified, unsigned/i)
    expect(result.warning).toMatch(/no signature verification/i)
    expect(() => decodeJwt(jwt('{"alg":"none"}'))).toThrow('empty signature')
    expect(() => decodeJwt(jwt(SIGNED_HEADER, '{}', ''))).toThrow('non-empty signature')
  })

  it('allows b64: true and JSON whitespace without normalizing string contents', () => {
    const result = decodeJwt(jwt(
      ' \n{"alg":"HS256","b64":true,"crit":["b64"]}\t',
      ' \r\n{"text":"{[\\"a\\",:]}","bom":"\uFEFF","left":{"same":1},"right":{"same":2}}\t',
    ))
    expect(JSON.parse(result.claims)).toEqual({
      text: '{["a",:]}', bom: '\uFEFF', left: { same: 1 }, right: { same: 2 },
    })
  })
})

describe('compact JWS and Base64URL validation', () => {
  it.each(['', ' ', 'a', 'a.b', 'a.b.c.d', 'a.b.c.d.e.f'])('requires three segments for %j', (input) => {
    expect(() => decodeJwt(input)).toThrow('three')
  })

  it.each(['invalid.header.encrypted.payload.tag', '....'])('diagnoses JWE before decoding any segments', (input) => {
    expect(() => decodeJwt(input)).toThrow(/JWE.*unsupported/)
  })

  it('rejects an empty header and detached or empty payloads', () => {
    expect(() => decodeJwt(replaceSegment(0, ''))).toThrow('header segment is empty')
    expect(() => decodeJwt(replaceSegment(1, ''))).toThrow('Detached or empty')
    expect(() => decodeJwt(jwt('{"alg":"none"}', '', ''))).toThrow('Detached or empty')
  })

  it.each([0, 1, 2])('rejects bad alphabets, padding, whitespace, and lengths in segment %i', (index) => {
    for (const segment of ['a', 'e30=', 'e30==', '+w', '/w', 'e3 0', 'e30\n', 'e30\u00a0', 'e30\u200b', 'e3%30', '\ud800']) {
      expect(() => decodeJwt(replaceSegment(index, segment))).toThrow('Base64URL')
    }
  })

  it.each([0, 1, 2])('rejects nonzero padding bits in segment %i', (index) => {
    for (const segment of ['e31', 'AB', 'AAB']) {
      expect(() => decodeJwt(replaceSegment(index, segment))).toThrow('padding bits')
    }
  })

  it('rejects surrounding token whitespace instead of trimming it', () => {
    expect(() => decodeJwt(` ${jwt()}`)).toThrow('Base64URL')
    expect(() => decodeJwt(`${jwt()}\n`)).toThrow('Base64URL')
  })
})

describe('strict UTF-8 and JSON objects', () => {
  it.each([0, 1])('rejects invalid UTF-8 in JSON segment %i', (index) => {
    for (const bytes of [[0xff], [0x80], [0xc0, 0xaf], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0xe2, 0x82]]) {
      const segment = Buffer.from(bytes).toString('base64url')
      expect(() => decodeJwt(replaceSegment(index, segment))).toThrow('UTF-8')
    }
  })

  it.each([0, 1])('rejects a UTF-8 BOM in JSON segment %i', (index) => {
    const text = index === 0 ? SIGNED_HEADER : '{}'
    expect(() => decodeJwt(replaceSegment(index, encode(`\uFEFF${text}`)))).toThrow('BOM')
  })

  it.each([0, 1])('rejects malformed JSON in segment %i without echoing private text', (index) => {
    for (const text of ['not json', '   ', '{"a":}', '{"a":NaN}', '{"a":1,}', '{"private":"sensitive-marker",}']) {
      expect(() => decodeJwt(replaceSegment(index, encode(text)))).toThrow(
        `The JWT ${index === 0 ? 'header' : 'claims'} must contain valid JSON.`,
      )
    }
  })

  it.each([0, 1])('requires a JSON object in segment %i', (index) => {
    for (const text of ['null', '[]', '"hello"', '42', 'true']) {
      expect(() => decodeJwt(replaceSegment(index, encode(text)))).toThrow('must be a JSON object')
    }
  })

  it.each([0, 1])('rejects duplicate decoded keys at every object depth in segment %i', (index) => {
    for (const text of [
      '{"alg":"HS256","alg":"none"}',
      String.raw`{"alg":"HS256","\u0061lg":"none"}`,
      '{"alg":"HS256","b64":false,"b64":true}',
      '{"alg":"HS256","nested":{"a":1,"a":2}}',
      '{"alg":"HS256","nested":[{"a":1,"a":2}]}',
      '{"alg":"HS256","__proto__":1,"__proto__":2}',
    ]) {
      expect(() => decodeJwt(replaceSegment(index, encode(text)))).toThrow('duplicate JSON object keys')
    }
  })

  it('allows repeated key names in distinct objects and prototype-like own keys', () => {
    const claims = '{"__proto__":{"a":1},"constructor":{"a":2},"values":[{"a":3},{"a":4}]}'
    expect(JSON.parse(decodeJwt(jwt(SIGNED_HEADER, claims)).claims)).toEqual(JSON.parse(claims))
  })

  it.each([0, 1])('rejects escaped unpaired surrogates in keys and values in segment %i', (index) => {
    for (const text of [
      String.raw`{"alg":"HS256","text":"\ud800"}`,
      String.raw`{"alg":"HS256","text":"\udc00"}`,
      String.raw`{"alg":"HS256","\ud800":1}`,
    ]) {
      expect(() => decodeJwt(replaceSegment(index, encode(text)))).toThrow('surrogate')
    }
    const text = String.raw`{"alg":"HS256","text":"\ud83c\udf4a"}`
    expect(() => decodeJwt(replaceSegment(index, encode(text)))).not.toThrow()
  })
})

describe('structural JOSE support and resource limits', () => {
  it.each([
    '{}', '{"alg":null}', '{"alg":1}', '{"alg":[]}', '{"alg":""}', '{"alg":" "}',
    '{"alg":"HS 256"}', '{"alg":"\u00e9"}', '{"alg":"HS256\\n"}',
  ])('requires a nonempty ASCII algorithm identifier in %s', (header) => {
    expect(() => decodeJwt(jwt(header))).toThrow('"alg" string')
  })

  it('rejects unencoded payloads before trying to decode them, including detached payloads', () => {
    const header = encode('{"alg":"HS256","b64":false,"crit":["b64"]}')
    expect(() => decodeJwt(`${header}.unencoded payload.AA`)).toThrow('b64: false')
    expect(() => decodeJwt(`${header}..AA`)).toThrow('b64: false')
  })

  it.each(['null', '0', '"false"', '{}', '[]'])('rejects a nonboolean b64 parameter %s', (value) => {
    expect(() => decodeJwt(jwt(`{"alg":"HS256","b64":${value}}`))).toThrow('"b64" parameter must be a boolean')
  })

  it('accepts the 64 Ki code-unit boundary and rejects larger input before decoding', () => {
    const claims = `{"pad":"${'a'.repeat(49_124)}"}`
    const input = jwt(SIGNED_HEADER, claims)
    expect(input).toHaveLength(65_536)
    expect(decodeJwt(input).claims).toContain(`"pad": "${'a'.repeat(49_124)}"`)
    expect(() => decodeJwt(`${input}A`)).toThrow('65,536')
    expect(() => decodeJwt('a'.repeat(65_537))).toThrow('65,536')
  })

  it('bounds JSON nesting and resulting formatting expansion for either object', () => {
    for (const index of [0, 1]) {
      const permitted = `{"alg":"HS256","nested":${'['.repeat(63)}0${']'.repeat(63)}}`
      expect(() => decodeJwt(replaceSegment(index, encode(permitted)))).not.toThrow()
      const excessive = `{"alg":"HS256","nested":${'['.repeat(64)}0${']'.repeat(64)}}`
      expect(() => decodeJwt(replaceSegment(index, encode(excessive)))).toThrow('nesting limit')
    }
  })
})
