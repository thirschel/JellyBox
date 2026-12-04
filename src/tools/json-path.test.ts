import { describe, expect, it } from 'vitest'
import { queryJsonPath } from './json-path'

describe('bounded JSONPath child-selector subset', () => {
  it('keeps exact primitive tokens, key escape spelling, and numeric-looking object source order', () => {
    const input = '{"10":9007199254740993,"2":1e400,"neg":-0,"text":"\\u0061\\/","object":{"\\u0061":1e-400}}'
    const { text, report } = queryJsonPath(input, '$.*')
    expect(report).toEqual({
      query: '$.*',
      matchCount: 5,
      matches: [
        { path: '/10', kind: 'number', json: '9007199254740993' },
        { path: '/2', kind: 'number', json: '1e400' },
        { path: '/neg', kind: 'number', json: '-0' },
        { path: '/text', kind: 'string', json: '"\\u0061\\/"' },
        { path: '/object', kind: 'object', json: '{\n  "\\u0061": 1e-400\n}' },
      ],
    })
    expect(text).toBe(JSON.stringify(report, null, 2))
    expect(JSON.parse(text)).toEqual(report)
    expect(queryJsonPath(input, '$').report.matches[0]?.json.replaceAll(/\s/g, '')).toBe(input)
  })

  it('combines properties, quoted keys, indices, and wildcards without deduplicating equal values', () => {
    const input = '{"shelves":[{"books":[{"id":7},{"id":7}]},{"books":[{"id":null},{}]}]}'
    expect(queryJsonPath(input, '$.shelves[*]["books"].*.id').report.matches).toEqual([
      { path: '/shelves/0/books/0/id', kind: 'number', json: '7' },
      { path: '/shelves/0/books/1/id', kind: 'number', json: '7' },
      { path: '/shelves/1/books/0/id', kind: 'null', json: 'null' },
    ])
    expect(queryJsonPath(input, "$['shelves'][1].books[0].id").report.matches).toEqual([
      { path: '/shelves/1/books/0/id', kind: 'null', json: 'null' },
    ])
  })

  it.each([
    ['null', 'null'], ['false', 'boolean'], ['1e400', 'number'], ['"hello"', 'string'], ['{}', 'object'], ['[]', 'array'],
  ])('matches a %s root but selects no children from a scalar or empty container', (input, kind) => {
    expect(queryJsonPath(input, '$').report.matches).toEqual([{ path: '', kind, json: input }])
    expect(queryJsonPath(input, '$[*]').report).toEqual({ query: '$[*]', matchCount: 0, matches: [] })
  })

  it.each(['$.missing', '$[0]', '$.nil.child', '$.items[1]', '$.items.length', '$.items["0"]', '$.object[0]'])('returns zero matches for missing or wrong-type selection %s', (query) => {
    const result = queryJsonPath('{"nil":null,"items":[null],"object":{"0":true}}', query)
    expect(JSON.parse(result.text)).toEqual({ query, matchCount: 0, matches: [] })
  })

  it('addresses empty, punctuation, slash/tilde, Unicode, and escaped-surrogate keys with unambiguous Pointer paths', () => {
    const input = String.raw`{"":{"a.b":{"a/b~":{"quote\"key":{"slash\\key":{"\ud83c\udf4a":{"\ud800":-0}}}}}}}`
    const query = String.raw`$[""]["a.b"]['a/b~']["quote\"key"]['slash\\key']["\ud83c\udf4a"]["\ud800"]`
    expect(queryJsonPath(input, query).report.matches).toEqual([
      { path: '//a.b/a~1b~0/quote"key/slash\\key/\u{1f34a}/\ud800', kind: 'number', json: '-0' },
    ])
    const key = "'\"/\\\b\f\n\r\t"
    const document = JSON.stringify({ [key]: true })
    expect(queryJsonPath(document, String.raw`$['\'"\/\\\b\f\n\r\t']`).report.matches[0]?.json).toBe('true')
    expect(queryJsonPath(document, `$[${JSON.stringify(key)}]`).report.matches[0]?.json).toBe('true')
    expect(queryJsonPath('{"caf\\u00e9":1}', '$["caf\u00e9"]').report.matchCount).toBe(1)
  })

  it('treats prototype-like names as inert own data and does not traverse array/string properties', () => {
    const input = '{"__proto__":{"constructor":{"prototype":-0}},"toString":1e400}'
    expect(queryJsonPath(input, '$.__proto__.constructor.prototype').report.matches[0]).toEqual({
      path: '/__proto__/constructor/prototype', kind: 'number', json: '-0',
    })
    expect(queryJsonPath(input, '$.toString').report.matches[0]?.json).toBe('1e400')
    for (const [document, query] of [['{}', '$.constructor'], ['{}', '$.__proto__'], ['[]', '$.length'], ['"abc"', '$[0]']] as const) {
      expect(queryJsonPath(document, query).report.matchCount).toBe(0)
    }
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
  })

  it('accepts only documented whitespace and keeps the original query in the report', () => {
    const query = ' \t$\r\n'
    expect(queryJsonPath('null', query).report).toEqual({ query, matchCount: 1, matches: [{ path: '', kind: 'null', json: 'null' }] })
    expect(queryJsonPath('{"key":[0]}', ' $[ \t"key"\r\n][ 0 ] ').report.matches[0]?.json).toBe('0')
  })

  it.each([
    '', 'name', '@', '$.', '$..name', '$..*', '$.0', '$.caf\u00e9', '$.a-b', '$.a b', '$ .a', '$.a .b',
    '$[]', '$[01]', '$[-0]', '$[-1]', '$[+1]', '$[1.0]', '$[1e0]', '$[0:2]', '$[0,1]', '$["a","b"]',
    '$[?(@.x)]', '$[(@.length-1)]', '$.length()', '$[true]', '$[*x]', '$.**', '$.a;', '$["a"]tail',
    '$["unterminated]', '$["x"', '$["\\x61"]', '$["\\u123"]', '$["\\uXXXX"]', '$["\\q"]', '$["\\\'"]',
    '$["line\nbreak"]', '$["tab\tkey"]', "$['ends\\", '\ufeff$', '\u00a0$', '$[\u00a00]', '$\u00a0',
    '$["\ud800"]',
  ])('rejects malformed or unsupported syntax %j instead of approximating it', (query) => {
    expect(() => queryJsonPath('{}', query)).toThrow()
  })

  it('validates unsupported suffixes even after a missing path and validates unselected document branches', () => {
    expect(() => queryJsonPath('{}', '$.missing[?(@.secret)]')).toThrow('No filters')
    for (const input of ['{"a":0,"other":{"x":1,"\\u0078":2}}', '{"a":0,"other":[1,]}', '{"a":0,"other":"\ud800"}']) {
      expect(() => queryJsonPath(input, '$.a')).toThrow()
    }
    expect(() => queryJsonPath('{"__proto__":0,"\\u005f_proto__":1}', '$')).toThrow('duplicate decoded')
  })

  it('accepts safe non-negative indices without converting huge index tokens to usable numbers', () => {
    expect(queryJsonPath('[null]', '$[0]').report.matches).toEqual([{ path: '/0', kind: 'null', json: 'null' }])
    expect(queryJsonPath('[null]', '$[9007199254740991]').report.matchCount).toBe(0)
    expect(() => queryJsonPath('[null]', '$[9007199254740992]')).toThrow('9007199254740991')
    expect(() => queryJsonPath('[null]', '$[' + '9'.repeat(1_000) + ']')).toThrow('9007199254740991')
  })

  it('enforces inclusive document length, depth, and node limits even for a missing selection', () => {
    const input = 'null' + ' '.repeat(99_996)
    expect(queryJsonPath(input, '$').report.matchCount).toBe(1)
    expect(() => queryJsonPath(input + ' ', '$')).toThrow('100,000')
    const nested = '['.repeat(40) + '0' + ']'.repeat(40)
    expect(queryJsonPath(nested, '$').report.matches[0]?.kind).toBe('array')
    expect(() => queryJsonPath('[' + nested + ']', '$.missing')).toThrow('40 nested containers')
    const nodes = '[' + Array(9_999).fill('0').join(',') + ']'
    expect(queryJsonPath(nodes, '$[9998]').report.matches[0]?.json).toBe('0')
    expect(() => queryJsonPath(nodes.replace(']', ',0]'), '$.missing')).toThrow('10,000 value nodes')
  })

  it('enforces inclusive query and child-segment limits, including after zero matches', () => {
    const query = '$' + ' '.repeat(4_095)
    expect(queryJsonPath('null', query).report.query).toHaveLength(4_096)
    expect(() => queryJsonPath('null', query + ' ')).toThrow('4,096')
    expect(queryJsonPath('{}', '$' + '.a'.repeat(64)).report.matchCount).toBe(0)
    expect(() => queryJsonPath('{}', '$' + '.a'.repeat(65))).toThrow('64 child segments')
  })

  it('returns all 1,000 matches or errors on selection 1,001, including intermediate selections', () => {
    const input = '[' + Array(1_000).fill('null').join(',') + ']'
    expect(queryJsonPath(input, '$[*]').report.matches).toHaveLength(1_000)
    expect(queryJsonPath(input, '$[*].missing').report.matchCount).toBe(0)
    const excess = input.replace(']', ',null]')
    for (const query of ['$.*', '$[*].missing']) {
      expect(() => queryJsonPath(excess, query)).toThrow('1,000 matches at a selection step')
    }
  })

  it('exports exactly 500,000 report units or rejects the first excess unit, counting repeated paths and escaping', () => {
    const key = 'k'.repeat(650)
    const query = `$["${key}"][*]`
    const matches = Array.from({ length: 600 }, (_, index) => ({
      path: `/${key}/${index}`, kind: index === 599 ? 'string' : 'number', json: index === 599 ? '""' : '0',
    }))
    const remaining = 500_000 - JSON.stringify({ query, matchCount: 600, matches }, null, 2).length
    const values: (number | string)[] = Array.from({ length: 600 }, (_, index) => index === 599 ? 'x'.repeat(remaining) : 0)
    const input = JSON.stringify({ [key]: values })
    expect(input.length).toBeLessThan(100_000)
    const { text, report } = queryJsonPath(input, query)
    expect(text).toHaveLength(500_000)
    expect(text).toBe(JSON.stringify(report, null, 2))
    expect(JSON.parse(text).matches[599].json).toBe(JSON.stringify('x'.repeat(remaining)))
    values[599] = 'x'.repeat(remaining + 1)
    expect(() => queryJsonPath(JSON.stringify({ [key]: values }), query)).toThrow('500,000')
    const longKey = 'k'.repeat(90_000)
    expect(() => queryJsonPath(JSON.stringify({ [longKey]: Array(1_000).fill(0) }), '$.*[*]')).toThrow('500,000')
  })
})
