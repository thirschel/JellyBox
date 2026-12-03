import { describe, expect, it } from 'vitest'
import { transformJsonFlatten } from './json-flatten'

const flatten = (input: string) => transformJsonFlatten(input, 'flatten')
const unflatten = (records: unknown) => transformJsonFlatten(JSON.stringify(records), 'unflatten')

describe('typed JSON flatten/unflatten', () => {
  it('round-trips pointer escapes, empty containers, source object order, and raw primitive spelling', () => {
    const input = '{"10":9007199254740993,"2":1e400,"":{"a/b":{"~key":[-0,"\\u0061\\/",true,null,{}]}},"empty":[],"__proto__":{"constructor":false}}'
    const flattened = flatten(input)
    const records: unknown = JSON.parse(flattened)
    expect(records).toEqual([
      { path: '', kind: 'object' },
      { path: '/10', kind: 'primitive', json: '9007199254740993' },
      { path: '/2', kind: 'primitive', json: '1e400' },
      { path: '/', kind: 'object' },
      { path: '//a~1b', kind: 'object' },
      { path: '//a~1b/~0key', kind: 'array' },
      { path: '//a~1b/~0key/0', kind: 'primitive', json: '-0' },
      { path: '//a~1b/~0key/1', kind: 'primitive', json: '"\\u0061\\/"' },
      { path: '//a~1b/~0key/2', kind: 'primitive', json: 'true' },
      { path: '//a~1b/~0key/3', kind: 'primitive', json: 'null' },
      { path: '//a~1b/~0key/4', kind: 'object' },
      { path: '/empty', kind: 'array' },
      { path: '/__proto__', kind: 'object' },
      { path: '/__proto__/constructor', kind: 'primitive', json: 'false' },
    ])
    const restored = unflatten(records)
    expect(restored.replaceAll(/\s/g, '')).toBe(input)
    expect(flatten(restored)).toBe(flattened)
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
  })

  it.each(['null', 'true', 'false', '-0', '1e400', '"\\ud800"', '[]', '{}'])('includes a reversible %s root record', (input) => {
    expect(transformJsonFlatten(flatten(input), 'unflatten')).toBe(input)
  })

  it('retains object order for numeric/prototype-like keys and normalizes only key escape spelling', () => {
    const result = transformJsonFlatten(flatten('{"\\u0032":0,"1":1,"__proto__":2}'), 'unflatten')
    expect(result).toBe('{\n  "2": 0,\n  "1": 1,\n  "__proto__": 2\n}')
  })

  it.each([
    [],
    {},
    [{ path: '/a', kind: 'object' }],
    [{ path: '', kind: 'unknown' }],
    [{ path: '', kind: 'object', json: 'null' }],
    [{ path: '', kind: 'primitive' }],
    [{ path: '', kind: 'primitive', json: '0', extra: true }],
    [{ path: '', kind: 'primitive', json: '{}' }],
    [{ path: '', kind: 'primitive', json: ' 0' }],
    [{ path: '', kind: 'primitive', json: '0 1' }],
    [{ path: '', kind: 'primitive', json: 'NaN' }],
    [{ path: '', kind: 'object' }, { path: '', kind: 'object' }],
    [{ path: '', kind: 'object' }, { path: '/a', kind: 'object' }, { path: '/a', kind: 'array' }],
    [{ path: '', kind: 'object' }, { path: '/a/b', kind: 'primitive', json: '0' }],
    [{ path: '', kind: 'primitive', json: '0' }, { path: '/a', kind: 'array' }],
    [{ path: '', kind: 'object' }, { path: 'a', kind: 'array' }],
    [{ path: '', kind: 'object' }, { path: '/a~', kind: 'array' }],
    [{ path: '', kind: 'object' }, { path: '/a~2', kind: 'array' }],
    [{ path: '', kind: 'object' }, { path: '/a', kind: 'object' }, { path: '/b', kind: 'object' }, { path: '/a/x', kind: 'array' }],
  ])('rejects malformed, ambiguous, colliding, or out-of-order records', (records) => {
    expect(() => unflatten(records)).toThrow()
  })

  it.each(['1', '00', '01', '-1', '+0', '-', '1e0', '9007199254740993'])('rejects sparse or noncanonical array index %s', (index) => {
    expect(() => unflatten([{ path: '', kind: 'array' }, { path: '/' + index, kind: 'primitive', json: '0' }])).toThrow('canonical, contiguous')
  })

  it('decodes ~01 once and keeps literal dotted/slashed keys distinct', () => {
    const result = unflatten([
      { path: '', kind: 'object' },
      { path: '/a.b', kind: 'primitive', json: '0' },
      { path: '/a~1b', kind: 'primitive', json: '1' },
      { path: '/~01', kind: 'primitive', json: '2' },
    ])
    expect(result).toBe('{\n  "a.b": 0,\n  "a/b": 1,\n  "~1": 2\n}')
  })

  it('rejects duplicate decoded object keys in either document format', () => {
    expect(() => flatten('{"a":0,"\\u0061":1}')).toThrow('duplicate decoded')
    expect(() => transformJsonFlatten('[{"path":"","\\u0070ath":"","kind":"object"}]', 'unflatten')).toThrow('duplicate decoded')
  })

  it('accepts 100,000 source units and 500,000 record-input units including whitespace, rejecting the next unit', () => {
    const source = ' '.repeat(99_996) + 'null'
    expect(() => flatten(source)).not.toThrow()
    expect(() => flatten(source + ' ')).toThrow('100,000')
    const records = '[{"path":"","kind":"primitive","json":"null"}]'
    const input = ' '.repeat(500_000 - records.length) + records
    expect(transformJsonFlatten(input, 'unflatten')).toBe('null')
    expect(() => transformJsonFlatten(input + ' ', 'unflatten')).toThrow('500,000')
  })

  it('enforces exact 40-container and 10,000-record reconstruction limits', () => {
    const containers = Array.from({ length: 40 }, (_, index) => ({ path: '/0'.repeat(index), kind: 'array' }))
    expect(() => unflatten(containers)).not.toThrow()
    expect(() => unflatten([...containers, { path: '/0'.repeat(40), kind: 'array' }])).toThrow('40 nested containers')
    const records = [{ path: '', kind: 'array' }, ...Array.from({ length: 9_999 }, (_, index) => ({
      path: '/' + index, kind: 'primitive', json: '0',
    }))]
    expect(JSON.stringify(records).length).toBeLessThan(500_000)
    expect(JSON.parse(unflatten(records))).toHaveLength(9_999)
    expect(() => unflatten([...records, { path: '/9999', kind: 'object' }])).toThrow('40,001 value nodes')
    const containersOnly = records.map(({ path }) => ({ path, kind: 'array' }))
    expect(() => unflatten(containersOnly)).not.toThrow()
    expect(() => unflatten([...containersOnly, { path: '/9999', kind: 'array' }])).toThrow('10,000 node records')
  })

  it('accepts exactly 500,000 record-output units and rejects the next without partial records', () => {
    const records = [
      { path: '', kind: 'array' },
      ...Array.from({ length: 6_000 }, (_, index) => ({ path: '/' + index, kind: 'primitive', json: '0' })),
      { path: '/6000', kind: 'primitive', json: '""' },
    ]
    const remaining = 500_000 - JSON.stringify(records, null, 2).length
    const input = '[' + '0,'.repeat(6_000) + '"' + 'x'.repeat(remaining) + '"]'
    expect(input.length).toBeLessThan(100_000)
    const result = flatten(input)
    expect(result.length).toBe(500_000)
    expect(JSON.parse(result)).toHaveLength(6_002)
    expect(() => flatten(input.slice(0, -2) + 'x"]')).toThrow('500,000')
  })
})
