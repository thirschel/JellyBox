import { describe, expect, it } from 'vitest'
import { parseJsonAst, serializeJsonAst } from './json-ast'

describe('bounded token-preserving JSON AST', () => {
  it('keeps primitive tokens, decoded strings, source object order, and prototype-like keys', () => {
    const input = '{"10":9007199254740993,"2":1e400,"__proto__":{"constructor":-0},"a":"\\u0061\\/","lone":"\\ud800"}'
    const root = parseJsonAst(input)
    expect(root.kind).toBe('object')
    if (root.kind !== 'object') throw new Error('Expected object')
    expect(root.entries.map((entry) => entry.key)).toEqual(['10', '2', '__proto__', 'a', 'lone'])
    expect(root.entries[3]?.value).toEqual({ kind: 'string', raw: '"\\u0061\\/"', value: 'a/' })
    expect(serializeJsonAst(root).replaceAll(/\s/g, '')).toBe(input)
    expect(Object.hasOwn(Object.prototype, 'constructor')).toBe(true)
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
  })

  it.each([
    '', ' ', '\ufeff{}', 'undefined', 'NaN', 'Infinity', '+1', '.1', '01', '1.', '1e', '1e+',
    '[1,]', '{"a":1,}', '{"a" 1}', '{"a":}', "{'a':1}", 'true false', '[}', '{}[]',
    '"\\x41"', '"\\u123"', '"\\q"', '"unterminated', '"line\nbreak"', '/* comment */0', '[1,,2]',
  ])('rejects malformed or non-JSON input %j', (input) => {
    expect(() => parseJsonAst(input)).toThrow('Invalid JSON')
  })

  it.each(['{"a":1,"\\u0061":2}', '[{"x":0,"x":1}]', '{"\\ud800":1,"\\ud800":2}'])('rejects duplicate decoded keys %s', (input) => {
    expect(() => parseJsonAst(input)).toThrow('duplicate decoded object keys')
  })

  it('rejects literal unpaired surrogates while allowing their lossless escaped spelling', () => {
    expect(() => parseJsonAst('"\ud800"')).toThrow('surrogate')
    expect(serializeJsonAst(parseJsonAst('"\\ud800"'))).toBe('"\\ud800"')
  })

  it('accepts exactly 100,000 source code units, including JSON whitespace', () => {
    const input = ' '.repeat(99_996) + 'null'
    expect(serializeJsonAst(parseJsonAst(input))).toBe('null')
    expect(() => parseJsonAst(input + ' ')).toThrow('100,000')
  })

  it('accepts exactly 40 container levels, including empty containers', () => {
    for (const middle of ['0', '']) {
      const input = '['.repeat(40) + middle + ']'.repeat(40)
      expect(() => parseJsonAst(input)).not.toThrow()
      expect(() => parseJsonAst('[' + input + ']')).toThrow('40 nested containers')
    }
  })

  it('counts value nodes including scalar roots but excludes object keys', () => {
    expect(() => parseJsonAst('[' + '0,'.repeat(9_998) + '0]')).not.toThrow()
    expect(() => parseJsonAst('[' + '0,'.repeat(9_999) + '0]')).toThrow('10,000 value nodes')
    const properties = Array.from({ length: 9_999 }, (_, index) => `"${index}":0`).join(',')
    expect(() => parseJsonAst('{' + properties + '}')).not.toThrow()
    expect(() => parseJsonAst('{' + properties + ',"last":0}')).toThrow('10,000 value nodes')
  })
})
