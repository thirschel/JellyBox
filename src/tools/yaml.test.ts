import { describe, expect, it } from 'vitest'
import { convertYaml, YAML_INPUT_LIMIT } from './yaml'
import { transformJson } from './text'

describe('conservative YAML/JSON conversion', () => {
  it('converts Unicode, multiline text, scalar types, empty values, and empty documents', () => {
    expect(JSON.parse(convertYaml('name: caf\u00e9\nmessage: |\n  Hello\n  \u{1f34a}\nitems: [true, null, 1.25]\nempty:\n', 'yaml-to-json'))).toEqual({
      name: 'caf\u00e9', message: 'Hello\n\u{1f34a}\n', items: [true, null, 1.25], empty: null,
    })
    expect(convertYaml('', 'yaml-to-json')).toBe('null')
    expect(convertYaml('# only a comment\n', 'yaml-to-json')).toBe('null')
    expect(convertYaml('[]', 'yaml-to-json')).toBe('[]')
    expect(convertYaml('{}', 'yaml-to-json')).toBe('{}')
    expect(() => convertYaml('', 'json-to-yaml')).toThrow('Invalid JSON')
  })

  it('round-trips JSON-compatible structures without treating keys as object prototypes', () => {
    const input = '{"__proto__":{"polluted":true},"constructor":"data","truth":"true","empty":"","text":"caf\\u00e9\\nnext","numbers":[0,0.1,1e-20,9007199254740991]}'
    const yaml = convertYaml(input, 'json-to-yaml')
    expect(yaml).toContain('__proto__:')
    expect(JSON.parse(convertYaml(yaml, 'yaml-to-json'))).toEqual(JSON.parse(input))
    expect(Object.hasOwn({}, 'polluted')).toBe(false)
  })

  it.each([
    'a: &a [1, 2]\nb: *a',
    'a: &a [*a]',
    'a: &a [x, x]\nb: &b [*a, *a]\nc: [*b, *b]',
  ])('rejects aliases/anchors before any expansion, including cycles', (input) => {
    expect(() => convertYaml(input, 'yaml-to-json')).toThrow(/anchors and aliases/)
  })

  it.each([
    'a: !custom value',
    'a: !!str 123',
    'a: !!timestamp 2026-01-01',
    '? [one, two]\n: value',
    '? {a: b}\n: value',
    '1: numeric key',
    'true: boolean key',
    'null: empty key',
    '%YAML 1.1\n---\na: yes',
    '---\na: 1\n---\nb: 2',
    'a: [unterminated',
  ])('rejects unsupported or invalid structure %j', (input) => {
    expect(() => convertYaml(input, 'yaml-to-json')).toThrow()
  })

  it.each(['a: 1\na: 2', 'a: 1\n"a": 2', '{"a":1,"\\u0061":2}'])('rejects duplicate decoded mapping keys %j', (input) => {
    expect(() => convertYaml(input, 'yaml-to-json')).toThrow(/unique|Duplicate/i)
  })

  it('rejects JSON duplicates and YAML-only syntax on the JSON input side', () => {
    expect(() => convertYaml('{"a":1,"a":2}', 'json-to-yaml')).toThrow(/unique|Duplicate/i)
    for (const input of ['a: 1', '{"a":1,}', '// comment\n{}', '{unquoted:1}']) {
      expect(() => convertYaml(input, 'json-to-yaml')).toThrow('Invalid JSON')
    }
  })

  it.each([
    '\t"hello"',
    '\n\t42\r\n',
    '\ttrue',
    '\tfalse',
    '\tnull',
    '\t{\n\t"items": [\n\t\t1,\n\t\tnull\n\t]\n}\r\n',
  ])('accepts legal JSON whitespace around scalars and inside flow collections: %j', (input) => {
    const yaml = convertYaml(input, 'json-to-yaml')
    expect(JSON.parse(convertYaml(yaml, 'yaml-to-json'))).toEqual(JSON.parse(input))
  })

  it.each(['9007199254740993', '-9007199254740992', '1e309', '1e100', '0.10000000000000001', '1e-324', '-0', '-0.0', '0x10', '0o10', '+1', '.inf', '.nan', '.5'])('rejects numbers that cannot be represented without the documented losses: %s', (input) => {
    expect(() => convertYaml(`number: ${input}`, 'yaml-to-json')).toThrow()
  })

  it('accepts equivalent decimal spellings and rejects precision loss in either direction', () => {
    expect(convertYaml('[1.2500, 1e3, 0e999, 1.2e-7]', 'yaml-to-json')).toBe('[\n  1.25,\n  1000,\n  0,\n  1.2e-7\n]')
    for (const value of ['9007199254740993', '0.10000000000000001', '1e-324', '-0']) {
      expect(() => convertYaml(`{"n":${value}}`, 'json-to-yaml')).toThrow()
    }
    const original = '{"n":9007199254740993,"n":1.2300e99,"z":-0}'
    expect(transformJson(original, 'minify')).toBe(original)
  })

  it('bounds input, nesting, total nodes, escaped Unicode, and formatted output expansion', () => {
    expect(() => convertYaml(' '.repeat(YAML_INPUT_LIMIT + 1), 'yaml-to-json')).toThrow('100,000')
    expect(() => convertYaml('['.repeat(42) + '0' + ']'.repeat(42), 'yaml-to-json')).toThrow('40 levels')
    expect(() => convertYaml('[' + '0,'.repeat(10_001) + '0]', 'yaml-to-json')).toThrow('10,000')
    expect(() => convertYaml('['.repeat(40) + '0,'.repeat(6500) + '0' + ']'.repeat(40), 'yaml-to-json')).toThrow('500,000')
    expect(() => convertYaml('"\\ud800"', 'json-to-yaml')).toThrow('surrogate')
  })
})
