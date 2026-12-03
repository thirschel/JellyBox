import { describe, expect, it } from 'vitest'
import { diffJson } from './json-diff'

const compare = (left: string, right: string): unknown => JSON.parse(diffJson(`{"left":${left},"right":${right}}`))

describe('JSON semantic diff', () => {
  it('ignores object order and string escape spelling while preserving arrays as ordered values', () => {
    expect(compare('{"b":2,"a":"\\u0061\\/","x":{"1":true,"0":null}}', '{"x":{"0":null,"1":true},"a":"a/","b":2.0}')).toEqual({ equal: true, changes: [] })
    expect(compare('[1,2]', '[2,1]')).toEqual({
      equal: false,
      changes: [
        { kind: 'changed', path: '/0', beforeJson: '1', afterJson: '2' },
        { kind: 'changed', path: '/1', beforeJson: '2', afterJson: '1' },
      ],
    })
  })

  it.each([
    ['-0', '0'],
    ['-0.00e999999999999999999999', '0e-999999999999999999999'],
    ['1.2300e+4', '12300'],
    ['1e400', '10e399'],
    ['1e-400', '0.1e-399'],
    ['9007199254740993', '9007199254740993.0'],
    ['1e9007199254740993', '10e9007199254740992'],
    ['-123.4500e-22', '-0.12345e-19'],
  ])('compares exact decimal values %s and %s as equal', (left, right) => {
    expect(compare(left, right)).toEqual({ equal: true, changes: [] })
  })

  it.each([
    ['9007199254740993', '9007199254740992'],
    ['1e400', '2e400'],
    ['1e-400', '0'],
    ['1e9007199254740993', '1e9007199254740992'],
    ['-1', '1'],
    ['1.0000000000000000000001', '1'],
    ['true', '1'],
    ['null', 'false'],
    ['"1"', '1'],
    ['"e\\u0301"', '"\\u00e9"'],
  ])('retains the raw unequal tokens %s and %s', (left, right) => {
    expect(compare(left, right)).toEqual({
      equal: false, changes: [{ kind: 'changed', path: '', beforeJson: left, afterJson: right }],
    })
  })

  it('normalizes enormous positive and negative exponents without exponent-sized value allocation', () => {
    const exponent = '9'.repeat(20_000)
    const next = '1' + '0'.repeat(20_000)
    expect(compare(`10e${exponent}`, `1e${next}`)).toEqual({ equal: true, changes: [] })
    expect(compare(`1e-${exponent}`, `10e-${next}`)).toEqual({ equal: true, changes: [] })
    expect(compare(`0e${exponent}`, `-0e-${next}`)).toEqual({ equal: true, changes: [] })
  })

  it('reports removals/changes in left source order, then additions in right source order, with Pointer paths', () => {
    expect(compare('{"a/b":{"~":-0},"gone":[1e400],"same":1}', '{"same":1.0,"a/b":{"~":9007199254740993},"new":{"x":true}}')).toEqual({
      equal: false,
      changes: [
        { kind: 'changed', path: '/a~1b/~0', beforeJson: '-0', afterJson: '9007199254740993' },
        { kind: 'removed', path: '/gone', beforeJson: '[\n  1e400\n]' },
        { kind: 'added', path: '/new', afterJson: '{\n  "x": true\n}' },
      ],
    })
    expect(compare('{"":0,"__proto__":1}', '{"":2,"constructor":3}')).toEqual({
      equal: false,
      changes: [
        { kind: 'changed', path: '/', beforeJson: '0', afterJson: '2' },
        { kind: 'removed', path: '/__proto__', beforeJson: '1' },
        { kind: 'added', path: '/constructor', afterJson: '3' },
      ],
    })
  })

  it('reports whole subtrees for type changes and trailing array additions/removals without move inference', () => {
    expect(compare('{"a":[1,2]}', '[]')).toEqual({
      equal: false, changes: [{ kind: 'changed', path: '', beforeJson: '{\n  "a": [\n    1,\n    2\n  ]\n}', afterJson: '[]' }],
    })
    expect(compare('[1,2,3]', '[1]')).toEqual({
      equal: false, changes: [{ kind: 'removed', path: '/1', beforeJson: '2' }, { kind: 'removed', path: '/2', beforeJson: '3' }],
    })
    expect(compare('[]', '[{},[]]')).toEqual({
      equal: false, changes: [{ kind: 'added', path: '/0', afterJson: '{}' }, { kind: 'added', path: '/1', afterJson: '[]' }],
    })
  })

  it.each(['{}', '[]', 'null', '{"left":0}', '{"left":0,"right":1,"extra":2}', '{"left":0,"right":1,"\\u006ceft":2}', '{"left":{"a":0,"\\u0061":1},"right":{}}'])('rejects invalid envelopes or duplicate decoded keys', (input) => {
    expect(() => diffJson(input)).toThrow()
  })

  it('accepts 100,000 input units, 40 envelope-inclusive containers, and 10,000 combined value nodes exactly', () => {
    const base = '{"left":0,"right":0}'
    const input = ' '.repeat(100_000 - base.length) + base
    expect(JSON.parse(diffJson(input))).toEqual({ equal: true, changes: [] })
    expect(() => diffJson(input + ' ')).toThrow('100,000')
    const nested = '['.repeat(39) + '0' + ']'.repeat(39)
    expect(() => diffJson(`{"left":${nested},"right":null}`)).not.toThrow()
    expect(() => diffJson(`{"left":[${nested}],"right":null}`)).toThrow('40 nested containers')
    const nodes = '{"left":[' + '0,'.repeat(9_996) + '0],"right":null}'
    expect(() => diffJson(nodes)).not.toThrow()
    expect(() => diffJson(nodes.replace('],"right"', ',0],"right"'))).toThrow('10,000 value nodes')
  })

  it('returns all 1,000 changes or an explicit error on change 1,001', () => {
    const left = '[' + Array(1_000).fill('0').join(',') + ']'
    const right = '[' + Array(1_000).fill('1').join(',') + ']'
    expect(JSON.parse(diffJson(`{"left":${left},"right":${right}}`)).changes).toHaveLength(1_000)
    expect(() => diffJson(`{"left":[${left.slice(1, -1)},0],"right":[${right.slice(1, -1)},1]}`)).toThrow('1,000 changes')
  })

  it('accepts a complete 500,000-unit report and rejects the next unit instead of truncating', () => {
    const key = 'a'.repeat(650)
    const changes = Array.from({ length: 600 }, (_, index) => ({
      kind: 'changed', path: `/${key}/${index}`, beforeJson: '0', afterJson: index === 599 ? '""' : '1',
    }))
    const remaining = 500_000 - JSON.stringify({ equal: false, changes }, null, 2).length
    const left = { [key]: Array.from({ length: 600 }, () => 0) }
    const rightValues: (number | string)[] = Array.from({ length: 600 }, (_, index) => index === 599 ? 'x'.repeat(remaining) : 1)
    const right = { [key]: rightValues }
    const input = JSON.stringify({ left, right })
    expect(input.length).toBeLessThan(100_000)
    const report = diffJson(input)
    expect(report.length).toBe(500_000)
    expect(JSON.parse(report).changes).toHaveLength(600)
    rightValues[599] = 'x'.repeat(remaining + 1)
    expect(() => diffJson(JSON.stringify({ left, right }))).toThrow('500,000')
  })
})
